import { NextResponse } from "next/server";
import { z } from "zod";
import { demoLeadAudit, demoLeadSendOptions } from "@/lib/audits/demoServer";
import { generateClientAudit, generateLeadAuditForReview, loadAudits, loadSendContext, sendAudit } from "@/lib/audits/server";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";
import type { Capability } from "@/lib/staff/permissions";
import { isDemoMode } from "@/lib/supabase/config";
import { getServerSupabase } from "@/lib/supabase/server";

// The Lead Audit (docs/LIVE-FUNNEL.md "The Lead Audit", migration 0048).
//
// A lead's audit (from their /live review): reviews.video, administrators and
// specialists, like the review itself. A client's audit: reports.import to
// generate and send it (administrators; specialists for their assigned
// clients), case.view to list it. The read policies decide again.
//
//   GET ?leadId=|clientId=   the audits and their timeline (no content).
//   GET ?options=<audit>     what Send can do for this person now.
//   POST generate            one audit, in English or Spanish, from the
//                            review's reading or the client's newest report.
//   POST send                email (only with consent; the server sends it)
//                            or WhatsApp (the message and a wa.me link the
//                            teammate opens and sends themselves). Never SMS.
//
// Demo (no database): a lead's sample audit is built here from the invented
// report; the browser keeps it and shows the messages; nothing is sent.

const uuid = z.string().uuid();
const kind = z.enum(["lead", "client"]);
const locale = z.enum(["en", "es"]);
const bodySchema = z.union([
  z.object({ action: z.literal("generate"), kind: z.literal("lead"), reviewId: z.string().min(1).max(80), locale, teammate: z.string().max(80).optional() }),
  z.object({ action: z.literal("generate"), kind: z.literal("client"), clientId: uuid, locale }),
  z.object({ action: z.literal("send"), kind, auditId: uuid, channel: z.enum(["email", "whatsapp"]) }),
]);

/** Who may do what: a lead's audit is the review queue's; a client's is the case's. */
const CAPABILITY: Record<"lead" | "client", Capability> = { lead: "reviews.video", client: "reports.import" };

export async function GET(req: Request) {
  const limited = rateLimit(req, "staff-audits", { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const params = new URL(req.url).searchParams;
  const leadId = params.get("leadId");
  const clientId = params.get("clientId");
  const options = params.get("options");
  if (isDemoMode()) {
    // The demo's send options for a sample lead (the browser keeps the audits themselves).
    if (leadId) return NextResponse.json({ demo: true, options: demoLeadSendOptions(leadId, params.get("locale") === "es" ? "es" : "en") });
    return NextResponse.json({ demo: true, audits: [], events: [] });
  }
  const forLead = Boolean(leadId) || params.get("kind") === "lead";
  const allowed = await requireCapability(forLead ? "reviews.video" : "case.view");
  if (!allowed.ok) return allowed.response;
  const reader = await getServerSupabase();
  if (!reader) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  try {
    if (options) {
      if (!uuid.safeParse(options).success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
      const context = await loadSendContext(allowed.db, reader, options);
      return context ? NextResponse.json({ options: context.options }, { headers: { "cache-control": "no-store" } }) : NextResponse.json({ error: "Not found" }, { status: 404 });
    }
    const id = leadId ?? clientId ?? "";
    if (!uuid.safeParse(id).success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
    const result = await loadAudits(reader, leadId ? { leadId } : { clientId: id });
    return NextResponse.json(result, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    await reportError(error, { where: "api/staff/audits:get", userId: allowed.member.userId });
    return NextResponse.json({ error: "The audits couldn't be read." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "staff-audits-post", { limit: 40, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readJsonBody(req, 4_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });
  const input = parsed.data;
  const now = new Date();

  if (isDemoMode()) {
    // Only a lead's sample audit is built here; a demo client's is built in the browser from the report on screen.
    if (input.action === "generate" && input.kind === "lead") {
      const snapshot = demoLeadAudit(input.reviewId, input.locale, input.teammate ?? null, now);
      return snapshot ? NextResponse.json({ ok: true, demo: true, snapshot }) : NextResponse.json({ error: "not_ready", code: "not_ready" }, { status: 409 });
    }
    return NextResponse.json({ ok: true, demo: true });
  }

  const allowed = await requireCapability(CAPABILITY[input.kind]);
  if (!allowed.ok) return allowed.response;
  const { db, member } = allowed;
  const reader = await getServerSupabase();
  if (!reader) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  try {
    if (input.action === "generate") {
      if (input.kind === "lead" && !uuid.safeParse(input.reviewId).success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
      const result =
        input.kind === "lead"
          ? await generateLeadAuditForReview(db, reader, member, { reviewId: input.reviewId, locale: input.locale }, now)
          : await generateClientAudit(db, reader, member, { clientId: input.clientId, locale: input.locale }, now);
      return result.ok ? NextResponse.json({ ok: true, audit: result.audit }) : NextResponse.json({ error: result.code, code: result.code }, { status: result.status });
    }
    const result = await sendAudit(db, reader, member, { auditId: input.auditId, channel: input.channel, kind: input.kind, appUrl: process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin, now });
    if (!result.ok) return NextResponse.json({ error: result.code, code: result.code }, { status: result.status ?? 409 });
    return NextResponse.json(result);
  } catch (error) {
    await reportError(error, { where: `api/staff/audits:${input.action}`, userId: member.userId });
    return NextResponse.json({ error: "That didn't work. Nothing changed; try again." }, { status: 500 });
  }
}
