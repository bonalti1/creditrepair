import { NextResponse, type NextRequest } from "next/server";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";
import { SCENARIOS } from "@/lib/training/practice";
import { emptyProgress, mergeProgress, sanitizeProgress } from "@/lib/training/progress";

// A teammate's own learning-center progress (migration 0047,
// docs/LEARNING-CENTER.md). Every role (clients.followup). Only the
// signed-in member's row: there is no field for whose progress this is.
//
//   GET                  →  { progress }
//   POST { progress }    →  { progress }  (merged with what was saved: nothing done is lost)

const SCENARIO_IDS = SCENARIOS.map((s) => s.id);

export async function GET() {
  const allowed = await requireCapability("clients.followup");
  if (!allowed.ok) return allowed.response;
  const { data, error } = await allowed.db.from("staff_learning_progress").select("progress").eq("user_id", allowed.member.userId).maybeSingle();
  if (error) {
    await reportError(new Error(`staff_learning_progress: ${error.message}`), { where: "api/staff/training/progress GET", userId: allowed.member.userId });
    return NextResponse.json({ error: "Couldn't read your progress." }, { status: 500 });
  }
  const progress = data ? sanitizeProgress(data.progress, undefined, SCENARIO_IDS) : emptyProgress();
  return NextResponse.json({ progress }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(req: NextRequest) {
  const allowed = await requireCapability("clients.followup");
  if (!allowed.ok) return allowed.response;
  const limited = rateLimit(req, "training-progress", { limit: 60, windowMs: 60_000, subject: allowed.member.userId });
  if (limited) return limited;
  const body = await readJsonBody(req, 20_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const sent = sanitizeProgress((body.data as { progress?: unknown } | null)?.progress, undefined, SCENARIO_IDS);
  try {
    const { data } = await allowed.db.from("staff_learning_progress").select("progress").eq("user_id", allowed.member.userId).maybeSingle();
    const saved = data ? sanitizeProgress(data.progress, undefined, SCENARIO_IDS) : emptyProgress();
    const progress = mergeProgress(saved, sent);
    const { error } = await allowed.db.from("staff_learning_progress").upsert({ user_id: allowed.member.userId, progress, updated_at: new Date().toISOString() });
    if (error) throw new Error(`staff_learning_progress: ${error.message}`);
    return NextResponse.json({ progress }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    await reportError(error, { where: "api/staff/training/progress POST", userId: allowed.member.userId });
    return NextResponse.json({ error: "Couldn't save your progress." }, { status: 500 });
  }
}
