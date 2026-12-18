"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { CharacterAvatar, CharacterFigure } from "@/components/Character";
import Icon from "@/components/Icon";
import IdentityDocs from "@/components/IdentityDocs";
import LocaleToggle from "@/components/LocaleToggle";
import Logo from "@/components/Logo";
import MailingAddress from "@/components/MailingAddress";
import { ID_TYPE_QUESTION } from "@/lib/aftercare/itin";
import { ID_TYPE_KEY } from "@/lib/aftercare/useAftercare";
import { isFullName } from "@/lib/agreement/signature";
import { deadlineMoment } from "@/lib/agreement/format";
import { attributionFromSearch, readAttribution, sanitizeAttribution } from "@/lib/ads/capture";
import { aiByline, BRAND } from "@/lib/brand";
import { ALL_STATES, NOT_OPEN_COPY, stateLaw } from "@/lib/compliance/states";
import { submitWaitlist, WAITLIST_COPY, type WaitlistError } from "@/lib/signup/waitlist";
import { useOpenStates } from "@/lib/compliance/useOpenStates";
import { NO_SOFT_PULL, reportStepMode, SOFT_PULL_CONSENT } from "@/lib/credit/softPull";
import { useLocale } from "@/lib/i18n";
import { AFFILIATE_DISCLOSURE, MONITORING_OFFER } from "@/lib/monitoring/offer";
import { GOALS, linkOption, parseInvite } from "@/lib/sales/invite";
import { newCaseRef } from "@/lib/signup/caseRef";
import { signupEntry, type AccountSignup } from "@/lib/signup/continuity";
import { reportLines, SIGNUP_COPY, stateName, transcript, type ChatLine } from "@/lib/signup/copy";
import { LIVE_CHAT_COPY } from "@/lib/signup/liveChat";
import { reportCounts } from "@/lib/signup/reportSummary";
import {
  currentQuestion,
  resumeSignup,
  looksLikeEmail,
  newProgress,
  parseProgress,
  SIGNUP_STORAGE_KEY,
  stageOf,
  STEP_LABELS,
  SIGNUP_STEPS,
  stageRank,
  type GoalKey,
  type SignupProgress,
} from "@/lib/signup/steps";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { markMilestone } from "@/lib/ux/firstWeek";
import { useClientReport } from "@/lib/ux/reportStore";
import type { PublicPlan } from "@/lib/site/plans";
import OptionComparison, { type ComparisonPrice } from "@/components/service/OptionComparison";
import type { ServiceOption } from "@/lib/service/options";
import { useServiceOption } from "@/lib/service/useServiceOption";
import { COMPLETE_RESPONSIBILITIES } from "@/lib/service/clientAvailability";
import { offerableOption } from "@/lib/service/diyLaunch";
import { useDiyOffered } from "@/components/service/DiyOfferProvider";
import AgreementFlow, { type SheetKind } from "./AgreementSheets";
import { AltiRun, Transcript, TypingDots, YouBubble } from "./Bubbles";
import LivePerson, { livePersonOpen } from "./LivePerson";
import PhoneSignIn from "./PhoneSignIn";
import ReferredShareOffer from "@/components/partners/ReferredShareOffer";
import SignupProgressBar from "./SignupProgressBar";
import TalkToPerson, { PersonIcon } from "./TalkToPerson";

// Sign up in one chat with Alti, the AI assistant (/registro,
// docs/SIGNUP-CHAT.md). One more way in, beside /onboarding, /acuerdo and the
// salesperson's invitation; it writes the same records they do:
//
//   Get started      first name, goal, state (the open-states switch of
//                    /equipo/estados: a closed state gets the waitlist,
//                    Georgia never opens)
//   Your info        last name, SSN or ITIN (the kind only), email (optional),
//                    then sign in with the phone (the /login code); the
//                    answers go to the profile through /api/profile/onboarding
//   Verify identity  mailing address and ID + proof of address (the existing
//                    intake: IdentityDocs → /api/intake/document)
//   Your report      the report in counts when one is on file; otherwise the
//                    monitoring subscription (IdentityIQ), turned on after
//                    signing; a soft-pull provider can be plugged in later
//                    (src/lib/credit/softPull.ts, `none` by default)
//   Sign up          the plan (attorney-approved plans only, else the rule),
//                    the disclosures sheet and the contract sheet: the
//                    agreement's own logic (AgreementSheets.tsx)
//
// The case reference is on screen from the first moment. "Rather talk to
// someone?" is at the bottom of every step. Progress is kept on the device
// and on the server, so the person picks up where they stopped. Alti is
// labelled as AI on every run of his messages; no other character appears.

const STATES = ["TX", ...ALL_STATES.filter((s) => s !== "TX")];

const PRIMARY =
  "pressable flex h-12 w-full items-center justify-center rounded-full bg-amber-400 px-6 text-[16px] font-semibold text-blue-900 hover:bg-amber-500 disabled:bg-slate-200 disabled:text-slate-500";
const SECONDARY = "pressable flex h-12 w-full items-center justify-center rounded-full bg-slate-100 px-5 text-[16px] font-semibold text-slate-900 hover:bg-slate-200";
const FIELD = "h-12 w-full rounded-2xl bg-white px-4 text-[16px] text-slate-900 shadow-[0_0_0_1px_rgba(0,0,0,0.12)] outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-blue-300";
const CARD = "rounded-3xl border hairline bg-white p-4 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.25)]";

function save(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export interface SignupChatProps {
  plans: Record<"en" | "es", PublicPlan[]>;
  /** Each option's offered plan price for the comparison (null: "Price set by the team"). */
  optionPrices: Record<"en" | "es", Record<ServiceOption, ComparisonPrice | null>>;
  /** The monitoring note beside the prices. */
  monitoringNote: Record<"en" | "es", string>;
  rules: Record<"en" | "es", Array<{ title: string; body: string }>>;
  callsEnabled: boolean;
  softPullProvider: string;
}

/** One line of text and a send button. */
function TextAnswer({ label, autoComplete, type = "text", onSubmit, send, initial = "", inputMode }: { label: string; autoComplete: string; type?: string; onSubmit: (v: string) => void; send: string; initial?: string; inputMode?: "email" | "text" }) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (value.trim()) onSubmit(value.trim());
      }}
      className="flex gap-2"
    >
      <label className="min-w-0 flex-1">
        <span className="sr-only">{label}</span>
        <input ref={ref} type={type} inputMode={inputMode} autoComplete={autoComplete} value={value} onChange={(e) => setValue(e.target.value)} placeholder={label} className={FIELD} maxLength={80} />
      </label>
      <button type="submit" disabled={!value.trim()} className="pressable h-12 shrink-0 rounded-full bg-amber-400 px-5 text-[16px] font-semibold text-blue-900 hover:bg-amber-500 disabled:bg-slate-200 disabled:text-slate-500">
        {send}
      </button>
    </form>
  );
}

/** Choices as buttons (keyboard: Tab and Enter; each says whether it is chosen). */
function Choices<T extends string>({ options, onPick, testId }: { options: Array<{ key: T; label: string; sub?: string }>; onPick: (k: T) => void; testId: string }) {
  return (
    <div className="grid gap-2" data-testid={testId}>
      {options.map((o) => (
        <button key={o.key} type="button" onClick={() => onPick(o.key)} className="pressable flex min-h-12 w-full flex-col items-start justify-center rounded-2xl bg-white px-4 py-2.5 text-left shadow-[0_0_0_1px_rgba(0,0,0,0.12)] hover:bg-blue-50">
          <span className="text-[16px] font-semibold text-slate-900">{o.label}</span>
          {o.sub && <span className="text-[13px] leading-snug text-slate-500">{o.sub}</span>}
        </button>
      ))}
    </div>
  );
}

function ReportStep({ locale, softPullProvider, onDone }: { locale: "en" | "es"; softPullProvider: string; onDone: (r: { counts: ReturnType<typeof reportCounts> | null; demo: boolean }) => void }) {
  const c = SIGNUP_COPY[locale];
  const view = useClientReport();
  const [consent, setConsent] = useState(false);
  const [pulled, setPulled] = useState<string[] | null>(null);
  const [problem, setProblem] = useState(false);
  if (!view.ready) return <TypingDots label={locale === "es" ? "Alti está escribiendo" : "Alti is typing"} />;
  const hasReport = !view.waiting && view.items.length > 0;
  const mode = reportStepMode({ providerId: softPullProvider, hasReport });
  const demo = !view.live;
  const counts = hasReport ? reportCounts(view.items) : null;
  const monitoring = { provider: MONITORING_OFFER.providerName, price: MONITORING_OFFER.priceLabel };
  const lines = reportLines({ reportCounts: counts, reportDemo: demo }, locale, monitoring).map((l) => l.text);

  return (
    <AltiRun lines={mode === "soft_pull" ? [c.alti.reportSoftPull] : lines} locale={locale}>
      <div className={CARD} data-testid={`report-${mode}`}>
        {mode === "summary" && counts && (
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-[15px] font-semibold text-slate-900">{c.report.title}</p>
              {demo && <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-[12px] font-semibold text-blue-900">{c.report.demoBadge}</span>}
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-2 text-[14px] sm:grid-cols-3">
              {(
                [
                  [locale === "es" ? "Cuentas" : "Accounts", counts.accounts],
                  [locale === "es" ? "Cobranzas" : "Collections", counts.collections],
                  [locale === "es" ? "Con pagos tardíos" : "With late payments", counts.latePayments],
                  [locale === "es" ? "Consultas" : "Inquiries", counts.inquiries],
                  [locale === "es" ? "Registros públicos" : "Public records", counts.publicRecords],
                  [locale === "es" ? "Datos personales" : "Personal details", counts.personalInfo],
                ] as Array<[string, number]>
              ).map(([label, n]) => (
                <div key={label} className="rounded-2xl bg-slate-50 px-3 py-2">
                  <dt className="text-[12px] text-slate-500">{label}</dt>
                  <dd className="text-[18px] font-semibold tabular-nums text-slate-900">{n}</dd>
                </div>
              ))}
            </dl>
          </div>
        )}
        {mode === "monitoring" && (
          <div>
            <p className="text-[15px] font-semibold text-slate-900">{c.report.monitoringTitle}</p>
            <dl className="mt-2 divide-y divide-slate-100">
              {c.report.rows(MONITORING_OFFER.priceLabel).map(([label, value]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 py-2">
                  <dt className="text-[14px] text-slate-500">{label}</dt>
                  <dd className="text-right text-[15px] font-medium text-slate-900">{value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-2 text-[12px] leading-snug text-slate-500">{AFFILIATE_DISCLOSURE[locale]}</p>
          </div>
        )}
        {mode === "soft_pull" && (
          <div>
            {pulled ? (
              <p className="text-[15px] text-slate-800">{pulled.join(" ")}</p>
            ) : (
              <label className="flex items-start gap-3">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-6 w-6 shrink-0 accent-blue-700" />
                <span className="text-[15px] leading-snug text-slate-800">{SOFT_PULL_CONSENT[locale]}</span>
              </label>
            )}
            {problem && <p role="alert" className="mt-2 text-[14px] text-red-700">{c.alti.reportAfterSigning}</p>}
            {!pulled && (
              <button
                type="button"
                disabled={!consent}
                className={`${PRIMARY} mt-3`}
                onClick={async () => {
                  const res = await fetch("/api/signup", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "soft_pull", consentVersion: SOFT_PULL_CONSENT.version, locale }) }).catch(() => null);
                  const body = res?.ok ? ((await res.json()) as { lines?: string[] }) : null;
                  if (body?.lines) setPulled(body.lines);
                  else setProblem(true);
                }}
              >
                {c.report.softPullConsent}
              </button>
            )}
          </div>
        )}
        <button type="button" onClick={() => onDone({ counts, demo })} className={`${PRIMARY} mt-4`} data-testid="report-continue">
          {c.report.continue}
        </button>
      </div>
    </AltiRun>
  );
}

export default function SignupChat({ plans, rules, callsEnabled, softPullProvider, optionPrices, monitoringNote }: SignupChatProps) {
  const { locale } = useLocale();
  const serviceOption = useServiceOption();
  // Credalti DIY offered to the public (the switch on /equipo/planes, read by the server per request). Off: Complete only.
  const diy = useDiyOffered();
  const c = SIGNUP_COPY[locale];
  const live = isSupabaseConfigured();
  const openStates = useOpenStates();
  const [progress, setProgress] = useState<SignupProgress | null>(null);
  const [resumed, setResumed] = useState(false);
  const [linked, setLinked] = useState(false);
  const [entryIssue, setEntryIssue] = useState<"login" | "retry" | null>(null);
  const [linkStatus, setLinkStatus] = useState<"idle" | "saving" | "failed">("idle");
  const [signedOff, setSignedOff] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [connectFailed, setConnectFailed] = useState(false);
  const [talk, setTalk] = useState(false);
  const [sheet, setSheet] = useState<SheetKind | null>(null);
  const [asking, setAsking] = useState(false);
  const [qa, setQa] = useState<ChatLine[]>([]);
  const [thinking, setThinking] = useState(false);
  const [stateChoice, setStateChoice] = useState("TX");
  const [waitlistEmail, setWaitlistEmail] = useState("");
  const [waitlistError, setWaitlistError] = useState<WaitlistError | null>(null);
  const [waitlistPending, setWaitlistPending] = useState(false);
  const [waitlisted, setWaitlisted] = useState(false);
  // A person in this chat (LivePerson.tsx): "new" asks for one now; "open" is a thread asked for before (this device).
  const [person, setPerson] = useState<"off" | "new" | "open">("off");
  // While a teammate is in the chat, Alti is paused: he answers no question of his own.
  const [personStatus, setPersonStatus] = useState<string | null>(null);
  const paused = personStatus === "joined";
  const talkButton = useRef<HTMLButtonElement>(null);
  const end = useRef<HTMLDivElement>(null);

  // The device's signup, or a new one with a reference from the server.
  useEffect(() => {
    let cancelled = false;
    // A link's option (option=complete|diy from the video page, o= from the website or an invitation): preselected, never chosen for them.
    const preset = linkOption(new URLSearchParams(window.location.search), diy);
    const existing = parseProgress(read(SIGNUP_STORAGE_KEY));
    async function loadSignup() {
      let saved = existing && resumeSignup(existing, diy);
      let linkedCase = false;
      if (live) {
        const account = await fetch("/api/signup", { cache: "no-store", signal: AbortSignal.timeout(15_000) })
          .then((r) => r.ok ? r.json() as Promise<AccountSignup> : null).catch(() => null);
        if (cancelled) return;
        const entry = signupEntry(saved, account, diy);
        if (entry.kind === "agreement") return window.location.replace("/acuerdo");
        if (entry.kind === "login" || entry.kind === "retry") return setEntryIssue(entry.kind);
        saved = entry.kind === "resume" ? entry.progress : null;
        linkedCase = entry.kind === "resume" && entry.linked;
        setLinked(linkedCase);
      }
      if (saved) {
        if (preset && !saved.option) saved.presetOption = preset;
        save(SIGNUP_STORAGE_KEY, JSON.stringify(saved));
        setProgress(saved);
        if (live && (saved.token || linkedCase) && livePersonOpen(saved.caseRef)) setPerson("open");
        setResumed(saved.path === "chat" && Boolean(saved.answers.firstName) && saved.stage !== "done");
        if (saved.answers.state) setStateChoice(saved.answers.state);
        return;
      }
      const invite = parseInvite(new URLSearchParams(window.location.search));
      if (invite?.ref) save("bonalti.ref", invite.ref);
      if (invite?.partner) save("bonalti.partner", invite.partner);
      // The ad that brought them, if a tagged link did (src/lib/ads/capture.ts): marketing tags only.
      const attribution = readAttribution() ?? sanitizeAttribution(attributionFromSearch(window.location.search));
      fetch("/api/signup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({ action: "start", locale, ...(attribution ? { attribution } : {}) }),
      })
        .then((r) => (r.ok ? (r.json() as Promise<{ caseRef?: string; token?: string | null }>) : null))
        .catch(() => null)
        .then((body) => {
          if (cancelled) return;
          const fresh = newProgress(body?.caseRef ?? newCaseRef(), body?.token ?? null);
          // Started from the video page or the website's comparison ("Start with Credalti DIY"): marked in the comparison; they tap it or the other one.
          if (preset) fresh.presetOption = preset;
          if (invite) {
            const first = invite.name?.split(" ")[0] ?? null;
            fresh.answers = { ...fresh.answers, firstName: first, goal: invite.goal, state: null };
            if (invite.state) setStateChoice(invite.state);
            if (invite.name && isFullName(invite.name)) save("bonalti.inviteName", invite.name);
          }
          save(SIGNUP_STORAGE_KEY, JSON.stringify(fresh));
          setProgress(fresh);
        });
    }
    void loadSignup();
    return () => {
      cancelled = true;
    };
    // Once, on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Keep the change on the device, and tell the server the step reached. */
  const update = useCallback(
    (patch: Partial<SignupProgress> | ((p: SignupProgress) => SignupProgress), extra: { wantsPerson?: boolean; synced?: boolean } = {}) => {
      setProgress((current) => {
        if (!current) return current;
        const next = typeof patch === "function" ? patch(current) : { ...current, ...patch, answers: { ...current.answers, ...(patch.answers ?? {}) } };
        const stage = stageOf(currentQuestion(next, diy));
        const withStage = { ...next, stage: next.stage === "done" ? "done" : stage } as SignupProgress;
        save(SIGNUP_STORAGE_KEY, JSON.stringify(withStage));
        if (!extra.synced) void fetch("/api/signup", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "progress",
            caseRef: withStage.caseRef,
            token: withStage.token,
            step: withStage.stage,
            state: withStage.answers.state,
            locale,
            ...(extra.wantsPerson ? { wantsPerson: true } : {}),
            // Once signed in, the first name names their lead for the team (it never leaves the device before).
            ...(withStage.signedIn && withStage.answers.firstName ? { firstName: withStage.answers.firstName } : {}),
          }),
        }).catch(() => undefined);
        return withStage;
      });
    },
    [locale, diy],
  );

  const question = progress ? currentQuestion(progress, diy) : "choose";

  // Keep the newest message in view (instantly for people who asked for reduced motion).
  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    end.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "end" });
  }, [question, qa.length, asking, talk, thinking]);

  const lines = useMemo(
    () => (progress ? transcript(progress, locale, { demo: !live, linked, monitoring: { provider: MONITORING_OFFER.providerName, price: MONITORING_OFFER.priceLabel }, diy }) : []),
    [progress, locale, live, linked, diy],
  );

  if (entryIssue) return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col justify-center gap-5 px-6">
      <Logo size={30} />
      <p role="alert" className="text-base text-slate-700">
        {entryIssue === "login"
          ? locale === "es" ? "Inicia sesión para continuar con tu registro." : "Sign in to continue your signup."
          : locale === "es" ? "No pudimos verificar tu registro. Inténtalo otra vez." : "We couldn't check your signup. Please try again."}
      </p>
      {entryIssue === "login" ? <>
        <Link className={PRIMARY} href="/login?next=/registro">{locale === "es" ? "Iniciar sesión" : "Sign in"}</Link>
        <button type="button" className={SECONDARY} onClick={() => { save(SIGNUP_STORAGE_KEY, ""); window.location.reload(); }}>
          {locale === "es" ? "Empezar otro registro" : "Start a different signup"}
        </button>
      </> : <button type="button" className={PRIMARY} onClick={() => window.location.reload()}>{locale === "es" ? "Reintentar" : "Try again"}</button>}
    </main>
  );
  if (!progress) return (
    <main className="mx-auto flex min-h-[60dvh] max-w-md flex-col items-center justify-center gap-5 px-6" aria-busy="true">
      <Logo size={30} />
      <p role="status" className="text-center text-[16px] font-medium text-slate-700">
        {locale === "es" ? "Preparando tu revisión…" : "Getting your review ready…"}
      </p>
      <progress className="h-1.5 w-36 accent-blue-700" aria-label={locale === "es" ? "Cargando" : "Loading"} />
    </main>
  );
  const a = progress.answers;
  const supportMode = !live ? "demo" : progress.token || linked ? "live" : "offline";
  const reference = supportMode === "demo" ? c.sampleRef(progress.caseRef) : supportMode === "offline" ? c.localRef(progress.caseRef) : c.alti.caseRef(progress.caseRef);
  const reconnect = async () => {
    if (supportMode !== "offline" || reconnecting) return;
    setReconnecting(true);
    setConnectFailed(false);
    try {
      const res = await fetch("/api/signup", {
        method: "POST", headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(15_000),
        body: JSON.stringify({ action: "start", locale, attribution: readAttribution() }),
      });
      const started = res.ok ? await res.json() as { caseRef?: string; token?: string; live?: boolean } : null;
      if (!started?.live || !started.caseRef || !started.token) throw new Error("Unavailable");
      update({ caseRef: started.caseRef, token: started.token });
    } catch {
      setConnectFailed(true);
    } finally {
      setReconnecting(false);
    }
  };
  const monitoringUrl = MONITORING_OFFER.signupUrl;

  /** Signed in: the answers go to the profile, the same record onboarding writes. */
  const signedIn = async (accountId?: string) => {
    if (linkStatus === "saving") return;
    if (a.goal) save("bonalti.goal", a.goal);
    if (a.state) save("bonalti.state", a.state);
    if (a.idType) save(ID_TYPE_KEY, a.idType);
    if (live) {
      setLinkStatus("saving");
      try {
        // This phone may already have an agreement on a different device.
        // Confirm that before writing onboarding answers to the account.
        const account = await fetch("/api/signup", { cache: "no-store", signal: AbortSignal.timeout(15_000) });
        const current: AccountSignup | null = account.ok ? await account.json() : null;
        if (!current?.authenticated) throw new Error("session");
        if (current.hasAgreement || current.signup?.step === "done") return window.location.replace("/acuerdo");
        const ref = read("bonalti.ref");
        const partner = read("bonalti.partner");
        const profile = await fetch("/api/profile/onboarding", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({ goal: a.goal ?? undefined, state: a.state ?? undefined, idType: a.idType ?? undefined, referredBy: ref ?? undefined, partnerCode: partner ?? undefined }),
        });
        if (!profile.ok) throw new Error("profile");
        const result = await fetch("/api/signup", {
          method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(15_000),
          body: JSON.stringify({ action: "progress", caseRef: progress.caseRef, token: progress.token, step: "identity", state: a.state, locale, firstName: a.firstName }),
        });
        const saved = result.ok ? await result.json() : null;
        if (!accountId || saved?.signup?.userId !== accountId || saved.signup.caseRef !== progress.caseRef) throw new Error("link");
        if (saved.signup.step === "done") return window.location.replace("/acuerdo");
        save("bonalti.onboardingSynced", [a.goal, a.state, null, ref, ...(partner ? [partner] : []), ...(a.idType ? [`id:${a.idType}`] : [])].join("|"));
        setLinked(true);
        setLinkStatus("idle");
      } catch {
        setLinkStatus("failed");
        return;
      }
    }
    if (progress.option) await serviceOption.choose(offerableOption(progress.option, diy), "signup_chat");
    markMilestone("details_done");
    update({ signedIn: true }, { synced: live });
  };

  const ask = async (q: string) => {
    setQa((list) => [...list, { key: `q${list.length}`, who: "you", text: q }]);
    setThinking(true);
    const history = [...qa, { key: "q", who: "you" as const, text: q }].slice(-8).map((l) => ({ role: l.who === "you" ? "user" : "assistant", content: l.text.slice(0, 500) }));
    const res = await fetch("/api/site/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messages: history, locale }) }).catch(() => null);
    const body = res?.ok ? ((await res.json()) as { reply?: string }) : null;
    setThinking(false);
    setQa((list) => [
      ...list,
      { key: `a${list.length}`, who: "alti", text: body?.reply ?? (locale === "es" ? "No pude responder ahora. Intenta de nuevo en un momento." : "I couldn’t answer right now. Please try again in a moment.") },
    ]);
  };

  // Only the chosen option's plans (Credalti Complete or Credalti DIY); while DIY is not offered, Complete's.
  const planFor = diy ? progress.option : "full_service";
  const planList = plans[locale].filter((p) => !planFor || p.option === planFor);
  const offeredPlans = (
    <ul className="space-y-3" data-testid="plan-offered">
      {planList.map((p) => (
        <li key={p.id} className="rounded-2xl bg-slate-50 p-4">
          <p className="text-[16px] font-semibold text-slate-900">{p.name}</p>
          <ul className="mt-1.5 space-y-1 text-[14px] leading-snug text-slate-700">
            {p.terms.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          <p className="mt-2 text-[15px] font-semibold text-blue-900">{p.most}</p>
        </li>
      ))}
    </ul>
  );
  const monitoringTerms = (
    <div className="space-y-1 text-sm leading-relaxed text-slate-700" data-testid="monitoring-terms">
      <p>{monitoringNote[locale]}</p>
      <p>{locale === "es"
        ? "Antes de suscribirte, verifica con el proveedor el precio y la fecha de renovación. Cancela el monitoreo directamente con ese proveedor."
        : "Before subscribing, check the renewal price and date with the provider. Cancel monitoring directly with that provider."}</p>
    </div>
  );
  const stateStatus = openStates.status(stateChoice);

  /** The answer widget under Alti's latest question. */
  const widget = (() => {
    switch (question) {
      case "firstName":
        return <TextAnswer key="first" label={c.input.firstName} autoComplete="given-name" send={c.input.send} onSubmit={(v) => update({ answers: { ...a, firstName: v.slice(0, 60) } })} />;
      case "goal":
        return <Choices testId="goal-choices" options={GOALS.map((g) => ({ key: g.key as GoalKey, label: locale === "es" ? g.label : g.labelEn }))} onPick={(k) => update({ answers: { ...a, goal: k } })} />;
      case "state":
        return (
          <div className="space-y-3">
            <label className="block">
              <span className="sr-only">{c.input.state}</span>
              <select value={stateChoice} disabled={waitlistPending} onChange={(e) => { setStateChoice(e.target.value); setWaitlisted(false); setWaitlistError(null); }} className={FIELD} data-testid="state-select">
                {STATES.map((s) => (
                  <option key={s} value={s}>{`${stateLaw(s)?.name ?? s} (${s})`}</option>
                ))}
              </select>
            </label>
            {stateStatus === "open" ? (
              <button
                type="button"
                className={PRIMARY}
                onClick={() => {
                  save("bonalti.state", stateChoice);
                  update({ answers: { ...a, state: stateChoice } });
                }}
              >
                {c.input.next}
              </button>
            ) : stateStatus === "blocked" ? (
              <div className={CARD} data-testid="state-blocked">
                <p className="text-[16px] font-semibold text-slate-900">{NOT_OPEN_COPY[locale].title(stateName(stateChoice))}</p>
                <p className="mt-1 text-[14px] text-slate-600">{NOT_OPEN_COPY[locale].blocked}</p>
              </div>
            ) : waitlisted ? (
              <p className="rounded-2xl bg-blue-50 px-4 py-3 text-[15px] text-blue-900" data-testid="state-waitlisted">{c.alti.waitlistDone}</p>
            ) : (
              <form
                className={CARD}
                data-testid="state-waitlist"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (waitlistPending) return;
                  setWaitlistPending(true);
                  setWaitlistError(null);
                  const problem = await submitWaitlist({ email: waitlistEmail, state: stateChoice, locale });
                  setWaitlistPending(false);
                  if (problem) setWaitlistError(problem);
                  else setWaitlisted(true);
                }}
              >
                <p className="text-[16px] font-semibold text-slate-900">{NOT_OPEN_COPY[locale].title(stateName(stateChoice))}</p>
                <p className="mt-1 text-[14px] text-slate-600">{NOT_OPEN_COPY[locale].body}</p>
                <label className="mt-3 block">
                  <span className="sr-only">{c.waitlist.email}</span>
                  <input type="email" required disabled={waitlistPending} value={waitlistEmail} onChange={(e) => setWaitlistEmail(e.target.value)} placeholder={c.waitlist.email} className={FIELD} />
                </label>
                {waitlistError && <p role="alert" className="mt-2 text-sm text-red-700">{WAITLIST_COPY[locale][waitlistError]}</p>}
                <button type="submit" disabled={waitlistPending} className={`${PRIMARY} mt-3`}>
                  {waitlistPending ? WAITLIST_COPY[locale].pending : c.waitlist.notify}
                </button>
              </form>
            )}
          </div>
        );
      case "lastName":
        return (
          <TextAnswer
            key="last"
            label={c.input.lastName}
            autoComplete="family-name"
            send={c.input.send}
            onSubmit={(v) => {
              const full = `${a.firstName ?? ""} ${v}`.trim();
              // Fills in the signature later; the person checks it there.
              if (isFullName(full)) save("bonalti.inviteName", full);
              update({ answers: { ...a, lastName: v.slice(0, 80) } });
            }}
          />
        );
      case "idType":
        return (
          <div className="space-y-2">
            <Choices
              testId="idtype-choices"
              options={(["ssn", "itin"] as const).map((k) => ({ key: k, label: ID_TYPE_QUESTION[locale][k], sub: ID_TYPE_QUESTION[locale][k === "ssn" ? "ssnSub" : "itinSub"] }))}
              onPick={(k) => {
                save(ID_TYPE_KEY, k);
                update({ answers: { ...a, idType: k } });
              }}
            />
            <p className="px-1 text-[13px] leading-snug text-slate-500">{ID_TYPE_QUESTION[locale].note}</p>
          </div>
        );
      case "email":
        return (
          <div className="space-y-2">
            <TextAnswer key="email" label={c.input.email} type="email" inputMode="email" autoComplete="email" send={c.input.send} onSubmit={(v) => looksLikeEmail(v) && update({ answers: { ...a, email: v } })} />
            <button type="button" onClick={() => update({ answers: { ...a, email: "" } })} className="pressable h-11 w-full text-[15px] font-medium text-blue-700">
              {c.input.skipEmail}
            </button>
          </div>
        );
      case "phone":
        return live ? (
          <div className={CARD}>
            {linkStatus === "failed" && <p role="alert" className="mb-3 text-sm text-red-700">
              {locale === "es" ? "No pudimos conectar tu caso. Inténtalo otra vez antes de continuar." : "We couldn't connect your case. Please try again before continuing."}
            </p>}
            {linkStatus === "saving" ? <p role="status">{locale === "es" ? "Conectando tu caso…" : "Connecting your case…"}</p>
              : supportMode === "offline" ? <button className={PRIMARY} type="button" disabled={reconnecting} onClick={() => void reconnect()}>{locale === "es" ? "Reconectar" : "Reconnect"}</button>
              : <PhoneSignIn locale={locale} onSignedIn={(id) => void signedIn(id)} />}
          </div>
        ) : (
          <div className={CARD} data-testid="phone-demo">
            <p className="text-[14px] text-slate-600">{c.demoAccounts}</p>
            <button type="button" onClick={() => void signedIn()} className={`${PRIMARY} mt-3`}>
              {c.input.next}
            </button>
          </div>
        );
      case "identity":
        // Referred by a partner (their code in the link): first, whether they may follow the progress. Off by default.
        return (
          <ReferredShareOffer locale={locale} name={`${a.firstName ?? ""} ${a.lastName ?? ""}`.trim()} goal={a.goal}>
          <div className={`${CARD} space-y-4`} data-testid="identity-step">
            <h3 className="text-lg font-semibold text-blue-950">{locale === "es" ? "Costos antes de continuar" : "Costs before you continue"}</h3>
            {planList.length ? offeredPlans : (
              <p className="text-sm leading-relaxed text-slate-700" data-testid="identity-no-price">
                {locale === "es"
                  ? "Aún no hay un precio aprobado para mostrarte. Puedes seguir sin subir documentos."
                  : "We don’t have an approved price to show yet. You can continue without uploading documents."}
              </p>
            )}
            {monitoringTerms}
            <p className="text-sm leading-relaxed text-slate-700">
              {locale === "es"
                ? "Puedes dejar la identificación para después. Guardamos las imágenes originales en privado. Anthropic puede recibirlas para una revisión con IA."
                : "You can add ID later. We store original images privately. Anthropic may receive them for an AI check."}{" "}
              <Link href="/privacidad" target="_blank" rel="noopener noreferrer" className="font-medium text-blue-700 underline">
                {locale === "es" ? "Privacidad" : "Privacy policy"}
              </Link>
            </p>
            <button type="button" onClick={() => update({ identity: "later" })} className={PRIMARY} data-testid="identity-later">
              {locale === "es" ? "Continuar sin documentos" : "Continue without documents"}
            </button>
            {planList.length > 0 && (
              <details className="group" data-testid="identity-optional">
                <summary className="cursor-pointer rounded-xl border border-slate-300 px-4 py-3 text-base font-semibold text-blue-800">
                  {locale === "es" ? "Agregar dirección y fotos ahora (opcional)" : "Add address and photos now (optional)"}
                </summary>
                <MailingAddress />
                <IdentityDocs />
                <button type="button" onClick={() => update({ identity: "done" })} className={`${PRIMARY} mt-4`} data-testid="identity-done">
                  {c.input.next}
                </button>
              </details>
            )}
          </div>
          </ReferredShareOffer>
        );
      case "option":
        if (!diy) return null;
        return (
          <div className="space-y-3" data-testid="option-step">
            <OptionComparison
              locale={locale}
              prices={optionPrices[locale]}
              monitoring={monitoringNote[locale]}
              headingLevel={3}
              chosen={progress.presetOption ?? null}
              onChoose={async (option) => {
                // Recorded on the account (signed in by now) before the agreement is shown: it is that option's agreement.
                await serviceOption.choose(option, "signup_chat");
                update({ option });
              }}
            />
            <button type="button" className={SECONDARY} data-testid="option-ask" onClick={() => void ask(c.alti.optionAsk)}>
              {c.alti.optionAskButton}
            </button>
          </div>
        );
      case "plan":
        return (
          <div className={CARD} data-testid="plan-step">
            {planList.length > 0 ? (
              offeredPlans
            ) : (
              <div data-testid="plan-rule">
                <p className="text-[15px] font-semibold text-slate-900">{c.plan.ruleTitle}</p>
                <ul className="mt-2 space-y-2">
                  {rules[locale].slice(0, 4).map((r) => (
                    <li key={r.title} className="flex gap-2.5 text-[14px] leading-snug text-slate-700">
                      <Icon name="check" size={18} className="mt-0.5 shrink-0 text-blue-700" strokeWidth={2.25} />
                      <span>
                        <strong className="text-slate-900">{r.title}.</strong> {r.body}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-[14px] text-slate-600">{c.plan.none}</p>
              </div>
            )}
            <button
              type="button"
              className={`${PRIMARY} mt-4`}
              data-testid="plan-continue"
              onClick={() => {
                update({ planSeen: true });
                setSheet("rights");
              }}
            >
              {c.plan.continue}
            </button>
          </div>
        );
      default:
        return null;
    }
  })();

  const displayStage = progress.stage === "done" && !signedOff ? "signup" : progress.stage;
  const asideSteps = SIGNUP_STEPS.map((s) => STEP_LABELS[locale][s]);

  return (
    <div className="client-scale min-h-dvh bg-slate-50">
      <div className="mx-auto grid max-w-6xl grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[18rem_minmax(0,1fr)] lg:px-6">
        {/* Wide screens: Alti, labelled as AI, the case number and the five steps beside the chat. */}
        <aside className="sticky top-6 hidden h-fit pt-6 lg:block" aria-label={c.progressAria}>
          <div className="card overflow-hidden">
            <div className="flex items-end justify-center bg-blue-50 pt-4">
              <CharacterFigure character="assistant" pose="wave" height={190} motion="idle" />
            </div>
            <div className="p-5">
              <p className="text-[14px] font-semibold text-blue-700">{aiByline(locale)}</p>
              <p className="mt-1 text-[13px] leading-snug text-slate-500">{locale === "es" ? "Inteligencia artificial, no una persona." : "Artificial intelligence, not a person."}</p>
              <ol className="mt-4 space-y-2">
                {asideSteps.map((label, i) => {
                  const rank = stageRank(displayStage);
                  const done = i < rank;
                  const current = i === Math.min(rank, SIGNUP_STEPS.length - 1) && !signedOff;
                  return (
                    <li key={label} className="flex items-center gap-2.5 text-[14px]">
                      <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${done || signedOff ? "bg-blue-700 text-white" : current ? "bg-amber-400 text-blue-900" : "bg-slate-100 text-slate-500"}`}>
                        {done || signedOff ? <Icon name="check" size={14} strokeWidth={3} /> : i + 1}
                      </span>
                      <span className={current ? "font-semibold text-slate-900" : "text-slate-600"}>{label}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </div>
        </aside>

        <main className="mx-auto flex min-h-dvh w-full max-w-2xl flex-col">
          <header className="sticky top-0 z-30 border-b hairline bg-slate-50/95 px-4 pb-3 pt-3 backdrop-blur sm:px-6">
            <div className="flex items-center justify-between gap-3">
              <Link href="/" aria-label={BRAND.name} className="flex h-11 items-center">
                <span className="hidden min-[400px]:inline-flex"><Logo size={24} priority /></span>
                <span className="inline-flex min-[400px]:hidden"><Logo size={24} variant="check" /></span>
              </Link>
              <div className="flex items-center gap-1 min-[400px]:gap-2">
                <span className="flex h-9 items-center gap-1.5 rounded-full bg-white px-2 min-[400px]:px-3 text-[13px] font-semibold text-slate-700 shadow-[0_0_0_1px_rgba(0,0,0,0.08)]" aria-label={supportMode === "live" ? c.caseAria(progress.caseRef) : reference} data-testid="case-ref">
                  <span aria-hidden="true" className="font-medium text-slate-500">{supportMode === "live" ? c.caseLabel : supportMode === "demo" ? "Demo" : "Local"}</span>
                  <span aria-hidden="true" className="font-mono tabular-nums tracking-wide text-blue-900">{progress.caseRef}</span>
                </span>
                <LocaleToggle />
              </div>
            </div>
            <div className="mt-3">
              <SignupProgressBar stage={displayStage} locale={locale} label={c.progressAria} />
            </div>
          </header>

          <div className="flex-1 space-y-3 px-3 py-5 sm:px-6" role="log" aria-live="polite" aria-relevant="additions" data-testid="signup-thread">
            {supportMode === "offline" && (
              <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-blue-950" role="status">
                <p>{connectFailed ? c.localRef(progress.caseRef) : c.localHelp}</p>
                <button type="button" disabled={reconnecting} className="min-h-11 font-semibold underline" onClick={() => void reconnect()}>{reconnecting ? "…" : c.retry}</button>
              </div>
            )}
            {question === "choose" ? (
              <>
                <div className="flex items-center gap-3 px-1">
                  <CharacterAvatar character="assistant" size={52} decorative />
                  <div>
                    <p className="text-[15px] font-semibold text-slate-900" data-testid="chat-ai-title">{aiByline(locale)}</p>
                    <p className="text-[13px] text-slate-500">{locale === "es" ? "Inteligencia artificial, no una persona" : "Artificial intelligence, not a person"}</p>
                  </div>
                </div>
                <AltiRun lines={[c.alti.hello, reference]} locale={locale} />
                {!diy && <p data-testid="signup-service" className="px-1 text-[15px] leading-relaxed text-slate-700">{COMPLETE_RESPONSIBILITIES[locale]}</p>}
                <h1 className="px-1 pt-3 font-display text-[28px] font-bold leading-tight text-blue-700">{c.choose.title}</h1>
                <div className="grid gap-3 sm:grid-cols-2" data-testid="signup-choose">
                  <button type="button" onClick={() => update({ path: "chat" })} className="card pressable flex items-center gap-4 p-5 text-left hover:bg-blue-50" data-testid="choose-alti">
                    <CharacterAvatar character="assistant" view="headThreeQuarter" size={52} decorative />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] font-semibold text-slate-900">{c.choose.alti}</span>
                      <span className="block text-[14px] leading-snug text-slate-500">{c.choose.altiSub}</span>
                    </span>
                    <Icon name="chevron" size={18} className="shrink-0 text-slate-400" />
                  </button>
                  <button type="button" onClick={() => setTalk(true)} className="card pressable flex items-center gap-4 p-5 text-left hover:bg-blue-50" data-testid="choose-person">
                    <PersonIcon size={52} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] font-semibold text-slate-900">{supportMode === "live" ? c.choose.person : c.preview}</span>
                      <span className="block text-[14px] leading-snug text-slate-500">{supportMode === "demo" ? c.demoHelp : supportMode === "offline" ? c.localHelp : callsEnabled ? c.choose.personSubCalls : c.choose.personSub}</span>
                    </span>
                    <Icon name="chevron" size={18} className="shrink-0 text-slate-400" />
                  </button>
                </div>
                <p className="px-1 text-[13px] leading-relaxed text-slate-500">{diy ? c.choose.leadWithDiy : c.choose.lead}</p>
              </>
            ) : (
              <>
                {resumed && question !== "done" && a.firstName && (
                  <p className="rounded-2xl bg-blue-50 px-4 py-2.5 text-[14px] text-blue-900" data-testid="welcome-back">
                    <span className="font-semibold">{aiByline(locale)}: </span>
                    {c.alti.welcomeBack(a.firstName)}
                  </p>
                )}
                <Transcript lines={lines} locale={locale} lastRunChildren={question !== "report" && question !== "agreement" && question !== "done" ? widget : undefined} />
                {question === "report" && (
                  <ReportStep
                    locale={locale}
                    softPullProvider={softPullProvider || NO_SOFT_PULL.id}
                    onDone={(r) => update({ reportSeen: true, reportCounts: r.counts, reportDemo: r.demo })}
                  />
                )}
                {(question === "agreement" || question === "done") && (
                  <AgreementFlow
                    locale={locale}
                    sheet={sheet}
                    setSheet={(s) => {
                      setSheet(s);
                      if (s) setAsking(false);
                    }}
                    onAsk={() => setAsking(true)}
                    suggestedName={`${a.firstName ?? ""} ${a.lastName ?? ""}`.trim()}
                    onSigned={({ name, deadlineIso }) => {
                      setSignedOff(true);
                      update((p) => ({ ...p, stage: "done", signedName: name, deadlineIso }), { synced: live });
                    }}
                  />
                )}
                {asking && (
                  <>
                    <AltiRun lines={[c.alti.questionPrompt]} locale={locale} />
                    {qa.map((l) => (l.who === "you" ? <YouBubble key={l.key} text={l.text} /> : <AltiRun key={l.key} lines={[l.text]} locale={locale} />))}
                    {thinking && <TypingDots label={locale === "es" ? "Alti está escribiendo" : "Alti is typing"} />}
                    <AltiRun lines={qa.length > 0 ? [c.alti.backToSheet] : []} locale={locale}>
                      <div className="space-y-2" data-testid="question-box">
                        {paused ? (
                          <p className="rounded-2xl bg-slate-100 px-4 py-3 text-[14px] text-slate-700" data-testid="question-paused">
                            {LIVE_CHAT_COPY[locale].altiPaused}
                          </p>
                        ) : (
                          <TextAnswer key={`ask-${qa.length}`} label={c.input.question} autoComplete="off" send={c.input.ask} onSubmit={(v) => void ask(v)} />
                        )}
                        <button type="button" onClick={() => setSheet("rights")} className={SECONDARY} data-testid="back-to-rights">
                          {locale === "es" ? "Volver a mis derechos" : "Back to my rights"}
                        </button>
                      </div>
                    </AltiRun>
                  </>
                )}
                {signedOff && (
                  <AltiRun
                    lines={[c.alti.signed(progress.signedName ?? a.firstName ?? "", progress.deadlineIso ? deadlineText(progress.deadlineIso, locale) : ""), c.alti.signedNext]}
                    locale={locale}
                  >
                    <div className={`${CARD} space-y-2.5`} data-testid="signup-done">
                      <p className="font-display text-[20px] font-bold text-blue-700">{c.done.title}</p>
                      {monitoringUrl && monitoringTerms}
                      {monitoringUrl ? (
                        <a href={monitoringUrl} target="_blank" rel="noopener noreferrer sponsored" className={PRIMARY}>
                          {c.done.monitoring}
                        </a>
                      ) : null}
                      <Link href="/asistente" className={monitoringUrl ? SECONDARY : PRIMARY} data-testid="done-app">
                        {c.done.app}
                      </Link>
                      <Link href="/acuerdo/copia" className={SECONDARY}>
                        {c.done.copy}
                      </Link>
                      <p className="text-[13px] leading-snug text-slate-500">{c.done.cancel}</p>
                      <p className="text-[12px] leading-snug text-slate-500">{AFFILIATE_DISCLOSURE[locale]}</p>
                    </div>
                  </AltiRun>
                )}
              </>
            )}
            {supportMode === "live" && person !== "off" && (
              <LivePerson caseRef={progress.caseRef} token={progress.token} locale={locale} requested={person === "new"} onStatus={setPersonStatus} />
            )}
            {talk && (
              <TalkToPerson
                locale={locale}
                caseRef={progress.caseRef}
                callsEnabled={callsEnabled}
                mode={supportMode}
                onReconnect={reconnecting ? undefined : () => void reconnect()}
                onClose={() => {
                  setTalk(false);
                  talkButton.current?.focus();
                }}
                onChosen={() => update({}, { wantsPerson: true })}
                onChatHere={
                  person === "off"
                    ? () => {
                        setPerson("new");
                        setTalk(false);
                      }
                    : undefined
                }
              />
            )}
            <div ref={end} className="h-px scroll-mb-28" />
          </div>

          {/* At every step: a person, on WhatsApp (or a call, when calls are on). */}
          <footer className="sticky bottom-0 z-20 border-t hairline bg-white/95 px-4 py-3 backdrop-blur sm:px-6">
            <button
              ref={talkButton}
              type="button"
              onClick={() => setTalk((t) => !t)}
              aria-expanded={talk}
              className="pressable flex h-11 items-center gap-2 rounded-full bg-slate-100 pl-1.5 pr-4 text-[14px] font-semibold text-slate-900"
              data-testid="talk-button"
            >
              <PersonIcon size={32} />
              {supportMode === "live" ? c.talk.button : c.preview}
            </button>
          </footer>
        </main>
      </div>
    </div>
  );
}

/** The cancellation deadline of the agreement just signed, as the agreement writes it. */
function deadlineText(iso: string, locale: "en" | "es"): string {
  return deadlineMoment(iso, locale);
}
