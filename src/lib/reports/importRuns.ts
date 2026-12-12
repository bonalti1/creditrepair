import type { RawReport } from "../domain/parser";
import type { NormalizedReport } from "../domain/types";
import { IMPORT_SOURCE_LABEL, IMPORT_SOURCE_LABEL_ES, type ImportProvider, type ImportSource } from "../monitoring/providers";
import type { ImportPreview } from "./merge";
import { BUREAU_ORDER, toRawReport } from "./merge";

// «Import Credit Report» runs (migration 0048 report_imports,
// docs/FULFILLMENT.md "Importing a credit report"): one row per time a
// teammate pressed «Import now» or saved an uploaded report, with what came
// of it. The Import History table on the client's Reports tab reads them.
// Pure and browser-safe: the demo, the screens and the server share it.

export type ImportRunStatus = "succeeded" | "waiting_partner" | "failed";

export interface ImportRun {
  id: string;
  at: string;
  provider: ImportSource;
  status: ImportRunStatus;
  /** Why it did not succeed, in the words the screen showed. Null when it succeeded. */
  reason: string | null;
  itemCount: number | null;
  added: number | null;
  removed: number | null;
  changed: number | null;
  autoAudit: boolean;
  /** The Lead Audit it generated, if any (its id: /auditoria/<id> for the team). */
  auditId: string | null;
  by: string;
}

export interface ImportDiff {
  added: number;
  removed: number;
  changed: number;
}

/** What changed against the report on file (reports/merge.ts importPreview); zeros for a first report. */
export function diffOf(preview: Pick<ImportPreview, "comparison">): ImportDiff {
  const c = preview.comparison;
  return c ? { added: c.added.length, removed: c.removed.length, changed: c.changed.length } : { added: 0, removed: 0, changed: 0 };
}

export const IMPORT_STATUS_LABEL: Record<"en" | "es", Record<ImportRunStatus, string>> = {
  en: { succeeded: "Succeeded", waiting_partner: "Waiting for partner", failed: "Failed" },
  es: { succeeded: "Listo", waiting_partner: "Esperando al socio", failed: "Falló" },
};

export function sourceLabel(source: ImportSource, locale: "en" | "es"): string {
  return (locale === "es" ? IMPORT_SOURCE_LABEL_ES : IMPORT_SOURCE_LABEL)[source];
}

/** "3 new · 1 no longer reported · 2 changed" (or "First report"). */
export function diffLine(run: Pick<ImportRun, "added" | "removed" | "changed">, locale: "en" | "es"): string {
  if (run.added === null && run.removed === null && run.changed === null) return "—";
  const es = locale === "es";
  const parts = [
    es ? `${run.added ?? 0} ${run.added === 1 ? "nuevo" : "nuevos"}` : `${run.added ?? 0} new`,
    es ? `${run.removed ?? 0} ya no ${run.removed === 1 ? "aparece" : "aparecen"}` : `${run.removed ?? 0} no longer reported`,
    es ? `${run.changed ?? 0} ${run.changed === 1 ? "cambió" : "cambiaron"}` : `${run.changed ?? 0} changed`,
  ];
  return parts.join(" · ");
}

/** Newest first. */
export function sortRuns(runs: readonly ImportRun[]): ImportRun[] {
  return [...runs].sort((a, b) => b.at.localeCompare(a.at) || b.id.localeCompare(a.id));
}

// ── The demo's provider pull ────────────────────────────────────────────

/**
 * DEMO DATA: what the demo adapter "pulls" for a client: the report on file,
 * dated now, a little different from it so the diff has something to show:
 * one negative account no longer reported on one bureau, one account's
 * balance changed, and one new hard inquiry. Scores stay as they were (the
 * console never shows a score moving because of the demo). Nobody's report.
 */
export function demoProviderPull(report: NormalizedReport, provider: ImportProvider, now: Date): RawReport {
  const raw = structuredClone(toRawReport(report));
  raw.source = `demo-${provider}`;
  // A second later than the report on file at the least: "newer" is the import's rule.
  const at = Math.max(now.getTime(), Date.parse(report.pulledAt) + 1000);
  raw.pulledAt = new Date(at).toISOString();
  const bureaus = BUREAU_ORDER.filter((b) => raw.bureaus[b]);
  const first = bureaus[0];
  if (!first) return raw;

  // 1. One negative account is no longer reported (the bureau with the most of them).
  const NEG = /collection|charge.?off|late|delinquen|repossess|derog|default/i;
  const negOf = (b: (typeof bureaus)[number]) => raw.bureaus[b]!.tradelines.filter((t) => NEG.test(`${t.status} ${t.paymentStatus}`));
  const busiest = [...bureaus].sort((a, b) => negOf(b).length - negOf(a).length)[0]!;
  const gone = negOf(busiest)[0];
  if (gone) raw.bureaus[busiest]!.tradelines = raw.bureaus[busiest]!.tradelines.filter((t) => t !== gone);

  // 2. One account's balance changed (the first with a balance that is still listed).
  for (const b of bureaus) {
    const t = raw.bureaus[b]!.tradelines.find((x) => typeof x.balance === "number" && x.balance > 0);
    if (t) {
      t.balance = Math.max(0, Math.round((t.balance as number) * 0.9));
      break;
    }
  }

  // 3. One new hard inquiry, three days before the pull.
  const day = new Date(at - 3 * 86_400_000).toISOString().slice(0, 10);
  raw.bureaus[first]!.inquiries = [...raw.bureaus[first]!.inquiries, { inquirer: "SAMPLE AUTO FINANCE", date: day, type: "hard" }];
  return raw;
}
