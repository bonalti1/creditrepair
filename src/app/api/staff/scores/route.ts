import { NextResponse } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { isScoreDate, SCORE_CEILING, SCORE_FLOOR } from "@/lib/scores/history";
import { loadStaffScoreHistory, removeScoreEntry, saveScoreEntry } from "@/lib/scores/server";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";
import { memberCanSee } from "@/lib/staff/actions";
import { checkStaffReply } from "@/lib/staff/conversation";
import { getServerSupabase } from "@/lib/supabase/server";

// A client's score history on their page (migration 0047, src/lib/scores):
//
//   GET   ?clientId   the stored reports' scores merged with the team's dated
//                     entries, one row per date. requireCapability("case.view").
//   POST  {op: "save", clientId, id?, date, equifax?, experian?, transunion?, note?}
//                     adds a dated entry or changes one (one per date).
//         {op: "remove", clientId, id}
//                     marks an entry removed (who and when; the row stays).
//                     Both requireCapability("scores.edit"). A report's own
//                     numbers are never changed here.
//
// Whether the member may see THIS client's case is the database's answer
// through their own connection (memberCanSee), as everywhere in the console.
// The note is readable by the client (their own rows): it passes the same
// promise rules as a reply, and holds no SSN-like number.

const score = z.number().int().min(SCORE_FLOOR).max(SCORE_CEILING).nullable().optional();

const saveSchema = z
  .object({
    op: z.literal("save"),
    clientId: z.string().uuid(),
    id: z.string().uuid().nullable().optional(),
    date: z.string().refine(isScoreDate, "A date, YYYY-MM-DD."),
    equifax: score,
    experian: score,
    transunion: score,
    note: z.string().max(280).nullable().optional(),
  })
  .strict();

const removeSchema = z.object({ op: z.literal("remove"), clientId: z.string().uuid(), id: z.string().uuid() }).strict();

const bodySchema = z.discriminatedUnion("op", [saveSchema, removeSchema]);

/** Today in Texas, YYYY-MM-DD. */
function texasToday(now = new Date()): string {
  return now.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

export async function GET(req: Request) {
  const limited = rateLimit(req, "staff-scores-read", { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const clientId = new URL(req.url).searchParams.get("clientId") ?? "";
  if (!z.string().uuid().safeParse(clientId).success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const allowed = await requireCapability("case.view");
  if (!allowed.ok) return allowed.response;
  const reader = await getServerSupabase();
  if (!reader || (await memberCanSee(reader, clientId, "case")) !== "client") return NextResponse.json({ error: "Not your client", code: "not_visible" }, { status: 403 });
  try {
    return NextResponse.json({ points: await loadStaffScoreHistory(allowed.db, clientId) });
  } catch (error) {
    await reportError(error, { where: "api/staff/scores:read", userId: allowed.member.userId });
    return NextResponse.json({ error: "Could not read the score history." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "staff-scores", { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readJsonBody(req, 4_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });
  const input = parsed.data;

  let note: string | null = null;
  if (input.op === "save") {
    if (input.equifax == null && input.experian == null && input.transunion == null) {
      return NextResponse.json({ error: "At least one score from 300 to 850.", code: "no_score" }, { status: 400 });
    }
    if (input.date > texasToday()) return NextResponse.json({ error: "The date can't be in the future.", code: "future_date" }, { status: 400 });
    note = (input.note ?? "").replace(/\s+/g, " ").trim() || null;
    if (note && /\d{3}-?\d{2}-?\d{4}/.test(note)) return NextResponse.json({ error: "No numbers from the client's ID or SSN in the note.", code: "ssn_in_note" }, { status: 400 });
    const problems = note ? checkStaffReply(note, "en") : [];
    if (problems.length > 0) return NextResponse.json({ error: problems.map((p) => p.why).join(" "), code: "claim_rules", problems }, { status: 422 });
  }

  const allowed = await requireCapability("scores.edit");
  if (!allowed.ok) return allowed.response;
  const reader = await getServerSupabase();
  if (!reader || (await memberCanSee(reader, input.clientId, "case")) !== "client") return NextResponse.json({ error: "Not your client", code: "not_visible" }, { status: 403 });
  const actor = { userId: allowed.member.userId, name: allowed.member.name };
  try {
    if (input.op === "remove") {
      const removed = await removeScoreEntry(allowed.db, actor, input.clientId, input.id);
      if (!removed) return NextResponse.json({ error: "No such entry.", code: "not_found" }, { status: 404 });
    } else {
      const saved = await saveScoreEntry(allowed.db, actor, {
        clientId: input.clientId,
        id: input.id ?? null,
        date: input.date,
        scores: { ...(input.equifax != null ? { equifax: input.equifax } : {}), ...(input.experian != null ? { experian: input.experian } : {}), ...(input.transunion != null ? { transunion: input.transunion } : {}) },
        note,
      });
      if (!saved.ok) return NextResponse.json({ error: saved.message, code: saved.code }, { status: saved.code === "not_found" ? 404 : 400 });
    }
    return NextResponse.json({ ok: true, points: await loadStaffScoreHistory(allowed.db, input.clientId) });
  } catch (error) {
    await reportError(error, { where: "api/staff/scores:save", userId: allowed.member.userId });
    return NextResponse.json({ error: "Could not save. Nothing was changed." }, { status: 500 });
  }
}
