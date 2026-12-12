import { NextResponse } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { loadScoreHistorySetting, setScoreHistorySetting } from "@/lib/scores/server";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";

// «Show score history to clients» (migration 0047, docs/BRAND.md «Score
// history»), for administrators only (requireCapability("scores.share")):
//
//   GET   the switch (on or off, who and when, the history). On with no record.
//   POST  {shown}: turn it on or off. A new record each time; the client's Home
//         follows on its next load (GET /api/report reads
//         public.score_history_shown()).

const bodySchema = z.object({ shown: z.boolean() }).strict();

export async function GET(req: Request) {
  const limited = rateLimit(req, "staff-score-history-setting-read", { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const allowed = await requireCapability("scores.share");
  if (!allowed.ok) return allowed.response;
  try {
    return NextResponse.json(await loadScoreHistorySetting(allowed.db));
  } catch (error) {
    await reportError(error, { where: "api/staff/score-history-setting", userId: allowed.member.userId });
    return NextResponse.json({ error: "Could not read the switch." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "staff-score-history-setting", { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readJsonBody(req, 1_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });
  const allowed = await requireCapability("scores.share");
  if (!allowed.ok) return allowed.response;
  const { db, member } = allowed;
  try {
    const state = await setScoreHistorySetting(db, parsed.data.shown, { userId: member.userId, name: member.name });
    return NextResponse.json({ ok: true, ...state });
  } catch (error) {
    await reportError(error, { where: "api/staff/score-history-setting", userId: member.userId });
    return NextResponse.json({ error: "Could not save. Nothing was changed." }, { status: 500 });
  }
}
