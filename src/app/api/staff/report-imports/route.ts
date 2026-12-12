import { NextResponse } from "next/server";
import { z } from "zod";
import { IMPORT_PROVIDERS } from "@/lib/monitoring/providers";
import { loadImportRuns, loadMonitoringStatus, providerImport, recordUpload } from "@/lib/reports/importRunsServer";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { requireCapability } from "@/lib/staff/access";
import { memberCanSee } from "@/lib/staff/actions";
import { isDemoMode } from "@/lib/supabase/config";
import { getServerSupabase } from "@/lib/supabase/server";

// «Import Credit Report» (docs/FULFILLMENT.md "Importing a credit report",
// migration 0048).
//
//   GET ?clientId=      the client's Import History and monitoring status
//                       (case.view; the read policies decide again).
//   POST provider       «Import now» from IdentityIQ or SmartCredit
//                       (reports.import). Until a provider's report access
//                       is built, nothing is called: the run is recorded as
//                       "waiting for partner" with the settings it needs.
//   POST upload         a report the AI reader read was saved (through
//                       /api/staff/reports) or could not be: the run is
//                       recorded from the pull's own summary, and the Lead
//                       Audit made when asked.
//
// Demo (no database): the browser runs the whole flow with the demo
// adapter's data and keeps the history; this route answers nothing stored.

const uuid = z.string().uuid();
const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("provider"), clientId: uuid, provider: z.enum(IMPORT_PROVIDERS), autoAudit: z.boolean(), locale: z.enum(["en", "es"]) }),
  z.object({ action: z.literal("upload"), clientId: uuid, ok: z.boolean(), reason: z.string().max(300).nullable().optional(), autoAudit: z.boolean(), locale: z.enum(["en", "es"]) }),
]);

export async function GET(req: Request) {
  const limited = rateLimit(req, "staff-report-imports", { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const clientId = new URL(req.url).searchParams.get("clientId") ?? "";
  if (isDemoMode()) return NextResponse.json({ demo: true, runs: [], monitoring: null });
  if (!uuid.safeParse(clientId).success) return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  const allowed = await requireCapability("case.view");
  if (!allowed.ok) return allowed.response;
  const reader = await getServerSupabase();
  if (!reader) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  try {
    if ((await memberCanSee(reader, clientId, "case")) !== "client") return NextResponse.json({ error: "Not found" }, { status: 404 });
    const [runs, monitoring] = await Promise.all([loadImportRuns(reader, clientId), loadMonitoringStatus(allowed.db, clientId)]);
    return NextResponse.json({ runs, monitoring }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    await reportError(error, { where: "api/staff/report-imports:get", userId: allowed.member.userId });
    return NextResponse.json({ error: "The import history couldn't be read." }, { status: 500 });
  }
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "staff-report-imports-post", { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readJsonBody(req, 4_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });
  const input = parsed.data;
  if (isDemoMode()) return NextResponse.json({ ok: true, demo: true });
  const allowed = await requireCapability("reports.import");
  if (!allowed.ok) return allowed.response;
  const { db, member } = allowed;
  const reader = await getServerSupabase();
  if (!reader) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  const now = new Date();
  try {
    const result =
      input.action === "provider"
        ? await providerImport(db, reader, member, { clientId: input.clientId, provider: input.provider, autoAudit: input.autoAudit, locale: input.locale }, now)
        : await recordUpload(db, reader, member, { clientId: input.clientId, ok: input.ok, reason: input.reason ?? null, autoAudit: input.autoAudit, locale: input.locale }, now);
    return result.ok ? NextResponse.json(result) : NextResponse.json({ error: result.code, code: result.code }, { status: result.status });
  } catch (error) {
    await reportError(error, { where: `api/staff/report-imports:${input.action}`, userId: member.userId });
    return NextResponse.json({ error: "That didn't work. Nothing changed; try again." }, { status: 500 });
  }
}
