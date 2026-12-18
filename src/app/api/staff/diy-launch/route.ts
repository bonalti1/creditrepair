import { NextResponse } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { DIY_PUBLIC_RELEASE_ENABLED, diyGateMissing } from "@/lib/service/diyLaunch";
import { loadDiyGate, loadDiyLaunch, setDiyLaunch } from "@/lib/service/diyLaunchServer";
import { requireCapability } from "@/lib/staff/access";

// «Offer Credalti DIY to the public» (/equipo/planes, migration 0049), for
// administrators only (requireCapability("billing.plans")):
//
//   GET   the switch (on or off, who and when, the history) and the attorney
//         gate (what still keeps DIY from being signed).
//   POST  {offered}: enabling requires a release that supports DIY.

const bodySchema = z.object({ offered: z.boolean() }).strict();

async function view(db: Parameters<typeof loadDiyLaunch>[0]) {
  const [state, gate] = await Promise.all([loadDiyLaunch(db), loadDiyGate(db)]);
  return { ...state, locked: !DIY_PUBLIC_RELEASE_ENABLED, gate, missing: diyGateMissing(gate) };
}

export async function GET(req: Request) {
  const limited = rateLimit(req, "staff-diy-launch-read", { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const allowed = await requireCapability("billing.plans");
  if (!allowed.ok) return allowed.response;
  try {
    return NextResponse.json(await view(allowed.db));
  } catch (error) {
    await reportError(error, { where: "api/staff/diy-launch", userId: allowed.member.userId });
    return NextResponse.json({ error: "Could not read the switch." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "staff-diy-launch", { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readJsonBody(req, 1_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });
  const allowed = await requireCapability("billing.plans");
  if (!allowed.ok) return allowed.response;
  if (parsed.data.offered && !DIY_PUBLIC_RELEASE_ENABLED) {
    return NextResponse.json({ error: "complete_only" }, { status: 409 });
  }
  const { db, member } = allowed;
  try {
    await setDiyLaunch(db, parsed.data.offered, { userId: member.userId, name: member.name });
    await db.from("events").insert({ user_id: null, kind: parsed.data.offered ? "diy_launch_on" : "diy_launch_off", payload: { by: member.name.slice(0, 80) } }).then(
      () => undefined,
      () => undefined,
    );
    return NextResponse.json({ ok: true, ...(await view(db)) });
  } catch (error) {
    await reportError(error, { where: "api/staff/diy-launch", userId: member.userId });
    return NextResponse.json({ error: "Could not save. Nothing was changed." }, { status: 500 });
  }
}
