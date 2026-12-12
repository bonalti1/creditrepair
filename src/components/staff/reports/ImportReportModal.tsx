"use client";

import { useState } from "react";
import { auditTeamHref } from "@/lib/audits/data";
import type { AuditLocale } from "@/lib/audits/leadAudit";
import { MONITORING_TEXT } from "@/lib/fulfillment/monitoring";
import { IMPORT_PROVIDERS, IMPORT_SOURCE_LABEL, PROVIDER_NOTE, waitingPartnerMessage, type ImportProvider } from "@/lib/monitoring/providers";
import { importFromProvider, recordUploadRun, type ImportState } from "@/lib/reports/importData";
import { diffLine, IMPORT_STATUS_LABEL, sourceLabel, type ImportRun } from "@/lib/reports/importRuns";
import type { ImportPreview } from "@/lib/reports/merge";
import type { StaffData } from "@/lib/staff/data";
import { shortDateTime } from "@/lib/staff/format";
import { useStaffLocale, useTx } from "@/lib/staff/i18n/StaffLocale";
import type { StaffClient } from "@/lib/staff/types";
import { staffAuthor } from "@/lib/staff/useStaff";
import ReportImport from "@/components/staff/ReportImport";
import { BUREAU_NAME } from "@/lib/reports/merge";
import { itemLabel } from "@/lib/ux/itemDisplay";
import StaffDialog from "@/components/staff/audits/StaffDialog";
import { Chip, DemoNote, GOLD_ROW_BUTTON, pillTab, Switch } from "@/components/staff/ui";

// «Import Credit Report» (docs/FULFILLMENT.md "Importing a credit report"):
// one modal, two ways in.
//
//   Provider import  IdentityIQ (the primary partner) or SmartCredit, the
//                    client's monitoring status, and «Import now». Until a
//                    provider's partner API access exists nothing is called:
//                    the run says "waiting for partner" and names the
//                    settings it needs. The demo runs it end to end with the
//                    demo adapter's data.
//   Upload           the PDF or saved page, read by the AI reader
//                    (ReportImport, src/lib/intake), the same preview and
//                    save as before.
//
// Both show what changed against the report on file, record a run in the
// Import History, and, with «Auto-generate Simple Audit», make the client's
// Lead Audit from the new report.

type Tab = "provider" | "upload";

export default function ImportReportModal({
  client,
  data,
  state,
  teammate,
  onClose,
  onChanged,
}: {
  client: StaffClient;
  data: StaffData;
  state: ImportState | null;
  /** The teammate's first name, for the audit. */
  teammate: string;
  onClose: () => void;
  /** Something was recorded: the page reloads the client and the history. */
  onChanged: () => void | Promise<void>;
}) {
  const t = useTx();
  const { locale } = useStaffLocale();
  const T = MONITORING_TEXT[locale];
  const [tab, setTab] = useState<Tab>("provider");
  const [provider, setProvider] = useState<ImportProvider>("identityiq");
  const [autoAudit, setAutoAudit] = useState(true);
  const auditLocale: AuditLocale = client.locale === "es" ? "es" : "en";
  const [busy, setBusy] = useState(false);
  const [outcome, setOutcome] = useState<{ run: ImportRun; preview: ImportPreview | null; message: string | null } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const demo = data.demo;
  const ready = state?.ready[provider] ?? demo;

  const importNow = async () => {
    setBusy(true);
    setProblem(null);
    setOutcome(null);
    const result = await importFromProvider({ demo, data, client, provider, autoAudit, auditLocale, consoleLocale: locale, by: staffAuthor(), teammate });
    setBusy(false);
    if (!result.ok) {
      setProblem(result.message);
      return;
    }
    setOutcome({ run: result.run, preview: result.preview, message: result.message });
    await onChanged();
  };

  const m = state?.monitoring ?? null;
  const subscription = m?.subscription && m.subscription in T.standing ? T.standing[m.subscription as keyof typeof T.standing] : (m?.subscription ?? t("Sin dato", "Unknown"));

  return (
    <StaffDialog title={t("Importar reporte de crédito", "Import Credit Report")} onClose={onClose} testId="import-modal" wide>
      {demo && (
        <DemoNote className="mb-3" testId="import-demo-note">
          {t(
            "La importación de proveedores corre con datos de muestra del adaptador demo, un poco distintos del reporte en archivo para que veas qué cambió. Se guarda solo en este navegador.",
            "Provider import runs with the demo adapter's sample data, a little different from the report on file so you can see what changed. It's kept in this browser only.",
          )}
        </DemoNote>
      )}
      <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1" role="tablist" aria-label={t("Cómo importar", "How to import")}>
        {(
          [
            ["provider", t("Proveedor", "Provider import")],
            ["upload", t("Subir PDF / HTML guardado", "Upload PDF / saved HTML")],
          ] as const
        ).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)} className={pillTab(tab === key)} data-testid={`import-tab-${key}`}>
            {label}
          </button>
        ))}
      </div>

      <label className="mt-3 flex items-center justify-between gap-3 rounded-[12px] bg-white px-4 py-2 ring-1 ring-slate-200">
        <span className="min-w-0 text-[14px] leading-snug text-slate-800">
          <span className="font-semibold">{t("Generar la auditoría automáticamente", "Auto-generate Simple Audit")}</span>
          <span className="block text-[12.5px] text-slate-500">
            {t(`Después de importar, en ${auditLocale === "es" ? "español" : "inglés"} (el idioma del cliente).`, `After the import, in ${auditLocale === "es" ? "Spanish" : "English"} (the client's language).`)}
          </span>
        </span>
        <Switch on={autoAudit} label={t("Generar la auditoría automáticamente", "Auto-generate Simple Audit")} onChange={setAutoAudit} testId="import-auto-audit" />
      </label>

      {tab === "provider" ? (
        <div className="mt-3" data-testid="import-provider-tab">
          <dl className="card grid grid-cols-2 gap-x-4 gap-y-2 px-4 py-3 text-[13.5px] sm:grid-cols-4" data-testid="import-monitoring-status">
            <div className="min-w-0">
              <dt className="text-slate-500">{t("Proveedor", "Provider")}</dt>
              <dd className="font-medium text-slate-900">{m?.provider ?? t("Sin registrar", "Not recorded")}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-500">{t("Cuenta vinculada", "Account linked")}</dt>
              <dd className="font-medium text-slate-900">{m?.linked ? t("Sí", "Yes") : t("No", "No")}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-500">{t("Última importación", "Last import")}</dt>
              <dd className="font-medium tabular-nums text-slate-900">{m?.lastImport ? shortDateTime(m.lastImport.at, locale) : "—"}</dd>
            </div>
            <div className="min-w-0">
              <dt className="text-slate-500">{t("Suscripción", "Subscription")}</dt>
              <dd className="font-medium text-slate-900">{subscription}</dd>
            </div>
          </dl>

          <fieldset className="mt-3">
            <legend className="text-[13px] font-semibold text-slate-700">{t("De dónde", "From")}</legend>
            <div className="mt-1.5 grid gap-2 sm:grid-cols-2">
              {IMPORT_PROVIDERS.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-pressed={provider === p}
                  onClick={() => {
                    setProvider(p);
                    setOutcome(null);
                  }}
                  className={`pressable flex min-h-14 flex-col items-start justify-center rounded-[12px] border px-4 py-2 text-left ${provider === p ? "border-blue-900 bg-blue-50" : "border-slate-300 bg-white hover:border-amber-500"}`}
                  data-testid={`import-provider-${p}`}
                >
                  <span className="text-[15px] font-semibold text-slate-900">{IMPORT_SOURCE_LABEL[p]}</span>
                  <span className="text-[12.5px] text-slate-500">{PROVIDER_NOTE[locale][p]}</span>
                </button>
              ))}
            </div>
          </fieldset>

          {!ready && (
            <p className="mt-3 rounded-[12px] bg-amber-50 px-4 py-2.5 text-[13.5px] leading-snug text-blue-900 ring-1 ring-inset ring-amber-200" data-testid="import-waiting-partner">
              {waitingPartnerMessage(provider, locale)}
            </p>
          )}

          <button type="button" className={`${GOLD_ROW_BUTTON} mt-3`} disabled={busy} onClick={() => void importNow()} data-testid="import-now">
            {busy ? t("Importando…", "Importing…") : t("Importar ahora", "Import now")}
          </button>
          {problem && (
            <p className="mt-2 text-[13px] font-medium text-red-700" role="alert">
              {problem}
            </p>
          )}
          {outcome && <Outcome outcome={outcome} demo={demo} />}
        </div>
      ) : (
        <div className="mt-3" data-testid="import-upload-tab">
          <ReportImport
            client={client}
            data={data}
            embedded
            initialReaderKey="ai_document"
            onClose={onClose}
            onSampleSaved={onChanged}
            onSavedDetail={async ({ preview }) => {
              const run = await recordUploadRun({ demo, data, client, preview, ok: true, reason: null, autoAudit, auditLocale, teammate });
              if (run) setOutcome({ run, preview: null, message: null });
            }}
            onSaveFailed={async (reason) => {
              await recordUploadRun({ demo, data, client, preview: null, ok: false, reason, autoAudit, auditLocale, teammate });
              await onChanged();
            }}
            onSaved={async () => {
              await onChanged();
            }}
          />
          {outcome && <Outcome outcome={outcome} demo={demo} />}
        </div>
      )}
    </StaffDialog>
  );
}

function Outcome({ outcome, demo }: { outcome: { run: ImportRun; preview: ImportPreview | null; message: string | null }; demo: boolean }) {
  const t = useTx();
  const { locale } = useStaffLocale();
  const { run } = outcome;
  const tone = run.status === "succeeded" ? "bg-green-50 text-green-700" : run.status === "waiting_partner" ? "bg-amber-100 text-blue-900" : "bg-red-50 text-red-700";
  return (
    <div className="mt-4 space-y-3" data-testid="import-outcome">
      <div className="rounded-[12px] bg-white px-4 py-3 ring-1 ring-slate-200">
        <p className="flex flex-wrap items-center gap-2 text-[14.5px] font-semibold text-slate-900">
          {sourceLabel(run.provider, locale)}
          {demo && run.provider !== "upload" ? " · demo" : ""}
          <Chip tone={tone}>{IMPORT_STATUS_LABEL[locale][run.status]}</Chip>
        </p>
        {outcome.message && run.status !== "succeeded" && <p className="mt-1 text-[13.5px] leading-snug text-slate-700">{outcome.message}</p>}
        {run.status === "succeeded" && (
          <p className="mt-1 text-[13.5px] text-slate-700" data-testid="import-outcome-diff">
            {t(`${run.itemCount ?? 0} puntos`, `${run.itemCount ?? 0} items`)} · {diffLine(run, locale)}
          </p>
        )}
        {run.auditId && (
          <a href={auditTeamHref({ id: run.auditId })} target="_blank" rel="noopener" className="mt-2 inline-flex min-h-11 items-center text-[14px] font-semibold text-blue-700 underline-offset-2 hover:underline" data-testid="import-outcome-audit">
            {t("Abrir la auditoría generada", "Open the generated audit")}
          </a>
        )}
      </div>
      {outcome.preview?.comparison && <DiffList preview={outcome.preview} />}
    </div>
  );
}

/** What changed against the report before: new, no longer reported, changed (staff words; the client never reads this). */
function DiffList({ preview }: { preview: ImportPreview }) {
  const t = useTx();
  const { locale } = useStaffLocale();
  const c = preview.comparison!;
  const groups: Array<{ key: string; title: string; lines: Array<{ id: string; text: string; detail?: string }> }> = [
    { key: "added", title: t("Nuevos", "New items"), lines: c.added.map((i) => ({ id: i.fingerprint, text: `${BUREAU_NAME[i.bureau]} · ${itemLabel(i, locale)}` })) },
    { key: "removed", title: t("Ya no aparecen", "No longer reported"), lines: c.removed.map(({ item }) => ({ id: item.fingerprint, text: `${BUREAU_NAME[item.bureau]} · ${itemLabel(item, locale)}` })) },
    { key: "changed", title: t("Cambiaron (saldo o estado)", "Changed (balance or status)"), lines: c.changed.map(({ item, differences }) => ({ id: item.fingerprint, text: `${BUREAU_NAME[item.bureau]} · ${itemLabel(item, locale)}`, detail: differences.join(" · ") })) },
  ];
  return (
    <div className="card px-4 py-3" data-testid="import-diff">
      <p className="text-[12px] font-semibold uppercase tracking-wide text-slate-500">
        {t(`Contra el reporte del ${shortDateTime(c.previousDate, "es")}`, `Against the ${shortDateTime(c.previousDate, "en")} report`)}
      </p>
      {groups.map((g) => (
        <div key={g.key} className="mt-2" data-testid={`import-diff-${g.key}`}>
          <p className="text-[14px] font-semibold text-slate-900">
            {g.title} <span className="font-normal tabular-nums text-slate-500">· {g.lines.length}</span>
          </p>
          {g.lines.length > 0 && (
            <ul className="mt-0.5 space-y-0.5">
              {g.lines.map((l) => (
                <li key={l.id} className="break-words text-[13.5px] leading-snug text-slate-700">
                  {l.text}
                  {l.detail && <span className="block text-[12.5px] text-slate-500">{l.detail}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}
