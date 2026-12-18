"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { demoImportedAt } from "@/lib/demo";
import { useLocale } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/dictionaries";
import type { ReportItem } from "@/lib/domain/types";
import { useFlags } from "@/lib/ux/flagsStore";
import { useAgreement } from "@/lib/ux/agreementStore";
import { useServiceOption } from "@/lib/service/useServiceOption";
import { dataChecks } from "@/lib/domain/checks";
import { bureauGroups, compareBureaus, evidenceHint } from "@/lib/ux/creditReview";
import { BureauComparison } from "@/components/CreditReview";
import { ClientLoading, ReviewUnavailable } from "@/components/ReviewStatus";
import { itemTitle } from "@/lib/ux/itemDisplay";
import { nextAction, sessionJourneyState } from "@/lib/ux/journey";
import { useClientReport, withReport } from "@/lib/ux/reportStore";
import ReportPending from "@/components/ReportPending";
import Icon from "@/components/Icon";

// The client compares the reports and decides. Each bureau gets its own answer.
const BUREAUS = ["equifax", "experian", "transunion"] as const;
const BUREAU_LABEL: Record<string, string> = {
  equifax: "Equifax",
  experian: "Experian",
  transunion: "TransUnion",
};

const HIGH = /collection|charge.?off|repossess|foreclos/i;

function severity(item: ReportItem): "high" | "medium" | "info" | null {
  if (item.category === "public_record") return "high";
  if (item.category === "personal_info") return "info";
  const blob = JSON.stringify(item.data);
  if (HIGH.test(blob)) return "high";
  if (item.negative) return "medium";
  return null;
}

export default function Audit() {
  const { locale, d } = useLocale();
  const { flags, roundApproved, roundMailedAt, roundSchedule, hydrated, unavailable } = useFlags();
  // The agreement is part of the next step, so every screen reads the same one Home does.
  const { agreement, hydrated: agreementReady, unavailable: agreementUnavailable } = useAgreement();
  const { option, hydrated: optionReady } = useServiceOption();
  // The sample report in the demo; the client's own with a database (lib/ux/reportStore.ts).
  const view = useClientReport();
  const { report, items } = view;
  // Known only once the saved decisions are read; the audit itself shows right away.
  const journey = withReport(sessionJourneyState(items, flags, roundApproved, agreement), view, roundMailedAt, roundSchedule);
  const step = hydrated && optionReady && agreementReady && !agreementUnavailable ? nextAction(journey, locale, { mode: option }) : null;
  const es = locale === "es";
  const high = items.filter((i) => severity(i) === "high");
  const medium = items.filter((i) => severity(i) === "medium");
  const info = items.filter((i) => severity(i) === "info");

  const comparisons = useMemo(() => {
    const checks = dataChecks(items, report.pulledAt);
    return bureauGroups(items).map((group) => {
      const related = checks.filter((c) => group.some((g) => c.items.includes(g.fingerprint)));
      const item = group.find((i) => related.some((c) => c.bureaus.length > 1 && c.items.includes(i.fingerprint))) ?? group[0]!;
      const data = compareBureaus(item, group, related, locale, "account");
      return { item, data, checks: related, bureaus: new Set(group.map((i) => i.bureau)), negative: group.some((i) => i.negative) };
    }).filter((g) => g.negative || g.data).sort((a, b) => Number(!!b.data) - Number(!!a.data));
  }, [items, report.pulledAt, locale]);

  // The demo report reads as imported today; the client's own report carries its date. The date is
  // worked out in the browser after mount, so the server's day never disagrees with the visitor's.
  const [importedAt, setImportedAt] = useState<Date | null>(null);
  const pulledAt = view.live ? view.report.pulledAt : null;
  useEffect(() => setImportedAt(pulledAt === null ? demoImportedAt() : pulledAt ? new Date(pulledAt) : null), [pulledAt]);
  const fmtDate = importedAt ? importedAt.toLocaleDateString(locale === "es" ? "es-MX" : "en-US") : "";

  if (!view.ready) return <ClientLoading />;
  if (unavailable || view.unavailable) return <ReviewUnavailable />;
  if (view.waiting) {
    return (
      <main className="animate-rise space-y-5">
        <h1 className="px-1 text-[28px] font-semibold leading-tight tracking-tight text-slate-900">{d.audit.title}</h1>
        <ReportPending />
      </main>
    );
  }

  return (
    <main className="animate-rise space-y-5">
      <header className="px-1">
        <div className="flex flex-wrap items-center justify-between gap-x-2">
          <h1 className="text-[28px] font-semibold leading-tight tracking-tight text-slate-900">{d.audit.title}</h1>
          <button
            onClick={() => window.print()}
            className="pressable -ml-1 mt-1 inline-flex h-11 items-center gap-2 rounded-full px-1 text-[15px] font-medium text-blue-700 print:hidden"
          >
            <Icon name="doc" size={18} />
            {d.audit.print}
          </button>
        </div>
        {/* Holds its space until the date is known, so nothing jumps. */}
        <p className={`mt-2 text-[15px] leading-relaxed text-slate-500 ${importedAt ? "" : "invisible"}`}>
          {d.audit.subtitle(fmtDate || "…")}
        </p>
      </header>

      {hydrated && items.length > 0 && (
        <section className="card p-5 print:hidden" data-testid="audit-review-progress">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold tabular-nums text-slate-900">{d.items.reviewed(journey.reviewedCount, items.length)}</h2>
            <span className="text-sm font-medium text-blue-700">{Math.round(100 * journey.reviewedCount / items.length)}%</span>
          </div>
          <div aria-hidden="true" className="my-3 h-1.5 rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-blue-700" style={{ width: `${100 * journey.reviewedCount / items.length}%` }} />
          </div>
          <p className="text-sm leading-relaxed text-slate-600">{d.audit.ctaNote}</p>
          <Link href={journey.reviewedCount === items.length ? "/items#answers" : "/items"} className="pressable mt-3 flex min-h-12 items-center justify-center gap-2 rounded-full bg-amber-400 px-4 text-base font-semibold text-blue-900 hover:bg-amber-500">
            {journey.reviewedCount === items.length ? (es ? "Ver mis respuestas" : "See my answers")
              : journey.reviewedCount ? (es ? "Continuar revisión" : "Continue review") : (es ? "Empezar revisión" : "Start review")}
            <Icon name="chevron" size={16} />
          </Link>
        </section>
      )}

      <section>
        <h2 className="px-1 pb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">{d.audit.scores}</h2>
        <div className="card overflow-hidden">
          {/* Today's numbers from the report, as plain facts: no change since an earlier report, no
              green or red (docs/BRAND.md, "Scores in the client app"). */}
          {BUREAUS.map((b, index) => {
            const score = report.scores[b];
            return (
              <div key={b} className={`flex items-center gap-3 px-5 py-4 ${index > 0 ? "border-t hairline" : ""}`}>
                <p className="min-w-0 flex-1 text-[17px] font-medium text-slate-900">{BUREAU_LABEL[b]}</p>
                <p className="text-[22px] font-semibold tabular-nums text-slate-900">{score ?? "—"}</p>
              </div>
            );
          })}
        </div>
        <p className="px-1 pt-2 text-xs leading-relaxed text-slate-500">{d.audit.scoreNote}</p>
      </section>

      {comparisons.length > 0 && (
        <section className="card overflow-hidden px-4 py-5">
          <h2 className="text-[17px] font-semibold text-slate-900">{d.audit.matrix}</h2>
          <p className="mt-1 text-sm leading-relaxed text-slate-600">{d.audit.matrixNote}</p>
          <ul className="mt-3 divide-y divide-slate-100">
            {comparisons.map(({ item, data, checks, bureaus }, index) => (
              <li key={item.fingerprint} className="py-2">
                <details open={index === 0 && !!data}>
                  <summary className="cursor-pointer py-2 text-[15px] font-semibold text-blue-900">
                    <span className="break-words">{item.name} {String(item.data.accountNumberMasked ?? "")}</span>
                    <span className="mt-1 block text-[13px] font-medium text-slate-600">
                      {BUREAUS.filter((b) => bureaus.has(b)).map((b) => BUREAU_LABEL[b]).join(" · ")}
                    </span>
                    {data && <span className="mt-1 block text-sm text-blue-700">{es ? "Comparar diferencias" : "Compare differences"}</span>}
                  </summary>
                  {data && <BureauComparison data={data} locale={locale} />}
                  <p className="py-2 text-sm leading-relaxed text-slate-700">{evidenceHint(item, checks, locale)}</p>
                </details>
              </li>
            ))}
          </ul>
        </section>
      )}

      <AuditSection
        title={d.audit.severityHigh}
        note={d.audit.severityHighNote}
        items={high}
        emptyText={d.audit.clean}
        locale={locale}
      />
      <AuditSection title={d.audit.severityMed} note={d.audit.severityMedNote} items={medium} locale={locale} />
      <AuditSection title={d.audit.severityInfo} note={d.audit.severityInfoNote} items={info} locale={locale} />

      {step && step.key !== "review" && step.href !== "/items" && (
        <div className="pt-1 print:hidden">
          <p className="px-4 pb-3 text-center text-[17px] font-semibold leading-snug text-slate-900">{step.title}</p>
          <Link
            href={step.href}
            className="pressable flex h-14 items-center justify-center rounded-full bg-amber-400 text-[17px] font-semibold text-blue-900 hover:bg-amber-500"
          >
            {step.cta}
          </Link>
          <p className="px-4 pt-3 text-center text-xs leading-relaxed text-slate-500">{d.audit.ctaNote}</p>
        </div>
      )}
    </main>
  );
}

function AuditSection({
  title,
  note,
  items,
  emptyText,
  locale,
}: {
  title: string;
  note: string;
  items: ReportItem[];
  emptyText?: string;
  locale: Locale;
}) {
  if (items.length === 0 && !emptyText) return null;

  return (
    <section className="card overflow-hidden">
      <div className="px-5 pb-4 pt-5">
        <h2 className="text-[17px] font-semibold leading-snug text-slate-900">
          {title} {items.length > 0 && <span className="font-normal tabular-nums text-slate-400">({items.length})</span>}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-slate-500">{note}</p>
      </div>
      {items.length === 0 && emptyText ? (
        <p className="border-t hairline px-5 py-4 text-[15px] font-medium leading-snug text-green-700">{emptyText}</p>
      ) : (
        <ul>
          {items.map((i) => {
            const heading = itemTitle(i, locale);
            return (
              <li key={i.fingerprint} className="flex items-baseline justify-between gap-3 border-t hairline px-5 py-3.5">
                <span className="min-w-0 break-words text-[15px] text-slate-900">
                  {heading.kicker && <span className="block text-[13px] font-semibold text-slate-500">{heading.kicker}</span>}
                  {heading.title}
                </span>
                <span className="shrink-0 text-[13px] text-slate-500">{BUREAU_LABEL[i.bureau]}</span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
