import { NextResponse } from "next/server";
import { z } from "zod";
import { checkInvitation, leadForMember, markLeadInvited } from "@/lib/leads/inboxServer";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";

// Preview never marks an invitation sent. A confirmed invitation updates
// both the prospect and the lead through the prospect trigger.
const id = z.string().uuid();
const bodySchema = z.union([
  z.object({ action: z.literal("check"), id }).strict(),
  z.object({ action: z.literal("check"), leadId: id }).strict(),
  z.object({ action: z.literal("invited"), id, confirmed: z.literal(true), state: z.string().regex(/^[A-Z]{2}$/) }).strict(),
]);

export async function POST(req: Request) {
  const limited = rateLimit(req, "staff-prospects", { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readJsonBody(req, 2_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });

  const allowed = await requireCapability("clients.invite");
  if (!allowed.ok) return allowed.response;
  const { member, db } = allowed;
  try {
    const input = parsed.data;
    let leadId: string | null = null;
    if ("leadId" in input) leadId = input.leadId;
    else {
      const { data, error } = await db.from("leads").select("id").eq("prospect_id", input.id).maybeSingle();
      if (error) throw new Error("Could not find the invitation recipient");
      leadId = data?.id ?? null;
    }
    if (!leadId) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const found = await leadForMember(db, leadId, member, "en");
    if (!found.ok) return NextResponse.json({ error: found.code }, { status: found.status });
    const result = input.action === "check"
      ? await checkInvitation(db, found.lead)
      : await markLeadInvited(db, found.lead, new Date(), input.state, member);
    if (!result.ok) return NextResponse.json({ error: result.code }, { status: result.status });
    return NextResponse.json({ ok: true, leadId, invitedAt: found.lead.invitedAt, ...result.detail });
  } catch (error) {
    await reportError(error, { where: "api/staff/prospects", userId: member.userId });
    return NextResponse.json({ error: "Could not save it." }, { status: 500 });
  }
}
