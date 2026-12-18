"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { ReportItem } from "@/lib/domain/types";
import { useClientReport, withReport } from "@/lib/ux/reportStore";
import ReportPending from "@/components/ReportPending";
import { getCategoryExplainers, getTermGlossary } from "@/lib/ux/explainers";
import { crossBureauNote } from "@/lib/ux/crossBureau";
import { canConfirmDispute, includedCheckIds, reasonLabel } from "@/lib/ux/disputeReason";
import { checksForItem, dataChecks, type DataCheck } from "@/lib/domain/checks";
import type { DisputeReasonCode } from "@/lib/letters/reasons";
import { useFlags } from "@/lib/ux/flagsStore";
import { useAgreement } from "@/lib/ux/agreementStore";
import { itemCheckHints, itemFacts, itemKindLine, itemTitle } from "@/lib/ux/itemDisplay";
import { nextAction, sessionJourneyState } from "@/lib/ux/journey";
import { useLocale } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n/dictionaries";
import DisputeFields, { EMPTY_DRAFT } from "@/components/DisputeFields";
import SpeakButton from "@/components/SpeakButton";
import Icon from "@/components/Icon";
import ItemFacts from "@/components/ItemFacts";
import { InfoNote } from "@/components/RoundNotes";
import { REAPPEARED_BADGE, reappearedExplanation } from "@/lib/ux/reappeared";
import CreditReview from "@/components/CreditReview";
import { ClientLoading, ReviewStatus, ReviewUnavailable } from "@/components/ReviewStatus";
import { humanHelpHref } from "@/lib/ux/humanHelp";
import { reviewQueue } from "@/lib/ux/creditReview";
import { useServiceOption } from "@/lib/service/useServiceOption";

// Guided review wizard — the anti-Dispute-Beast item experience. Instead of a
// wall of rows, ONE item at a time: what it is in plain language, what to
// check, honest choices. "Looks correct" is a first-class answer — we never
// nudge toward dispute-everything (Armor #2/#3). A list view shows the full
// picture and lets the user revisit any decision: "review again" reopens that
// item in the guide. Its old decision holds until the new one saves.
// Once everything is reviewed, the closing card is the journey's one next step,
// the same one Home shows.

const BUREAU_LABEL: Record<string, string> = {
  equifax: "Equifax",
  experian: "Experian",
  transunion: "TransUnion",
};

const CATEGORY_LABEL: Record<Locale, Record<string, string>> = {
  es: {
    tradeline: "Cuenta",
    inquiry: "Consulta",
    public_record: "Registro público",
    personal_info: "Dato personal",
  },
  en: {
    tradeline: "Account",
    inquiry: "Inquiry",
    public_record: "Public record",
    personal_info: "Personal info",
  },
};

function glossaryFor(data: Record<string, unknown>, locale: Locale): string[] {
  const glossary = getTermGlossary(locale);
  const haystack = JSON.stringify(data).toLowerCase();
  return Object.entries(glossary)
    .filter(([term]) => haystack.includes(term))
    .map(([, plain]) => plain);
}

export default function Items() {
  // The sample report in the demo; the client's own with a database (lib/ux/reportStore.ts).
  const view = useClientReport();
  const items = view.items;
  const { flags, review, saving, saveFailed, unavailable, roundApproved, roundMailedAt, roundSchedule, hydrated } = useFlags();
  // The agreement is part of the next step, so every screen reads the same one Home does.
  const { agreement, hydrated: agreementReady, unavailable: agreementUnavailable } = useAgreement();
  const { option, hydrated: optionReady } = useServiceOption();
  const { locale, d } = useLocale();
  const [mode, setMode] = useState<"wizard" | "list">("wizard");
  useEffect(() => {
    if (window.location.hash === "#answers") setMode("list");
  }, []);
  /** The item the customer asked to review again; the guide opens on it. */
  const [focus, setFocus] = useState<string | null>(null);

  const [deferred, setDeferred] = useState<string[]>([]);
  const pending = useMemo(() => reviewQueue(items, flags, deferred), [items, flags, deferred]);
  // What the report's own data shows (domain/checks.ts), measured against the report's date.
  const checks = useMemo(() => dataChecks(items, view.report.pulledAt), [items, view.report.pulledAt]);
  const current = items.find((i) => i.fingerprint === focus) ?? pending[0];
  const revisiting = !!current && !!flags[current.fingerprint];
  const done = pending.length === 0 && !revisiting;
  const progressPct = items.length ? Math.round(((items.length - pending.length) / items.length) * 100) : 0;

  if (!hydrated || !view.ready || (done && (!agreementReady || !optionReady))) return <ClientLoading />;
  if (unavailable || agreementUnavailable || view.unavailable) return <ReviewUnavailable />;
  if (view.waiting) {
    return (
      <main className="animate-rise space-y-5">
        <h1 className="px-1 text-[28px] font-semibold leading-tight tracking-tight text-slate-900">{d.items.title}</h1>
        <ReportPending />
      </main>
    );
  }

  const step = nextAction(withReport(sessionJourneyState(items, flags, roundApproved, agreement), view, roundMailedAt, roundSchedule), locale, { mode: option });

  const reviewAgain = (fingerprint: string) => {
    setFocus(fingerprint);
    setMode("wizard");
    window.scrollTo({ top: 0 });
  };

  return (
    <main className="animate-rise space-y-3">
      <div id="answers" className="scroll-mt-20 px-1">
        <div className="flex items-center justify-between gap-2">
          <h1 className="text-[21px] font-semibold leading-tight tracking-tight text-slate-900 sm:text-2xl">{d.items.title}</h1>
          <button
            disabled={saving}
            onClick={() => { setFocus(null); setMode(mode === "wizard" ? "list" : "wizard"); }}
            className="pressable inline-flex min-h-11 items-center text-right text-sm font-medium text-blue-700"
          >
            {mode === "wizard" ? d.items.viewList : d.items.viewWizard}
          </button>
        </div>
        <div className="mt-1" aria-live="polite">
          <div className="flex items-center justify-between text-[13px] tabular-nums text-slate-500">
            <span>{d.items.reviewed(items.length - pending.length, items.length)}</span>
            <span>{progressPct}%</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-slate-200">
            <div
              className="h-1.5 rounded-full bg-blue-700 transition-all"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
      </div>

      {mode === "wizard" && !done && current && (
        <WizardCard
          key={current.fingerprint}
          item={current}
          items={items}
          saving={saving}
          saveFailed={saveFailed}
          revisiting={revisiting}
          onLater={revisiting ? () => { setFocus(null); setMode("list"); } :
            pending.length > 1 ? () => {
              setDeferred((order) => [...order.filter((fp) => fp !== current.fingerprint), current.fingerprint]);
              setFocus(null);
            } : undefined}
          otherBureaus={crossBureauNote(current, items, flags, locale)?.text ?? null}
          checks={checksForItem(checks, current.fingerprint)}
          reappearedOn={view.reappeared.find((r) => r.fingerprint === current.fingerprint)?.goneOn ?? null}
          lettersOut={roundApproved}
          onCorrect={async () => {
            if (await review(current.fingerprint, "correct")) setFocus(null);
          }}
          onAttest={async (reasonCode, reason, checkIds) => {
            const saved = await review(current.fingerprint, "attested", {
              reason,
              reasonCode,
              attestedAt: new Date().toISOString(),
              // Only the facts the customer ticked "include" for, for the reason they picked.
              ...(checkIds.length > 0 ? { checkIds } : {}),
            });
            if (saved) setFocus(null);
          }}
        />
      )}

      {mode === "list" && (
        <div className="card overflow-hidden">
          {/* Reviewing again stays open after the letters went out; this says what a change then means. */}
          {roundApproved && (
            <div className="border-b hairline px-5 py-4">
              <InfoNote testId="after-mailed-note">{d.items.afterMailedList}</InfoNote>
            </div>
          )}
          {items.map((item, index) => {
            const f = flags[item.fingerprint];
            const heading = itemTitle(item, locale);
            // Shown in the list only when the same account has two different answers.
            const otherBureaus = crossBureauNote(item, items, flags, locale);
            const back = view.reappeared.find((r) => r.fingerprint === item.fingerprint);
            return (
              <div key={item.fingerprint} className={`px-5 py-4 ${index > 0 ? "border-t hairline" : ""}`}>
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    {heading.kicker && <p className="text-[13px] font-semibold text-slate-500">{heading.kicker}</p>}
                    <p className="break-words text-[17px] font-medium leading-snug text-slate-900">{heading.title}</p>
                    <p className="mt-0.5 text-[13px] text-slate-500">
                      {BUREAU_LABEL[item.bureau]} · {CATEGORY_LABEL[locale][item.category]}
                      {back && (
                        <span className="ml-2 whitespace-nowrap rounded-full bg-amber-100 px-2.5 py-0.5 text-[12px] font-semibold text-blue-900" data-testid="reappeared-badge">
                          {REAPPEARED_BADGE[locale]}
                        </span>
                      )}
                    </p>
                  </div>
                  <button
                    onClick={() => reviewAgain(item.fingerprint)}
                    className="pressable h-11 shrink-0 text-[15px] font-medium text-blue-700"
                  >
                    {f ? d.items.reviewAgain : d.nav.review}
                  </button>
                </div>
                {/* Full width, under the title and its button, so the facts are not squeezed into a column. */}
                <ItemFacts facts={itemFacts(item, locale)} variant="list" className="mt-2" />
                {f?.state === "attested" && f.attestedAt && (
                  <p className="mt-2 text-[13px] font-medium tabular-nums text-blue-700">
                    {d.items.attestedOn(new Date(f.attestedAt).toLocaleString(locale === "es" ? "es-MX" : "en-US"))}
                  </p>
                )}
                {/* The reason the customer gave. An answer confirmed before reasons existed shows none. */}
                {f?.state === "attested" && reasonLabel(f.reasonCode, locale) && (
                  <p data-testid="item-reason" className="mt-0.5 break-words text-[13px] text-slate-600">
                    {d.items.reasonOf(reasonLabel(f.reasonCode, locale)!)}
                  </p>
                )}
                {f?.state === "correct" && (
                  <p className="mt-2 text-[13px] font-medium text-green-700">{d.items.markedCorrect}</p>
                )}
                {f?.state === "flagged" && (
                  <p className="mt-1 text-[13px] font-medium text-amber-700">{d.items.flaggedPending}</p>
                )}
                {back && (
                  <InfoNote testId="reappeared-note" className="mt-2.5">
                    {reappearedExplanation(locale, back.goneOn)}
                  </InfoNote>
                )}
                {otherBureaus?.differs && (
                  <InfoNote testId="cross-bureau-note" className="mt-2.5">
                    {otherBureaus.text}
                  </InfoNote>
                )}
              </div>
            );
          })}
        </div>
      )}

      {done && (
        <section className="card px-6 pb-6 pt-8 text-center">
          <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-green-50 text-green-700">
            <Icon name={step.key === "waiting" ? "mail" : "check"} size={28} strokeWidth={step.key === "waiting" ? 1.75 : 2.25} />
          </span>
          <h2 className="mt-4 text-[22px] font-semibold leading-snug text-slate-900">{step.title}</h2>
          <p className="mx-auto mt-2 max-w-sm text-[15px] leading-relaxed text-slate-500">{step.description}</p>
          {step.href === "/items" ? (
            // The next step is on this page: the list is where a decision is changed.
            mode === "wizard" && (
              <button
                onClick={() => setMode("list")}
                className="pressable mt-5 flex h-14 w-full items-center justify-center rounded-full bg-amber-400 text-[17px] font-semibold text-blue-900 hover:bg-amber-500"
              >
                {step.cta}
              </button>
            )
          ) : (
            <Link
              href={step.href}
              className="pressable mt-5 flex h-14 items-center justify-center rounded-full bg-amber-400 text-[17px] font-semibold text-blue-900 hover:bg-amber-500"
            >
              {step.cta}
            </Link>
          )}
        </section>
      )}
    </main>
  );
}

function WizardCard({
  item,
  items, saving, saveFailed, revisiting, onLater,
  otherBureaus,
  checks,
  reappearedOn,
  lettersOut,
  onCorrect,
  onAttest,
}: {
  item: ReportItem;
  /** The date of the report that no longer listed it, when a round saw it gone and it is back. */
  reappearedOn: string | null;
  items: ReportItem[];
  saving: boolean;
  saveFailed: boolean;
  revisiting: boolean;
  onLater?: () => void;
  /** A neutral note when the same account is also on another bureau. */
  otherBureaus: string | null;
  /** What the data shows about this item (domain/checks.ts). Shown; never applied. */
  checks: DataCheck[];
  /** True when this round's letters were already approved: a changed answer counts from the next round. */
  lettersOut: boolean;
  onCorrect: () => void;
  /** The customer confirmed: the standard reason they picked, their own words (may be empty) and the facts they chose to include. */
  onAttest: (reasonCode: DisputeReasonCode, note: string, checkIds: string[]) => void;
}) {
  const { locale, d } = useLocale();
  const [flagging, setFlagging] = useState(false);
  /** The reason, the customer's own words and the attestation checkbox. */
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  // A reason, the customer's words when the reason is "other", and the attestation checkbox.
  const canConfirm = canConfirmDispute(item.category, draft);
  const explainer = getCategoryExplainers(locale)[item.category];
  const glossary = glossaryFor(item.data as Record<string, unknown>, locale);
  const heading = itemTitle(item, locale);
  const formRef = useRef<HTMLDivElement>(null);
  const es = locale === "es";
  const human = humanHelpHref(locale);
  useEffect(() => {
    if (flagging) formRef.current?.scrollIntoView({ block: "start" });
  }, [flagging]);

  // Each item gets its own card (keyed by fingerprint). Start it at its title
  // and facts; otherwise the page stays scrolled down at the last card's buttons.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);

  return (
    <section className="card animate-rise overflow-hidden">
      <div className="px-4 pb-2 pt-4 sm:px-5">
        {revisiting && (
          <InfoNote className="mb-2">{es ? "Tu respuesta anterior sigue vigente hasta que guardes otra." : "Your previous answer stays in place until you save a new one."}</InfoNote>
        )}
        {heading.kicker && <p className="mt-2 text-[14px] font-semibold text-slate-500">{heading.kicker}</p>}
        <h2 aria-live="polite" className={`break-words text-[22px] font-semibold leading-tight text-slate-900 ${heading.kicker ? "mt-0.5" : ""}`}>
          {heading.title}
        </h2>
        <p className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[15px] text-slate-500">
          <span>
            {BUREAU_LABEL[item.bureau]} · {CATEGORY_LABEL[locale][item.category]}
          </span>
          {item.negative && (
            <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-[13px] font-semibold text-red-700">
              {d.items.negativeBadge}
            </span>
          )}
        </p>
        {reappearedOn && (
          <InfoNote testId="reappeared-note" className="mt-3">
            <span className="font-semibold">{REAPPEARED_BADGE[locale]}.</span> {reappearedExplanation(locale, reappearedOn)}
          </InfoNote>
        )}
        {lettersOut && (
          <InfoNote testId="after-mailed-note" className="mt-3">
            {d.items.afterMailedCard}
          </InfoNote>
        )}
        <CreditReview item={item} items={items} checks={checks} locale={locale} otherBureaus={otherBureaus}>
          <div className="py-2">
            <div className="flex items-center justify-between gap-3">
              <p className="text-[15px] font-semibold text-slate-900">{d.items.whatIsThis}</p>
              {/* "Escuchar": the item's explanation, read aloud. */}
              <SpeakButton
                compact
                text={[heading.title, itemKindLine(item, locale), explainer.whyItMatters, ...glossary].join(". ")}
                label={d.items.whatIsThis}
              />
            </div>
            <p className="mt-1.5 text-[15px] leading-relaxed text-slate-600">{itemKindLine(item, locale)}</p>
            <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{explainer.whyItMatters}</p>
            {glossary.map((g, i) => (
              <p key={i} className="mt-3 flex gap-2.5 rounded-2xl bg-slate-50 px-4 py-3 text-[14px] leading-snug text-slate-600">
                <Icon name="sparkle" size={18} className="mt-px shrink-0 text-amber-700" />
                <span>{g}</span>
              </p>
            ))}
          </div>

          <div className="py-2">
            <p className="text-[15px] font-semibold text-slate-900">{d.items.checkFirst}</p>
            <ul className="mt-2.5 space-y-2">
              {itemCheckHints(item, locale).map((h, i) => (
                <li key={i} className="flex gap-2.5 text-[15px] leading-snug text-slate-600">
                  <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          </div>
        </CreditReview>
      </div>
      <fieldset disabled={saving} className="min-w-0">
        <legend className="sr-only">{es ? "Tu respuesta" : "Your answer"}</legend>
        {!flagging ? (
          <div className="grid gap-2 border-t hairline px-4 pt-3 sm:grid-cols-2">
            <button
              onClick={onCorrect}
              className="pressable rounded-2xl border border-slate-200 px-4 py-2.5 text-left hover:bg-blue-50"
            >
              <p className="text-[16px] font-semibold text-blue-900">{d.items.looksCorrect.replace(/^[^\p{L}]+/u, "")}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-slate-600">{d.items.looksCorrectSub}</p>
            </button>
            <button
              onClick={() => setFlagging(true)}
              className="pressable rounded-2xl border border-slate-200 px-4 py-2.5 text-left hover:bg-blue-50"
            >
              <p className="text-[16px] font-semibold text-blue-900">{d.items.looksWrong.replace(/^[^\p{L}]+/u, "")}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-slate-600">{d.items.looksWrongSub}</p>
            </button>
          </div>
        ) : (
          <div ref={formRef} className="scroll-mt-16 border-t hairline px-5 py-5">
            <DisputeFields category={item.category} draft={draft} onChange={setDraft} checks={checks} fingerprint={item.fingerprint} />
            <div className="mt-4 grid gap-2.5">
              <button
                onClick={() => {
                  if (canConfirm) onAttest(draft.reasonCode as DisputeReasonCode, draft.note.trim(), includedCheckIds(checks, item.fingerprint, draft));
                }}
                disabled={!canConfirm}
                className="pressable h-14 rounded-full bg-amber-400 px-5 text-[17px] font-semibold text-blue-900 enabled:hover:bg-amber-500 disabled:bg-slate-200 disabled:text-slate-500"
              >
                {d.items.confirm}
              </button>
              <button
                onClick={() => {
                  setFlagging(false);
                  setDraft({ ...draft, attested: false });
                }}
                className="pressable h-12 rounded-full bg-slate-100 px-5 text-[16px] font-medium text-slate-900 hover:bg-slate-200"
              >
                {d.items.back}
              </button>
            </div>
            {!draft.attested && (
              <p className="mt-3 text-[13px] leading-relaxed text-slate-500">{d.items.attestationRequired}</p>
            )}
          </div>
        )}
        <div className="px-4 py-1">
          <ReviewStatus saving={saving} failed={saveFailed} />
        </div>
        {!flagging && (
          <div className="flex flex-wrap items-center justify-between gap-x-3 px-4 pb-2 text-sm font-semibold text-blue-700">
            {onLater ? (
              <button onClick={onLater} className="min-h-11">
                {revisiting ? d.items.back : es ? "Revisar después" : "Review later"}
              </button>
            ) : (
              <Link href="/audit" className="inline-flex min-h-11 items-center">{es ? "Pausar revisión" : "Pause review"}</Link>
            )}
            {human ? (
              <a href={human} rel="noopener noreferrer" target="_blank" className="inline-flex min-h-11 items-center gap-1.5">
                <Icon name="person" size={16} />{es ? "Equipo por WhatsApp" : "Team on WhatsApp"}
              </a>
            ) : (
              <Link href="/asistente" className="inline-flex min-h-11 items-center gap-1.5">
                <Icon name="chat" size={16} />{es ? "Preguntar a Alti · IA" : "Ask Alti · AI"}
              </Link>
            )}
          </div>
        )}
      </fieldset>
    </section>
  );
}
