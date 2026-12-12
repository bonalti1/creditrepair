import type { SupabaseClient } from "@supabase/supabase-js";
import { generateClientAudit } from "../audits/server";
import type { AuditLocale } from "../audits/leadAudit";
import { monitoringAdapter } from "../monitoring";
import { providerImportGate, waitingPartnerMessage, type ImportProvider, type ImportSource } from "../monitoring/providers";
import type { StaffMember } from "../staff/access";
import { importStaffReport, memberCanSee } from "../staff/actions";
import type { ImportRun, ImportRunStatus } from "./importRuns";

// «Import Credit Report» on the server (migration 0051 report_imports,
// docs/FULFILLMENT.md "Importing a credit report"). The route checked the
// member's capability (reports.import); the client must be one whose case
// they see (staff_can_see_case, through their own connection). Every run is
// recorded, the ones that did not succeed too, with the reason the screen
// showed. Nothing here writes what a client said about an item.

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const int = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.round(v)) : null);

export function runFromRow(r: Row): ImportRun {
  const statuses: ImportRunStatus[] = ["succeeded", "waiting_partner", "failed"];
  const sources: ImportSource[] = ["identityiq", "smartcredit", "upload", "demo"];
  return {
    id: String(r.id),
    at: new Date(String(r.created_at)).toISOString(),
    provider: sources.find((s) => s === r.provider) ?? "upload",
    status: statuses.find((s) => s === r.status) ?? "failed",
    reason: str(r.reason),
    itemCount: int(r.item_count),
    added: int(r.added_count),
    removed: int(r.removed_count),
    changed: int(r.changed_count),
    autoAudit: r.auto_audit === true,
    auditId: str(r.audit_id),
    by: str(r.by_name) ?? "",
  };
}

export interface MonitoringStatus {
  /** The provider on record (monitoring_subscriptions, else the team's last check). */
  provider: string | null;
  /** The client's provider account is linked to us (an account id on record). Never their password. */
  linked: boolean;
  /** As the provider or the team's check says; null when unknown. */
  subscription: string | null;
}

export async function loadImportRuns(reader: SupabaseClient, clientId: string): Promise<ImportRun[]> {
  const { data, error } = await reader.from("report_imports").select("*").eq("user_id", clientId).order("created_at", { ascending: false }).limit(50);
  if (error) {
    if (error.code === "42P01" || /does not exist/i.test(error.message)) return [];
    throw new Error(`report_imports: ${error.message}`);
  }
  return ((data as Row[] | null) ?? []).map(runFromRow);
}

export async function loadMonitoringStatus(db: SupabaseClient, clientId: string): Promise<MonitoringStatus> {
  const { data } = await db.from("monitoring_subscriptions").select("provider, external_id, status").eq("user_id", clientId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  const row = data as Row | null;
  const provider = str(row?.provider);
  return {
    provider: provider === "identityiq" ? "IdentityIQ" : provider === "smartcredit" ? "SmartCredit" : provider,
    linked: Boolean(str(row?.external_id)),
    subscription: str(row?.status),
  };
}

async function recordRun(
  db: SupabaseClient,
  member: Pick<StaffMember, "userId" | "name" | "handle">,
  input: { clientId: string; provider: ImportSource; status: ImportRunStatus; reason: string | null; itemCount: number | null; added: number | null; removed: number | null; changed: number | null; pullId: string | null; autoAudit: boolean },
  now: Date,
): Promise<ImportRun> {
  const { data, error } = await db
    .from("report_imports")
    .insert({
      user_id: input.clientId,
      provider: input.provider,
      status: input.status,
      reason: input.status === "succeeded" ? null : (input.reason ?? "—").slice(0, 300),
      item_count: input.itemCount,
      added_count: input.added,
      removed_count: input.removed,
      changed_count: input.changed,
      pull_id: input.pullId,
      auto_audit: input.autoAudit,
      by_user: member.userId,
      by_name: member.name.slice(0, 80) || member.handle,
      created_at: now.toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(`report_imports insert: ${error?.message ?? "no row"}`);
  return runFromRow(data as Row);
}

/** After a successful run with «Auto-generate Simple Audit»: the client's audit, attached to the run. */
async function autoAudit(db: SupabaseClient, reader: SupabaseClient, member: StaffMember, run: ImportRun, clientId: string, locale: AuditLocale, now: Date): Promise<ImportRun> {
  const result = await generateClientAudit(db, reader, member, { clientId, locale }, now);
  if (!result.ok) return run;
  await db.from("report_imports").update({ audit_id: result.audit.id }).eq("id", run.id);
  return { ...run, auditId: result.audit.id };
}

export type ImportOutcome = { ok: true; run: ImportRun; message: string | null } | { ok: false; status: number; code: string; message?: string };

/**
 * «Import now» from a provider. A provider whose report access is not built
 * (IdentityIQ and SmartCredit today: no partner API documentation yet) is
 * never called: the run is recorded as "waiting for partner" with the
 * settings it needs, and the team uploads the PDF meanwhile.
 */
export async function providerImport(
  db: SupabaseClient,
  reader: SupabaseClient,
  member: StaffMember,
  input: { clientId: string; provider: ImportProvider; autoAudit: boolean; locale: AuditLocale },
  now: Date,
): Promise<ImportOutcome> {
  if ((await memberCanSee(reader, input.clientId, "case")) !== "client") return { ok: false, status: 404, code: "not_visible" };
  const adapter = monitoringAdapter(input.provider);
  const gate = providerImportGate(input.provider, { demo: false, adapterReady: Boolean(adapter) && adapter!.importReady !== false });
  if (!gate.ready || !adapter) {
    const message = waitingPartnerMessage(input.provider, "en");
    const run = await recordRun(db, member, { clientId: input.clientId, provider: input.provider, status: "waiting_partner", reason: message, itemCount: null, added: null, removed: null, changed: null, pullId: null, autoAudit: input.autoAudit }, now);
    return { ok: true, run, message: waitingPartnerMessage(input.provider, input.locale) };
  }
  // A provider with report access built: its report goes through the same import as any other.
  const { data: sub } = await db.from("monitoring_subscriptions").select("external_id").eq("user_id", input.clientId).order("updated_at", { ascending: false }).limit(1).maybeSingle();
  const externalId = str((sub as Row | null)?.external_id);
  const fail = async (reason: string) => {
    const run = await recordRun(db, member, { clientId: input.clientId, provider: input.provider, status: "failed", reason, itemCount: null, added: null, removed: null, changed: null, pullId: null, autoAudit: input.autoAudit }, now);
    return { ok: true as const, run, message: reason };
  };
  if (!externalId) return fail("The client's provider account isn't linked yet.");
  let source: string;
  try {
    source = JSON.stringify(await adapter.fetchReport(externalId));
  } catch (error) {
    return fail(`The provider didn't answer: ${error instanceof Error ? error.message.slice(0, 200) : "unknown error"}`);
  }
  const result = await importStaffReport(db, reader, member, { clientId: input.clientId, readerKey: "credalti_json", source }, now);
  if (!result.ok) return fail(result.message.slice(0, 300));
  return recordSucceeded(db, reader, member, { clientId: input.clientId, provider: input.provider, pullId: result.pullId, autoAudit: input.autoAudit, locale: input.locale }, now);
}

async function recordSucceeded(
  db: SupabaseClient,
  reader: SupabaseClient,
  member: StaffMember,
  input: { clientId: string; provider: ImportSource; pullId: string; autoAudit: boolean; locale: AuditLocale },
  now: Date,
): Promise<ImportOutcome> {
  // What the import itself recorded on the pull (staff/actions.ts importStaffReport): never the browser's numbers.
  const { data: pull } = await reader.from("report_pulls").select("id, import_summary").eq("id", input.pullId).maybeSingle();
  const summary = ((pull as Row | null)?.import_summary ?? {}) as Row;
  let run = await recordRun(
    db,
    member,
    { clientId: input.clientId, provider: input.provider, status: "succeeded", reason: null, itemCount: int(summary.itemCount), added: int(summary.added), removed: int(summary.removed), changed: int(summary.changed), pullId: input.pullId, autoAudit: input.autoAudit },
    now,
  );
  if (input.autoAudit) run = await autoAudit(db, reader, member, run, input.clientId, input.locale, now);
  return { ok: true, run, message: null };
}

/**
 * «Upload PDF / saved HTML» saved a report (through /api/staff/reports, the
 * AI reader): record the run against the client's newest report, and the
 * audit when asked. A failed upload is recorded with its reason.
 */
export async function recordUpload(
  db: SupabaseClient,
  reader: SupabaseClient,
  member: StaffMember,
  input: { clientId: string; ok: boolean; reason: string | null; autoAudit: boolean; locale: AuditLocale },
  now: Date,
): Promise<ImportOutcome> {
  if ((await memberCanSee(reader, input.clientId, "case")) !== "client") return { ok: false, status: 404, code: "not_visible" };
  if (!input.ok) {
    const run = await recordRun(db, member, { clientId: input.clientId, provider: "upload", status: "failed", reason: input.reason ?? "The report couldn't be saved.", itemCount: null, added: null, removed: null, changed: null, pullId: null, autoAudit: input.autoAudit }, now);
    return { ok: true, run, message: null };
  }
  const { data: newest } = await reader.from("report_pulls").select("id").eq("user_id", input.clientId).order("pulled_at", { ascending: false }).limit(1).maybeSingle();
  const pullId = str((newest as Row | null)?.id);
  if (!pullId) return { ok: false, status: 409, code: "no_report" };
  return recordSucceeded(db, reader, member, { clientId: input.clientId, provider: "upload", pullId, autoAudit: input.autoAudit, locale: input.locale }, now);
}
