"use client";

import { useEffect } from "react";
import { AUDIT_BUREAU_NAME, auditDay, auditPackages, factorLines, LEAD_AUDIT_TEXT, type LeadAuditView } from "@/lib/audits/leadAudit";
import Logo from "@/components/Logo";

// The Lead Audit as the person reads it, and as it prints ("Save as PDF"):
// docs/LIVE-FUNNEL.md "The Lead Audit". One column on a phone; three bureau cards
// side by side from a tablet up. Scores are plain current numbers in neutral
// colours: no change, no trend, no gauge, no arrow, no green or red. The
// negative items are "items you may want to review", never "wrong". The
// words are fixed in the audit's own language (the teammate chose it).

function track(token: string): void {
  const body = JSON.stringify({ token, event: "opened" });
  try {
    if (navigator.sendBeacon?.("/api/audit", new Blob([body], { type: "application/json" }))) return;
  } catch {
    // fall through
  }
  void fetch("/api/audit", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
}

export default function LeadAuditDocument({
  view,
  diyOffered,
  startHref,
  token,
  team,
  onOpened,
}: {
  view: LeadAuditView;
  diyOffered: boolean;
  /** «Get started» for a lead (their invitation); null for a client or the team's view. */
  startHref: string | null;
  /** The private link's token: the page counts as opened from this browser. Null for the team's view. */
  token: string | null;
  /** The team's own view: a bar that says so, and nothing counted. */
  team: boolean;
  /** Demo: the page records "opened" in this browser instead. */
  onOpened?: () => void;
}) {
  const L = LEAD_AUDIT_TEXT[view.locale];
  const factors = factorLines(view);
  const packages = auditPackages(view.locale, diyOffered);

  useEffect(() => {
    if (team) return;
    if (token) track(token);
    else onOpened?.();
    // Once per page view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <main className="min-h-screen bg-slate-50 print:bg-white" lang={view.locale} data-testid="lead-audit">
      <header className="bg-blue-900 px-4 py-3 text-white print:bg-white print:px-0 print:text-blue-900">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3">
          <span className="print:hidden">
            <Logo size={26} tone="dark" priority />
          </span>
          <span className="hidden print:inline">
            <Logo size={26} priority />
          </span>
          <button
            type="button"
            onClick={() => window.print()}
            className="pressable flex h-11 items-center rounded-full bg-white/10 px-4 text-[13px] font-semibold hover:bg-white/15 print:hidden"
            data-testid="audit-print"
          >
            {L.print}
          </button>
        </div>
      </header>

      {team && (
        <p className="bg-amber-50 px-4 py-2 text-center text-[13px] font-medium text-blue-900 print:hidden" data-testid="audit-team-view">
          {view.locale === "es" ? "Vista del equipo: abrirla aquí no cuenta como abierta por la persona." : "Team view: opening it here doesn't count as opened by the person."}
        </p>
      )}

      <div className="mx-auto max-w-3xl px-4 py-6 sm:px-6 print:max-w-none print:px-0 print:py-2">
        <p className="text-[13px] font-semibold uppercase tracking-wide text-slate-500">{L.kicker}</p>
        <h1 className="mt-1 font-display text-[26px] font-bold leading-tight text-blue-800 sm:text-[32px]">{L.title(view.firstName)}</h1>
        <p className="mt-1 text-[14px] text-slate-500">{L.prepared(view.preparedBy, auditDay(view.generatedAt, view.locale))}</p>
        <p className="mt-3 text-[16px] leading-relaxed text-slate-700">{L.intro}</p>
        {view.sample && (
          <p className="mt-3 rounded-2xl bg-amber-50 px-4 py-2 text-[14px] font-medium text-blue-900 ring-1 ring-inset ring-amber-200" data-testid="audit-sample">
            {L.sample}
          </p>
        )}

        <section className="mt-6 print:break-inside-avoid" aria-labelledby="audit-snapshot">
          <h2 id="audit-snapshot" className="font-display text-[20px] font-semibold text-blue-800">
            {L.snapshot}
          </h2>
          <p className="mt-1 text-[14px] text-slate-600">{view.reportDate ? L.reportDate(auditDay(view.reportDate, view.locale)) : L.noReportDate}</p>
          <ul className="mt-3 grid gap-3 sm:grid-cols-3" data-testid="audit-bureaus">
            {view.bureaus.map((b) => (
              <li key={b.bureau} className="card px-4 py-4 print:rounded-none print:shadow-none print:ring-1 print:ring-slate-300" data-bureau={b.bureau}>
                <p className="text-[15px] font-semibold text-slate-900">{AUDIT_BUREAU_NAME[b.bureau]}</p>
                <p className="mt-2 text-[12px] font-semibold uppercase tracking-wide text-slate-500">{L.score}</p>
                {b.score !== null ? (
                  <p className="font-display text-[28px] font-bold tabular-nums leading-tight text-slate-900" data-testid="audit-score">
                    {b.score}
                  </p>
                ) : (
                  <p className="mt-1 text-[14px] text-slate-500">{L.noScore}</p>
                )}
                <p className="mt-2 text-[13.5px] leading-snug text-slate-600">
                  {L.accounts(b.accounts)} · {L.negative(b.negative)}
                </p>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-[12.5px] leading-relaxed text-slate-500">{L.scoreNote}</p>
        </section>

        <section className="mt-7" aria-labelledby="audit-review">
          <h2 id="audit-review" className="font-display text-[20px] font-semibold text-blue-800">
            {L.review} <span className="font-sans text-[15px] font-normal tabular-nums text-slate-500">· {view.review.length}</span>
          </h2>
          <p className="mt-1 text-[14.5px] leading-relaxed text-slate-600">{L.reviewIntro}</p>
          {view.review.length === 0 ? (
            <p className="card mt-3 px-4 py-4 text-[14.5px] text-slate-600">{L.reviewNone}</p>
          ) : (
            <ul className="mt-3 space-y-2.5" data-testid="audit-review-items">
              {view.review.map((item) => (
                <li key={item.key} className="card px-4 py-3.5 print:break-inside-avoid print:rounded-none print:shadow-none print:ring-1 print:ring-slate-300">
                  <p className="break-words text-[15.5px] font-semibold leading-snug text-slate-900">{item.name}</p>
                  <p className="mt-0.5 text-[13px] text-slate-500">{L.listedBy(item.bureaus.map((b) => AUDIT_BUREAU_NAME[b]).join(", "))}</p>
                  {item.facts.length > 0 && (
                    <dl className="mt-2 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-3 gap-y-0.5 text-[13.5px] leading-snug">
                      {item.facts.map((f) => (
                        <div key={f.label} className="contents">
                          <dt className="text-slate-500">{f.label}</dt>
                          <dd className="break-words text-slate-800">{f.value}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="mt-7 print:break-inside-avoid" aria-labelledby="audit-factors">
          <h2 id="audit-factors" className="font-display text-[20px] font-semibold text-blue-800">
            {L.factors}
          </h2>
          <p className="mt-1 text-[14.5px] leading-relaxed text-slate-600">{L.factorsIntro}</p>
          <ul className="card mt-3 divide-y divide-slate-100 overflow-hidden print:rounded-none print:shadow-none print:ring-1 print:ring-slate-300" data-testid="audit-factors">
            {factors.map((f) => (
              <li key={f.key} className="px-4 py-3">
                <p className="text-[15px] font-semibold text-slate-900">{f.title}</p>
                <p className="mt-0.5 text-[13.5px] leading-snug text-slate-500">{f.about}</p>
                <p className="mt-1 text-[14.5px] leading-snug text-slate-800">{f.fact}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-7 print:break-inside-avoid" aria-labelledby="audit-next" data-testid="audit-next">
          <h2 id="audit-next" className="font-display text-[20px] font-semibold text-blue-800">
            {view.kind === "client" ? L.nextClient : L.next}
          </h2>
          {view.kind === "client" ? (
            <p className="card mt-3 px-4 py-4 text-[15px] leading-relaxed text-slate-700">{L.nextClientBody}</p>
          ) : (
            <div className={`mt-3 grid gap-3 ${packages.length > 1 ? "sm:grid-cols-2" : ""}`}>
              {packages.map((p) => (
                <div key={p.key} className={`flex flex-col rounded-2xl p-4 ${p.key === "complete" ? "bg-blue-900 text-white print:bg-white print:text-slate-900 print:ring-1 print:ring-slate-300" : "card"}`} data-package={p.key}>
                  <p className="font-display text-[18px] font-semibold">{p.name}</p>
                  <p className={`mt-1 text-[14.5px] leading-snug ${p.key === "complete" ? "text-blue-100 print:text-slate-700" : "text-slate-600"}`}>{p.what}</p>
                  <p className={`mt-1 text-[14.5px] font-semibold leading-snug ${p.key === "complete" ? "text-white print:text-slate-900" : "text-slate-900"}`}>{p.who}</p>
                  <p className={`mt-1 text-[13px] leading-snug ${p.key === "complete" ? "text-blue-100 print:text-slate-600" : "text-slate-500"}`}>{p.charged}</p>
                  {startHref && p.key === "complete" && (
                    <a href={startHref} className="pressable mt-3 inline-flex min-h-12 items-center justify-center rounded-full bg-amber-400 px-5 text-[16px] font-semibold text-blue-900 hover:bg-amber-300 print:hidden" data-testid="audit-start">
                      {L.start} · {p.name.replace(/^Credalti /, "")}
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}
          {view.kind === "lead" && diyOffered && <p className="mt-3 text-[14px] leading-snug text-slate-600">{L.upgrade}</p>}
          <ul className="mt-3 space-y-1.5 text-[14.5px] leading-snug text-slate-700">
            <li>{L.youDecide}</li>
            <li data-testid="audit-on-your-own">{L.onYourOwn}</li>
            {!team && <li className="print:hidden">{L.questions}</li>}
          </ul>
        </section>

        <footer className="mt-8 border-t hairline pt-4">
          <p className="text-[12.5px] leading-relaxed text-slate-500" data-testid="audit-disclaimer">
            {L.disclaimer}
          </p>
        </footer>
      </div>
    </main>
  );
}

/** Expired or replaced link: in the audit's language. */
export function LeadAuditGone({ state, locale }: { state: "expired" | "gone"; locale: "en" | "es" }) {
  const L = LEAD_AUDIT_TEXT[locale];
  return (
    <main className="min-h-screen bg-slate-50" lang={locale}>
      <header className="bg-blue-900 px-4 py-3">
        <div className="mx-auto max-w-3xl">
          <Logo size={26} tone="dark" priority />
        </div>
      </header>
      <section className="card mx-auto mt-8 max-w-md px-5 py-6 text-center" role="status" data-testid={`audit-${state}`}>
        <h1 className="font-display text-[24px] font-bold text-blue-800">{state === "expired" ? L.expired : L.gone}</h1>
        <p className="mt-2 text-[15.5px] leading-relaxed text-slate-600">{state === "expired" ? L.expiredBody : L.goneBody}</p>
      </section>
    </main>
  );
}
