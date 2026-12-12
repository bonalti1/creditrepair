import { NextResponse } from "next/server";
import { z } from "zod";
import { trackAuditOpened, unsubscribeLead } from "@/lib/audits/server";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { getAdminClient } from "@/lib/supabase/admin";
import { isDemoMode } from "@/lib/supabase/config";

// The person's side of a Lead Audit (docs/LIVE-FUNNEL.md "The Lead Audit").
// Public, rate limited, nothing read back:
//
//   JSON { token, event: "opened" }   the private page (/auditoria/<token>)
//       ran in a browser (a link preview does not count). Once, on the
//       timeline.
//   form { l, t }                     the lead's one-tap unsubscribe from
//       /auditoria/baja (the link in the audit email, signed with
//       UNSUBSCRIBE_SECRET): an opt-out of their number, like BAJA.

const openedSchema = z.object({ token: z.string().min(20).max(64), event: z.literal("opened") });

export async function POST(req: Request) {
  const limited = rateLimit(req, "audit-public", { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const type = req.headers.get("content-type") ?? "";
  if (type.includes("application/x-www-form-urlencoded") || type.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const leadId = String(form?.get("l") ?? "");
    const token = String(form?.get("t") ?? "");
    if (isDemoMode()) return NextResponse.redirect(new URL("/auditoria/baja?hecho=1", req.url), 303);
    const db = getAdminClient();
    if (!db) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
    try {
      const ok = await unsubscribeLead(db, leadId, token);
      if (!ok) return NextResponse.json({ error: "Invalid link" }, { status: 400 });
    } catch (error) {
      await reportError(error, { where: "api/audit:unsubscribe" });
      return NextResponse.json({ error: "Could not record it. Please try again." }, { status: 500 });
    }
    return NextResponse.redirect(new URL("/auditoria/baja?hecho=1", req.url), 303);
  }
  const body = await readJsonBody(req, 1_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = openedSchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (isDemoMode()) return NextResponse.json({ ok: true, demo: true });
  const db = getAdminClient();
  if (!db) return NextResponse.json({ ok: false }, { status: 503 });
  const ok = await trackAuditOpened(db, parsed.data.token, new Date()).catch(() => false);
  return NextResponse.json({ ok }, { status: ok ? 200 : 404 });
}
