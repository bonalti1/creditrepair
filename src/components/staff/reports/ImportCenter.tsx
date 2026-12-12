"use client";

import { useCallback, useEffect, useState } from "react";
import { AUDITS_CHANGED_EVENT } from "@/lib/audits/demoStore";
import { loadImportState, type ImportState } from "@/lib/reports/importData";
import type { StaffData } from "@/lib/staff/data";
import { useTx } from "@/lib/staff/i18n/StaffLocale";
import type { StaffClient } from "@/lib/staff/types";
import Icon from "@/components/Icon";
import LeadAuditPanel from "@/components/staff/audits/LeadAuditPanel";
import { GOLD_ROW_BUTTON } from "@/components/staff/ui";
import ImportHistory from "./ImportHistory";
import ImportReportModal from "./ImportReportModal";

// The top of a client's Reports tab (docs/FULFILLMENT.md "Importing a credit
// report"): «Import Credit Report», the client's Lead Audit, and the Import
// History. Also «useImportCenter» for the Monitoring card's own button.

export function useImportState(demo: boolean, client: StaffClient | null) {
  const [state, setState] = useState<ImportState | null>(null);
  const reload = useCallback(async () => {
    if (!client) return;
    setState(await loadImportState(demo, client, new Date()));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [demo, client?.id, client?.report?.pulledAt]);
  useEffect(() => {
    void reload();
    const again = () => void reload();
    window.addEventListener(AUDITS_CHANGED_EVENT, again);
    return () => window.removeEventListener(AUDITS_CHANGED_EVENT, again);
  }, [reload]);
  return { state, reload };
}

/** «Import Credit Report» as a button that opens the modal (the Monitoring card and the Reports tab). */
export function ImportReportButton({ client, data, teammate, onChanged, className = "" }: { client: StaffClient; data: StaffData; teammate: string; onChanged: () => void | Promise<void>; className?: string }) {
  const t = useTx();
  const [open, setOpen] = useState(false);
  const { state, reload } = useImportState(data.demo, open ? client : null);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={`${GOLD_ROW_BUTTON} gap-1.5 ${className}`} data-testid="import-credit-report">
        <Icon name="download" size={16} />
        {t("Importar reporte de crédito", "Import Credit Report")}
      </button>
      {open && (
        <ImportReportModal
          client={client}
          data={data}
          state={state}
          teammate={teammate}
          onClose={() => setOpen(false)}
          onChanged={async () => {
            await onChanged();
            await reload();
          }}
        />
      )}
    </>
  );
}

export default function ImportCenter({ client, data, canImport, teammate, onChanged }: { client: StaffClient; data: StaffData; canImport: boolean; teammate: string; onChanged: () => void | Promise<void> }) {
  const t = useTx();
  const { state, reload } = useImportState(data.demo, client);
  const refresh = async () => {
    await onChanged();
    await reload();
  };
  return (
    <div className="mb-5 space-y-4" data-testid="import-center">
      {canImport && (
        <div className="card flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <p className="min-w-0 flex-1 basis-60 text-[14px] leading-snug text-slate-600">
            {t(
              "Trae el reporte del proveedor de monitoreo (IdentityIQ o SmartCredit) o sube el PDF o la página guardada. Verás qué cambió, y puedes generar la auditoría en el mismo paso.",
              "Bring the report in from the monitoring provider (IdentityIQ or SmartCredit), or upload the PDF or saved page. You'll see what changed, and can generate the audit in the same step.",
            )}
          </p>
          <ImportReportButton client={client} data={data} teammate={teammate} onChanged={refresh} />
        </div>
      )}
      {canImport && client.report && (
        <div className="card px-5 py-4">
          <LeadAuditPanel target={{ kind: "client", client }} defaultLocale={client.locale === "es" ? "es" : "en"} teammate={teammate} demo={data.demo} personLabel={t("Cliente", "Client")} framed={false} />
        </div>
      )}
      <section aria-labelledby="import-history-title">
        <h3 id="import-history-title" className="mb-2 px-1 text-[13px] font-semibold uppercase tracking-wide text-slate-500">
          {t("Historial de importaciones", "Import History")}
        </h3>
        <ImportHistory runs={state?.runs ?? []} demo={data.demo} />
      </section>
    </div>
  );
}
