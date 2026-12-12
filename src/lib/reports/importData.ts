import { generateAudit } from "../audits/data";
import { attachDemoRunAudit, demoImportRuns, saveDemoImportRun } from "../audits/demoStore";
import type { AuditLocale } from "../audits/leadAudit";
import { DEMO_REPORT } from "../demo";
import { monitoringSummary } from "../fulfillment/monitoring";
import { IMPORT_PROVIDERS, providerImportGate, waitingPartnerMessage, type ImportProvider } from "../monitoring/providers";
import type { StaffData } from "../staff/data";
import type { StaffClient } from "../staff/types";
import { diffOf, demoProviderPull, type ImportRun } from "./importRuns";
import { importPreview, type ImportPreview } from "./merge";

// Where «Import Credit Report» gets the client's Import History and
// monitoring status, and records what a teammate does (docs/FULFILLMENT.md
// "Importing a credit report"). With a database: /api/staff/report-imports
// (and /api/staff/reports for the report itself), which check everything
// again. In the demo: the whole flow runs in this browser with the demo
// adapter's data (reports/importRuns.ts demoProviderPull), and the history
// is kept here (audits/demoStore.ts). Nothing is sent anywhere.

export interface MonitoringStatusView {
  provider: string | null;
  linked: boolean;
  /** active | cancelled | unknown | not_checked (fulfillment/monitoring.ts), or the provider's own word. */
  subscription: string | null;
  /** The newest run, or the newest report's date when there is no run. */
  lastImport: { at: string; provider: string | null } | null;
}

export interface ImportState {
  runs: ImportRun[];
  monitoring: MonitoringStatusView;
  /** Whether «Import now» may call each provider (the adapters say; the demo always may). */
  ready: Record<ImportProvider, boolean>;
}

async function call(path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, status: 0, data: { code: "offline" } };
  }
}

/** Neither provider's report access is built yet (monitoring/identityiq.ts, smartcredit.ts): mirrored here for the screen. */
const PROVIDER_READY: Record<ImportProvider, boolean> = { identityiq: false, smartcredit: false };

export async function loadImportState(demo: boolean, client: StaffClient, now: Date): Promise<ImportState> {
  const summary = monitoringSummary(client, now);
  const ready = Object.fromEntries(IMPORT_PROVIDERS.map((p) => [p, providerImportGate(p, { demo, adapterReady: PROVIDER_READY[p] }).ready])) as Record<ImportProvider, boolean>;
  const lastReport = client.report ? { at: client.report.pulledAt, provider: null } : null;
  if (demo) {
    const runs = demoImportRuns(client.id);
    const newest = runs.find((r) => r.status === "succeeded");
    return {
      runs,
      monitoring: { provider: summary.provider ?? "IdentityIQ", linked: false, subscription: summary.standing, lastImport: newest ? { at: newest.at, provider: newest.provider } : lastReport },
      ready,
    };
  }
  const answer = await call(`/api/staff/report-imports?clientId=${encodeURIComponent(client.id)}`);
  const runs = answer.ok ? ((answer.data.runs as ImportRun[]) ?? []) : [];
  const m = (answer.data.monitoring ?? null) as { provider: string | null; linked: boolean; subscription: string | null } | null;
  const newest = runs.find((r) => r.status === "succeeded");
  return {
    runs,
    monitoring: {
      provider: m?.provider ?? summary.provider,
      linked: m?.linked === true,
      subscription: m?.subscription ?? summary.standing,
      lastImport: newest ? { at: newest.at, provider: newest.provider } : lastReport,
    },
    ready,
  };
}

export type ProviderImportResult =
  | { ok: true; run: ImportRun; preview: ImportPreview | null; message: string | null }
  | { ok: false; message: string };

/**
 * «Import now». Demo: the demo adapter's pull (a little different from the
 * report on file), the same preview and save as any import, the run, and the
 * client's audit when asked. Database: the server decides (today: "waiting
 * for partner access", nothing called).
 */
export async function importFromProvider(
  input: { demo: boolean; data: StaffData; client: StaffClient; provider: ImportProvider; autoAudit: boolean; auditLocale: AuditLocale; consoleLocale: "en" | "es"; by: string; teammate: string },
  now: Date = new Date(),
): Promise<ProviderImportResult> {
  const { client } = input;
  if (!input.demo) {
    const answer = await call("/api/staff/report-imports", { action: "provider", clientId: client.id, provider: input.provider, autoAudit: input.autoAudit, locale: input.auditLocale });
    if (!answer.ok) return { ok: false, message: String(answer.data.message ?? answer.data.error ?? "error") };
    const run = answer.data.run as ImportRun;
    const message = run.status === "waiting_partner" ? waitingPartnerMessage(input.provider, input.consoleLocale) : ((answer.data.message as string | null) ?? null);
    return { ok: true, run, preview: null, message };
  }
  const raw = demoProviderPull(client.report ?? DEMO_REPORT, input.provider, now);
  const preview = importPreview(client, raw, now.toISOString(), input.consoleLocale);
  const base = { id: `demo-run-${now.getTime()}`, at: now.toISOString(), provider: input.provider, autoAudit: input.autoAudit, auditId: null, by: input.teammate } as const;
  if (preview.blocked) {
    const run: ImportRun = { ...base, status: "failed", reason: preview.blocked, itemCount: null, added: null, removed: null, changed: null };
    saveDemoImportRun(client.id, run);
    return { ok: true, run, preview, message: preview.blocked };
  }
  try {
    await input.data.saveReport(client.id, { readerKey: "credalti_json", report: raw, by: input.by, source: JSON.stringify(raw) });
  } catch (error) {
    const reason = error instanceof Error ? error.message : "The report couldn't be saved.";
    const run: ImportRun = { ...base, status: "failed", reason, itemCount: null, added: null, removed: null, changed: null };
    saveDemoImportRun(client.id, run);
    return { ok: true, run, preview, message: reason };
  }
  const diff = diffOf(preview);
  let run: ImportRun = { ...base, status: "succeeded", reason: null, itemCount: preview.total, ...diff };
  saveDemoImportRun(client.id, run);
  if (input.autoAudit) run = await demoAutoAudit(input.data, client.id, run, input.auditLocale, input.teammate);
  return { ok: true, run, preview, message: null };
}

async function demoAutoAudit(data: StaffData, clientId: string, run: ImportRun, locale: AuditLocale, teammate: string): Promise<ImportRun> {
  const updated = await data.getClient(clientId);
  if (!updated) return run;
  const audit = await generateAudit({ kind: "client", client: updated }, locale, teammate);
  if (!audit.ok) return run;
  attachDemoRunAudit(clientId, run.id, audit.audit.id);
  return { ...run, auditId: audit.audit.id };
}

/** «Upload PDF / saved HTML» saved (or could not save) a report: the run, and the audit when asked. */
export async function recordUploadRun(
  input: { demo: boolean; data: StaffData; client: StaffClient; preview: ImportPreview | null; ok: boolean; reason: string | null; autoAudit: boolean; auditLocale: AuditLocale; teammate: string },
  now: Date = new Date(),
): Promise<ImportRun | null> {
  if (!input.demo) {
    const answer = await call("/api/staff/report-imports", { action: "upload", clientId: input.client.id, ok: input.ok, reason: input.reason, autoAudit: input.autoAudit, locale: input.auditLocale });
    return answer.ok ? ((answer.data.run as ImportRun) ?? null) : null;
  }
  const base = { id: `demo-run-${now.getTime()}`, at: now.toISOString(), provider: "upload" as const, autoAudit: input.autoAudit, auditId: null, by: input.teammate };
  if (!input.ok || !input.preview) {
    const run: ImportRun = { ...base, status: "failed", reason: input.reason ?? "The report couldn't be saved.", itemCount: null, added: null, removed: null, changed: null };
    saveDemoImportRun(input.client.id, run);
    return run;
  }
  let run: ImportRun = { ...base, status: "succeeded", reason: null, itemCount: input.preview.total, ...diffOf(input.preview) };
  saveDemoImportRun(input.client.id, run);
  if (input.autoAudit) run = await demoAutoAudit(input.data, input.client.id, run, input.auditLocale, input.teammate);
  return run;
}
