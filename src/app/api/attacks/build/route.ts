import { NextResponse } from "next/server";
import { loadMonitoringState, monitoringMessageEs } from "@/lib/monitoring/subscription";
import { z } from "zod";
import { planNextRound } from "@/lib/rounds/plan";
import { getAdminClient } from "@/lib/supabase/admin";
import { resolveActingUser } from "@/lib/supabase/server";

// Phase 2/3: attack builder. Computes the round plan (which letters, to whom,
// at which escalation stage) from the user's active items, their attested
// flags, and their letter history. The plan is a DRAFT — nothing mails until
// the user reviews and approves it (see /api/attacks/approve).

const bodySchema = z.object({ userId: z.string().uuid().optional() });

export async function POST(req: Request) {
  const parsed = bodySchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });

  const acting = await resolveActingUser(req, parsed.data.userId);
  if (!acting) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const { userId } = acting;

  const db = getAdminClient();
  if (!db) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  // Gate: attack builder requires an active monitoring subscription (spec §1).
  // "Active" means a report from the last 45 days and no cancellation on record
  // (src/lib/monitoring/subscription.ts).
  const monitoring = await loadMonitoringState(db, userId);
  if (!monitoring.active) {
    return NextResponse.json(
      { error: monitoringMessageEs(monitoring), reason: monitoring.reason, reportAgeDays: monitoring.reportAgeDays },
      { status: 402 },
    );
  }

  // Draft, console and mailing all use the same evidence and planner.
  const [items, flags, rounds, letters] = await Promise.all([
    db.from("report_items").select("*").eq("user_id", userId).eq("status", "active"),
    db.from("item_flags").select("*").eq("user_id", userId),
    db.from("attack_rounds").select("id, round_number, status, results").eq("user_id", userId),
    db.from("letters").select("id, round_id, status, mail_provider, mail_live, mail_status, mailed_at").eq("user_id", userId),
  ]);
  if (items.error || flags.error || rounds.error || letters.error) {
    return NextResponse.json({ error: "Could not check the case history" }, { status: 500 });
  }
  const ids = letters.data.map((l) => l.id);
  const links = ids.length ? await db.from("letter_items").select("letter_id, item_id, escalation_stage, outcome, outcome_at, outcome_intake_id, outcome_reviewed_by, outcome_replied_on").in("letter_id", ids) : { data: [], error: null };
  if (links.error) return NextResponse.json({ error: "Could not check letter outcomes" }, { status: 500 });
  const next = planNextRound({
    itemRows: items.data, flagRows: flags.data, roundRows: rounds.data, letterRows: letters.data, letterItemRows: links.data,
  });
  if (!next?.plan.letters.length) return NextResponse.json({ error: "No eligible letters for a new round" }, { status: 409 });
  const { error } = await db.from("attack_rounds").upsert(
    { user_id: userId, round_number: next.roundNumber, status: "draft" },
    { onConflict: "user_id,round_number", ignoreDuplicates: true },
  );
  if (error) return NextResponse.json({ error: "Could not save the draft" }, { status: 500 });
  return NextResponse.json({ plan: next.plan });
}
