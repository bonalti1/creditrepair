import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";
import { coach } from "@/lib/training/coachModel";
import { SCENARIO_BY_ID, gradeReply } from "@/lib/training/practice";

// Alti's coaching on a practice answer in the learning center
// (docs/LEARNING-CENTER.md). Any teammate (clients.followup: every role has it).
// The lead is made up and the answer is the teammate's practice text; nothing
// is saved. Costs a few cents a try, so 10 a minute per person at most.
//
//   POST { scenarioId, reply, locale }  →  { tip, rewrite }  or 503 when the AI key isn't set

const body = z.object({
  scenarioId: z.string().max(40),
  reply: z.string().min(1).max(1200),
  locale: z.enum(["es", "en"]),
});

export async function POST(req: NextRequest) {
  const allowed = await requireCapability("clients.followup");
  if (!allowed.ok) return allowed.response;
  const limited = rateLimit(req, "training-coach", { limit: 10, windowMs: 60_000, subject: allowed.member.userId });
  if (limited) return limited;
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const scenario = SCENARIO_BY_ID.get(parsed.data.scenarioId);
  if (!scenario) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const out = await coach({ scenario, reply: parsed.data.reply, grade: gradeReply(scenario, parsed.data.reply), locale: parsed.data.locale });
    if (out.problem === "not_configured") return NextResponse.json({ error: "Alti's coaching isn't set up (ANTHROPIC_API_KEY).", code: "not_configured" }, { status: 503 });
    if (out.problem) return NextResponse.json({ error: "Alti couldn't coach this one. Try again.", code: out.problem }, { status: 502 });
    return NextResponse.json({ tip: out.tip, rewrite: out.rewrite }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    await reportError(error, { where: "api/staff/training/coach", userId: allowed.member.userId });
    return NextResponse.json({ error: "Alti couldn't coach this one. Try again." }, { status: 500 });
  }
}
