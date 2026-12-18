import { NextResponse } from "next/server";
import { z } from "zod";
import { INTAKE_BUCKET } from "@/lib/intake/config";
import { intakeRecordFromRow } from "@/lib/intake/rows";
import { postedByTeam } from "@/lib/mail/evidence";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";
import { memberCanSee } from "@/lib/staff/actions";
import { getServerSupabase } from "@/lib/supabase/server";

// A report change and a bureau response are separate facts. A specialist
// matches an uploaded original to a posted dispute. This route never edits
// the credit report, even when the response states that an item was deleted.
const source = z.object({ clientId: z.string().uuid(), intakeId: z.string().uuid() }).strict();
const decision = source.extend({
  itemId: z.string().uuid(),
  letterId: z.string().uuid(),
  bureau: z.enum(["equifax", "experian", "transunion"]),
  repliedOn: z.iso.date(),
  outcome: z.enum(["deleted", "corrected", "verified"]),
  confirmed: z.literal(true),
});
const bad = (error: string, status = 409) => NextResponse.json({ error }, { status });
const day = (value: string) => new Date(value).toISOString().slice(0, 10);

async function reviewSource({ clientId, intakeId }: z.infer<typeof source>) {
  const allowed = await requireCapability("reports.import");
  if (!allowed.ok) return { response: allowed.response };
  const reader = await getServerSupabase();
  if (!reader || await memberCanSee(reader, clientId, "case") !== "client") return { response: bad("Case unavailable", 404) };
  const { db, member } = allowed;
  const read = await db.from("intake_documents").select("id, kind, status, simulated, result, created_at, storage_bucket, storage_path")
    .eq("id", intakeId).eq("user_id", clientId).eq("kind", "bureau_letter").maybeSingle();
  if (read.error) return { response: bad("Could not read evidence", 503) };
  const row = read.data;
  const doc = row && intakeRecordFromRow(row);
  if (!doc || row.storage_bucket !== INTAKE_BUCKET || !String(row.storage_path).startsWith(`${clientId}/letters/${intakeId}.`)) {
    return { response: bad("Original unavailable", 404) };
  }
  const [rounds, letters, items] = await Promise.all([
    db.from("attack_rounds").select("id, round_number, mailed_at, status, sent_by, mail_via").eq("user_id", clientId).in("status", ["mailed", "complete"]),
    db.from("letters").select("id, round_id, target_key, status, mail_status, mail_live, mail_provider, lob_id, mailed_at")
      .eq("user_id", clientId).eq("target_type", "bureau").eq("escalation_stage", "dispute").in("status", ["mailed", "delivered"]).order("mailed_at", { ascending: false }),
    db.from("report_items").select("id, name, fingerprint, bureau").eq("user_id", clientId),
  ]);
  if (rounds.error || letters.error || items.error) return { response: bad("Could not verify the case", 503) };
  const ids = letters.data.map((l) => l.id);
  const links = ids.length ? await db.from("letter_items").select("item_id, letter_id, outcome_intake_id")
    .in("letter_id", ids).eq("escalation_stage", "dispute") : { data: [], error: null };
  if (links.error || !links.data) return { response: bad("Could not verify the dispute", 503) };
  const seen = new Set<string>();
  const options = [];
  for (const letter of letters.data) {
    const round = rounds.data.find((r) => r.id === letter.round_id);
    if (!round?.mailed_at || !postedByTeam(letter, round) || !letter.mailed_at ||
        ["returned", "undeliverable"].includes(letter.mail_status) || Date.parse(letter.mailed_at) > Date.parse(doc.at)) continue;
    for (const link of links.data.filter((l) => l.letter_id === letter.id)) {
      const item = items.data.find((i) => i.id === link.item_id);
      if (!item || item.bureau !== letter.target_key || seen.has(item.id)) continue;
      seen.add(item.id);
      if (link.outcome_intake_id || (doc.letter?.bureau && doc.letter.bureau !== item.bureau)) continue;
      // A confidently matched item must agree. An unreadable original
      // requires an explicit human selection and date, never a default.
      const match = doc.letter?.items.find((i) => i.fingerprint === item.fingerprint);
      if (doc.status === "needs_person" || (doc.letter?.items.length && !match)) continue;
      const expected = match?.outcome === "updated" ? "corrected" : match?.outcome;
      if (expected && !["verified", "deleted", "corrected"].includes(expected)) continue;
      options.push({ itemId: item.id, letterId: letter.id, name: item.name, bureau: item.bureau,
        round: round.round_number, mailedOn: day(letter.mailed_at), expected: expected ?? null });
    }
  }
  return { db, member, doc, options, path: String(row.storage_path) };
}

export async function GET(req: Request) {
  const limited = rateLimit(req, "review-reply-open", { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const input = source.safeParse(Object.fromEntries(new URL(req.url).searchParams));
  if (!input.success) return bad("Invalid request", 400);
  const context = await reviewSource(input.data);
  if (context.response) return context.response;
  const { data, error } = await context.db.storage.from(INTAKE_BUCKET).createSignedUrl(context.path, 120);
  if (error || !data) return bad("Original unavailable", 503);
  return NextResponse.json({ url: data.signedUrl, options: context.options }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "review-reply", { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readJsonBody(req, 2_000);
  const parsed = decision.safeParse(body.ok ? body.data : null);
  if (!parsed.success) return bad("Invalid review", 400);
  const input = parsed.data;
  const context = await reviewSource(input);
  if (context.response) return context.response;
  const { doc, db, member } = context;
  const option = context.options.find((o) => o.itemId === input.itemId && o.letterId === input.letterId && o.bureau === input.bureau);
  if (!option || (option.expected && option.expected !== input.outcome) ||
      (doc.letter?.letterDate && doc.letter.letterDate !== input.repliedOn) ||
      input.repliedOn < option.mailedOn || input.repliedOn > day(doc.at) || input.repliedOn > day(new Date().toISOString())) {
    return bad("Review the source, recipient, date and dispute before recording a response.");
  }
  const original = await db.storage.from(INTAKE_BUCKET).createSignedUrl(context.path, 120);
  if (original.error || !original.data) return bad("Original unavailable", 503);
  const { data, error } = await db.from("letter_items").update({
    outcome: input.outcome, outcome_at: new Date().toISOString(), outcome_replied_on: input.repliedOn,
    outcome_intake_id: doc.id, outcome_reviewed_by: member.userId, outcome_notes: null,
  }).eq("letter_id", input.letterId).eq("item_id", input.itemId).is("outcome_intake_id", null).select("item_id");
  if (error && error.code !== "23505") return bad("Could not save the response", 503);
  if (!data?.length) return bad("Already reviewed. Refresh the case.");
  return NextResponse.json({ ok: true });
}
