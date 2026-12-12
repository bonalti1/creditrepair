"use client";

import { auditTeamHref } from "@/lib/audits/data";
import { diffLine, IMPORT_STATUS_LABEL, sourceLabel, type ImportRun } from "@/lib/reports/importRuns";
import { shortDateTime } from "@/lib/staff/format";
import { useStaffLocale, useTx } from "@/lib/staff/i18n/StaffLocale";
import { Chip } from "@/components/staff/ui";

// The client's Import History (docs/FULFILLMENT.md "Importing a credit
// report"): every «Import Credit Report» run, newest first: when, from where
// (IdentityIQ, SmartCredit, an upload, the demo), how it went (succeeded,
// waiting for partner access, failed with the reason), the items found and
// what changed, and the Lead Audit it generated. A table from a laptop up; one
// card per run on a phone.

const TONE = {
  succeeded: "bg-green-50 text-green-700",
  waiting_partner: "bg-amber-100 text-blue-900",
  failed: "bg-red-50 text-red-700",
} as const;

export default function ImportHistory({ runs, demo }: { runs: ImportRun[]; demo: boolean }) {
  const t = useTx();
  const { locale } = useStaffLocale();
  if (runs.length === 0) {
    return (
      <p className="card px-5 py-4 text-[14px] leading-snug text-slate-500" data-testid="import-history-empty">
        {t("Todavía no hay importaciones con «Importar reporte de crédito».", "No runs of “Import Credit Report” yet.")}
      </p>
    );
  }
  const provider = (run: ImportRun) => `${sourceLabel(run.provider, locale)}${demo && run.provider !== "upload" && run.provider !== "demo" ? " · demo" : ""}`;
  const audit = (run: ImportRun) =>
    run.auditId ? (
      <a href={auditTeamHref({ id: run.auditId })} target="_blank" rel="noopener" className="font-semibold text-blue-700 underline-offset-2 hover:underline" data-testid="import-history-audit">
        {t("Ver auditoría", "Open audit")}
      </a>
    ) : run.autoAudit && run.status === "succeeded" ? (
      <span className="text-slate-500">{t("No se pudo generar", "Couldn't be generated")}</span>
    ) : (
      <span className="text-slate-400">—</span>
    );
  return (
    <div data-testid="import-history">
      <table className="card hidden w-full overflow-hidden text-left text-[13.5px] md:table">
        <thead className="border-b hairline bg-slate-50 text-[12px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-2.5">{t("Fecha", "Date")}</th>
            <th className="px-3 py-2.5">{t("Proveedor", "Provider")}</th>
            <th className="px-3 py-2.5">{t("Estado", "Status")}</th>
            <th className="px-3 py-2.5 text-right">{t("Puntos", "Items")}</th>
            <th className="px-3 py-2.5">{t("Cambios", "Changes")}</th>
            <th className="px-4 py-2.5">{t("Auditoría", "Audit")}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {runs.map((run) => (
            <tr key={run.id} data-testid="import-history-row" className="align-top">
              <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-slate-700">
                {shortDateTime(run.at, locale)}
                {run.by ? <span className="block text-[12px] text-slate-500">{run.by}</span> : null}
              </td>
              <td className="px-3 py-2.5 text-slate-900">{provider(run)}</td>
              <td className="px-3 py-2.5">
                <Chip tone={TONE[run.status]}>{IMPORT_STATUS_LABEL[locale][run.status]}</Chip>
                {run.reason && <span className="mt-1 block max-w-xs text-[12.5px] leading-snug text-slate-500">{run.reason}</span>}
              </td>
              <td className="px-3 py-2.5 text-right tabular-nums text-slate-900">{run.itemCount ?? "—"}</td>
              <td className="px-3 py-2.5 text-slate-600">{run.status === "succeeded" ? diffLine(run, locale) : "—"}</td>
              <td className="px-4 py-2.5">{audit(run)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <ul className="space-y-2 md:hidden">
        {runs.map((run) => (
          <li key={run.id} className="card px-4 py-3" data-testid="import-history-row-phone">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[14.5px] font-semibold text-slate-900">{provider(run)}</p>
              <Chip tone={TONE[run.status]}>{IMPORT_STATUS_LABEL[locale][run.status]}</Chip>
            </div>
            <p className="mt-0.5 text-[12.5px] tabular-nums text-slate-500">
              {shortDateTime(run.at, locale)}
              {run.by ? ` · ${run.by}` : ""}
            </p>
            {run.reason && <p className="mt-1 text-[13px] leading-snug text-slate-600">{run.reason}</p>}
            {run.status === "succeeded" && (
              <p className="mt-1 text-[13px] text-slate-700">
                {t(`${run.itemCount ?? 0} puntos`, `${run.itemCount ?? 0} items`)} · {diffLine(run, locale)}
              </p>
            )}
            <p className="mt-1 text-[13px]">{audit(run)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}
