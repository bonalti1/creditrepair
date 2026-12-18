"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { demoImportedAt } from "@/lib/demo";
import { useAgreement } from "@/lib/ux/agreementStore";
import { useServiceOption } from "@/lib/service/useServiceOption";
import { ClientLoading, ReviewUnavailable } from "@/components/ReviewStatus";
import { useFlags } from "@/lib/ux/flagsStore";
import { nextAction, sessionJourneyState } from "@/lib/ux/journey";
import { useClientReport, withReport } from "@/lib/ux/reportStore";
import ReportPending from "@/components/ReportPending";
import { useLocale } from "@/lib/i18n";
import Icon, { type IconName } from "@/components/Icon";
import { CaseCard, CaseStatus } from "@/components/case/CaseViews";
import { useCase } from "@/lib/case/useCase";
import Pulse from "@/components/Pulse";
import ShareRequestCard from "@/components/partners/ShareRequestCard";
import ClientScoreHistory from "@/components/scores/ClientScoreHistory";

// Home. "¿Qué está pasando?" comes first: one plain sentence of where the case
// stands (src/lib/case/timeline.ts), so the client never has to ask for an
// update. Then the journey's next step, with its one button; the "Mi caso"
// card (what comes next, the latest events); shortcuts and the client's own
// scores follow.
//
// Scores are shown as plain facts from the report: each bureau's current
// number, in neutral colours, with its source and date. No dial or gauge, no
// average in large type, no green or red and no arrows: the brand kit forbids
// credit-score visuals that read as a progress claim (docs/BRAND.md). Below
// them, "Your score history" (ClientScoreHistory), which the owner asked for
// on 2026-12-11: a neutral chart and table with the source note and the
// disclaimer, shown while «Show score history to clients» is on. Off, Home
// keeps only the plain current numbers. A test keeps the rest out.

const BUREAUS = [
  ["equifax", "Equifax"],
  ["experian", "Experian"],
  ["transunion", "TransUnion"],
] as const;

export default function Home() {
  const { flags, roundApproved, roundMailedAt, roundSchedule, hydrated, unavailable } = useFlags();
  // The agreement comes first in the journey, so Home waits for it too.
  const { agreement, hydrated: agreementReady, unavailable: agreementUnavailable } = useAgreement();
  const { option, hydrated: optionReady } = useServiceOption();
  const { locale, d } = useLocale();
  const es = locale === "es";
  // The sample report in the demo; the client's own with a database (lib/ux/reportStore.ts).
  const view = useClientReport();
  const { report, items } = view;
  // The case's status sentence and timeline: the same facts "Mi caso" shows.
  const caseView = useCase(locale);
  const negatives = items.filter((i) => i.negative);

  // The report's date, as the audit shows it: the demo reads as imported today, the client's own
  // report carries its date. Worked out in the browser after mount, so the server's day never
  // disagrees with the visitor's.
  const [importedAt, setImportedAt] = useState<Date | null>(null);
  const pulledAt = view.live ? view.report.pulledAt : null;
  useEffect(() => setImportedAt(pulledAt === null ? demoImportedAt() : pulledAt ? new Date(pulledAt) : null), [pulledAt]);

  if (!hydrated || !optionReady || !agreementReady || !view.ready || !caseView.ready) return <ClientLoading />;
  if (unavailable || agreementUnavailable || view.unavailable) return <ReviewUnavailable />;

  // Built by the shared helper so Home, Review, Audit and Rounds agree on the next step.
  const journey = withReport(sessionJourneyState(items, flags, roundApproved, agreement), view, roundMailedAt, roundSchedule);
  const step = nextAction(journey, locale, { mode: option });
  const destination = step.key === "review" ? "/items" : step.href;
  const fmtDate = importedAt ? importedAt.toLocaleDateString(es ? "es-MX" : "en-US") : "";

  const shortcuts: Array<{ href: string; icon: IconName; label: string }> = [
    { href: "/items", icon: "search", label: es ? "Revisar" : "Review" },
    { href: "/attack", icon: "doc", label: es ? "Cartas" : "Letters" },
    { href: "/rounds", icon: "clock", label: es ? "Rondas" : "Rounds" },
    { href: "/audit", icon: "clipboard", label: es ? "Auditoría" : "Audit" },
  ];

  return (
    <main className="animate-rise space-y-5">
      <CaseStatus view={caseView} />

      <section className="card px-5 py-5" data-testid="next-step">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-blue-700">
          {es ? `Tu siguiente paso · ${step.step} de ${step.totalSteps}` : `Your next step · ${step.step} of ${step.totalSteps}`}
        </p>
        <h1 className="mt-2 font-display text-[26px] font-bold leading-tight text-blue-700">{step.title}</h1>
        <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{step.description}</p>

        <Link
          href={destination}
          className="pressable mt-5 flex h-14 items-center justify-center rounded-full bg-amber-400 text-[17px] font-semibold text-blue-900 hover:bg-amber-500"
        >
          {step.cta}
        </Link>

        {step.key === "review" && (
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 text-sm text-slate-600">
            <span>{d.items.reviewed(journey.reviewedCount, items.length)}</span>
            <Link href="/asistente" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-blue-700">
              <Icon name="chat" size={17} />{es ? "Revisar con Alti · IA" : "Review with Alti · AI"}
            </Link>
          </div>
        )}
      </section>

      {/* A partner who referred the client asked to follow their progress (migration 0033): the client decides. */}
      <ShareRequestCard locale={locale} />

      <Pulse state={caseView.timeline.state} facts={caseView.facts} />

      {!view.waiting && (
        <section aria-label={es ? "Accesos rápidos" : "Quick links"} className="card flex divide-x divide-slate-100 overflow-hidden py-2">
          {shortcuts.filter((s) => s.href !== destination).map((s) => (
            <Link key={s.href} href={s.href} className="pressable flex min-w-0 flex-1 flex-col items-center gap-1 px-1 py-2 hover:bg-blue-50">
              <span className="flex h-7 w-7 items-center justify-center text-blue-700">
                <Icon name={s.icon} size={22} />
              </span>
              <span className="text-[13px] font-medium text-slate-700">{s.label}</span>
            </Link>
          ))}
        </section>
      )}

      <details className="group">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-1 font-semibold text-blue-700">
          {es ? "Actividad reciente de mi caso" : "Recent case activity"}
          <Icon name="chevron" className="group-open:rotate-90" size={18} />
        </summary>
        <CaseCard view={caseView} />
      </details>

      {/* After-care for every client, from day one (src/lib/aftercare/plan.ts). */}
      <Link href="/construir" className="card pressable flex items-center gap-3.5 px-4 py-4" data-testid="home-build">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-400 text-blue-900">
          <Icon name="sparkle" size={22} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-semibold text-slate-900">{es ? "Construye tu crédito" : "Build your credit"}</span>
          <span className="block text-[14px] leading-snug text-slate-600">
            {es ? "Tu lista de hábitos, según tu reporte y tu meta. Sin costo." : "Your checklist of habits, for your report and your goal. At no cost."}
          </span>
        </span>
        <Icon name="chevron" size={18} className="shrink-0 text-slate-400" />
      </Link>

      {view.waiting && <ReportPending compact showLink={false} />}

      {!view.waiting && (
        <section data-testid="scores">
          <h2 className="px-1 pb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">{d.scores.title}</h2>
          <div className="card overflow-hidden">
            {BUREAUS.map(([key, label], index) => {
              const bureauScore = report.scores[key];
              const neg = negatives.filter((i) => i.bureau === key).length;
              return (
                <Link
                  key={key}
                  href="/audit"
                  className={`pressable flex items-center gap-3 px-5 py-4 hover:bg-slate-50 ${
                    index > 0 ? "border-t hairline" : ""
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[17px] font-medium text-slate-900">{label}</span>
                    <span className="block text-[13px] text-slate-500">{d.dashboard.negatives(neg)}</span>
                  </span>
                  <span className="text-[20px] font-semibold tabular-nums text-slate-900">{bureauScore ?? "—"}</span>
                  <Icon name="chevron" size={18} className="text-slate-300" />
                </Link>
              );
            })}
          </div>
          <p className="px-1 pt-2 text-xs leading-relaxed text-slate-500">
            {d.audit.scoreNote}
            {/* Holds its place until the date is known, so nothing jumps. */}
            <span className={`block ${fmtDate ? "" : "invisible"}`}>{d.dashboard.imported(fmtDate || "…")}</span>
          </p>
        </section>
      )}

      <ClientScoreHistory view={view} />
    </main>
  );
}
