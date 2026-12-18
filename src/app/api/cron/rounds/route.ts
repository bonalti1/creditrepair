import { readPages } from "@/lib/staff/pages";
import { NextResponse } from "next/server";
import { safeBeat } from "@/lib/control/heartbeat";
import { reportSource } from "@/lib/monitoring";
import { fetchClientReport } from "@/lib/monitoring/refresh";
import { importReportForUser, ReportImportError } from "@/lib/domain/importReport";
import { getAdminClient } from "@/lib/supabase/admin";
import { hasSharedSecret } from "@/lib/security/signatures";
import { workMayStart } from "@/lib/agreement/gate";
import { loadAgreement } from "@/lib/agreement/server";

import { postedByTeam } from "@/lib/mail/evidence";
import { nextRoundDueFromRows } from "@/lib/rounds/timing";

// The round loop (spec §4.4), as one idempotent endpoint that n8n (or any
// cron) hits hourly with the shared secret:
//   In manual mode keep mailed rounds visible for the staff report queue.
//   Automatic mode needs a verified partner report before a round can close.
// next_round_due_at is the evidence-based date (src/lib/rounds/timing.ts;
// kept by the triggers of migration 0028): 30 days from the bureaus' receipt
// (certified delivery scan, else mailing + 5 days), plus 5 for the answer, at
// most 45 days from mailing unless the window ends later. Before pulling, the
// rule is worked out again from the letters themselves, so a stale stored date
// can never pull before the legal window has ended.

export async function POST(req: Request) {
  if (!hasSharedSecret(req, process.env.N8N_WEBHOOK_SECRET)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const db = getAdminClient();
  if (!db) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });

  const dueRounds = await readPages(db
    .from("attack_rounds")
    .select("id, user_id, round_number")
    .eq("status", "mailed")
    .lte("next_round_due_at", new Date().toISOString())
    .order("next_round_due_at"), "attack_rounds").catch(() => null) as {id: string; user_id: string; round_number: number}[] | null;
  if (!dueRounds) {
    await safeBeat(db, "rounds", new Date(), { ok: false, error: "rounds_read_failed" });
    return NextResponse.json({ error: "rounds_read_failed" }, { status: 500 });
  }

  const source = reportSource();
  let failed = 0;
  const processed: Array<{ userId: string; round: number; ok: boolean; error?: string }> = [];

  for (const round of dueRounds ?? []) {
    try {
      // The same rule, from the letters as they are now: never before the 30 days from receipt.
      const [{ data: roundRow, error: roundError }, { data: letterRows, error: letterError }] = await Promise.all([
        db.from("attack_rounds").select("mailed_at, status, mail_via, sent_by").eq("id", round.id).maybeSingle(),
        db.from("letters").select("id, mail_class, mail_status, mailed_at, delivered_at, mail_live, mail_provider, lob_id, status, remail_of").eq("round_id", round.id),
      ]);
      if (roundError || roundRow?.status !== "mailed" || letterError) throw new Error("Could not verify the mailing.");
      const due = nextRoundDueFromRows((roundRow as Record<string, unknown> | null)?.mailed_at, (letterRows as Array<Record<string, unknown>> | null) ?? []);
      if (!due || Date.parse(due.dueAt) > Date.now()) {
        if (!due) throw new ReportImportError("mailing_evidence_required");
        const { error } = await db.from("attack_rounds").update({ next_round_due_at: due.dueAt }).eq("id", round.id);
        if (error) throw new Error("Could not update the due date.");
        processed.push({ userId: round.user_id, round: round.round_number, ok: false, error: "not_due_yet" });
        continue;
      }
      // Either option: a client who cancelled, or asked to end the service, gets
      // no more work done, and that includes pulling their report again. The
      // round stays as it is for a person to close.
      {
        const gate = workMayStart(await loadAgreement(db, round.user_id), new Date());
        if (!gate.allowed) {
          processed.push({ userId: round.user_id, round: round.round_number, ok: false, error: `agreement_${gate.code}` });
          continue;
        }
      }

      if (source.mode !== "live") {
        // The same overdue mailed round drives the "No new report" staff view.
        // Do not append a new task or send a new client message every hour.
        const error = source.mode === "manual" ? "manual_review_required" : "provider_unavailable";
        processed.push({ userId: round.user_id, round: round.round_number, ok: false, error });
        continue;
      }
      if (roundRow.mail_via === "client") {
        processed.push({ userId: round.user_id, round: round.round_number, ok: false, error: "manual_review_required" });
        continue;
      }
      const originals = (letterRows ?? []).filter((letter) => !letter.remail_of);
      if (!originals.length || !originals.every((letter) => postedByTeam(letter, roundRow)) ||
          !originals.some((letter) => !["returned", "undeliverable"].includes(letter.mail_status))) {
        throw new ReportImportError("mailing_evidence_required");
      }
      const { raw, expected } = await fetchClientReport(db, round.user_id, source.adapter, due.dueAt);
      const result = await importReportForUser(db, round.user_id, raw, expected);

      const { data: completed, error: completeError } = await db.from("attack_rounds")
        .update({ status: "complete", responded_at: new Date().toISOString() }).eq("id", round.id).eq("status", "mailed").select("id").maybeSingle();
      if (completeError || !completed) throw new Error("Could not close the round.");

      // The client hears about the new report from the import itself: a factual
      // status message through the autopilot's outbound log (opt-out, quiet
      // hours, daily cap), sent by /api/cron/autopilot.

      const { error: eventError } = await db.from("events").insert({
        user_id: round.user_id,
        kind: "round_completed",
        payload: { roundNumber: round.round_number, summary: result.summary },
      });
      if (eventError) throw new Error("Could not record the completion.");
      processed.push({ userId: round.user_id, round: round.round_number, ok: true });
    } catch (e) {
      failed++;
      processed.push({
        userId: round.user_id,
        round: round.round_number,
        ok: false,
        error: e instanceof ReportImportError ? e.message : "report_refresh_failed",
      });
    }
  }

  const detail = {
    mode: source.mode,
    due: dueRounds?.length ?? 0,
    done: processed.filter((p) => p.ok).length,
    pendingManual: processed.filter((p) => p.error === "manual_review_required" || p.error === "provider_unavailable").length,
    failed,
  };
  const problem = source.mode === "unavailable" ? "provider_unavailable" : failed ? "report_refresh_failed" : null;
  await safeBeat(db, "rounds", new Date(), { ok: !problem, detail, error: problem ?? undefined });
  return NextResponse.json({ ...detail, processed, error: problem }, { status: problem ? 503 : 200 });
}
