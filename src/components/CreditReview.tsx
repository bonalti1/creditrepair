import type { ReactNode } from "react";
import type { DataCheck } from "@/lib/domain/checks";
import type { ReportItem } from "@/lib/domain/types";
import type { Locale } from "@/lib/i18n/dictionaries";
import { BUREAU_NAME } from "@/lib/ux/roundCopy";
import { compareBureaus, evidenceHint, reviewFacts, type Comparison } from "@/lib/ux/creditReview";
import DataChecks from "@/components/DataChecks";
import ItemFacts from "@/components/ItemFacts";
import { InfoNote } from "@/components/RoundNotes";

export function BureauComparison({ data, locale, current }: { data: Comparison; locale: Locale; current?: string }) {
  const es = locale === "es";
  return (
    <div data-testid="bureau-comparison" className="mt-2 rounded-xl bg-slate-50 p-2.5">
      <table className="w-full table-fixed text-center text-[13px] leading-snug [overflow-wrap:anywhere]">
        <caption className="sr-only">{es ? "Datos por buró" : "Reported details by bureau"}</caption>
        <thead>
          <tr>
            {data.bureaus.map((b) => (
              <th key={b} scope="col" className={`pb-1.5 text-xs font-semibold ${b === current ? "text-blue-700" : "text-slate-700"}`}>{BUREAU_NAME[b]}</th>
            ))}
          </tr>
        </thead>
        {data.rows.map((row) => (
          <tbody key={row.label} className="border-t hairline">
            <tr><th scope="rowgroup" colSpan={data.bureaus.length} className="pt-1.5 text-xs font-medium text-slate-600">{row.label}</th></tr>
            <tr>{row.values.map((value, i) => (
              <td key={data.bureaus[i]} className="px-0.5 pb-2 pt-1 font-semibold tabular-nums text-slate-900">
                {value ?? <span className="font-normal text-slate-600">{es ? "Sin dato" : "No data"}</span>}
              </td>
            ))}</tr>
          </tbody>
        ))}
      </table>
      <p className="mt-1 text-xs leading-relaxed text-slate-600">
        {es ? "Las fechas de actualización pueden variar. Revisa cada buró por separado."
          : "Update dates can vary. Check each bureau separately."}
      </p>
    </div>
  );
}

export default function CreditReview({
  item, items, checks, locale, otherBureaus, children,
}: {
  item: ReportItem; items: ReportItem[]; checks: DataCheck[]; locale: Locale;
  otherBureaus: string | null; children: ReactNode;
}) {
  const es = locale === "es";
  const facts = reviewFacts(item, locale);
  const comparison = compareBureaus(item, items, checks, locale);
  return (
    <div className="mt-3 space-y-2">
      {!!facts.primary.length && (
        <dl className="grid grid-cols-2 gap-x-3 gap-y-2 rounded-2xl bg-slate-50 px-3 py-2.5">
          {facts.primary.map((f) => (
            <div key={f.label} className="min-w-0">
              <dt className="text-xs font-medium text-slate-600">{f.label}</dt>
              <dd className="break-words text-[15px] font-semibold leading-snug tabular-nums text-slate-900">{f.value}</dd>
            </div>
          ))}
        </dl>
      )}
      <p className="text-[14px] leading-snug text-slate-700">{evidenceHint(item, checks, locale)}</p>
      <div className="divide-y divide-slate-100">
        {(otherBureaus || checks.length > 0) && (
          <details>
            <summary className="cursor-pointer py-3 text-[14px] font-semibold text-blue-700">
              {comparison ? (es ? "Comparar diferencias entre burós" : "Compare bureau differences")
                : checks.length ? (es ? "Datos para verificar" : "Details to check")
                : (es ? "En otros burós" : "On other bureaus")}
              {checks.length > 0 && <span className="ml-1.5 rounded-full bg-blue-50 px-2 py-0.5 text-xs">{checks.length}</span>}
            </summary>
            {comparison && <BureauComparison data={comparison} locale={locale} current={item.bureau} />}
            {otherBureaus && <InfoNote testId="cross-bureau-note" className="my-2">{otherBureaus}</InfoNote>}
            <DataChecks checks={checks} category={item.category} locale={locale} className="my-2" />
          </details>
        )}
        <details>
          <summary className="cursor-pointer py-3 text-[14px] font-semibold text-blue-700">
            {es ? "Ver todos los datos y cómo revisarlos" : "See all details and how to check"}
          </summary>
          <ItemFacts facts={facts.extra} variant="list" className="mb-2" />
          {children}
        </details>
      </div>
    </div>
  );
}
