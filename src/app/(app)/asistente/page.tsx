"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useClientReport, withReport } from "@/lib/ux/reportStore";
import ReportPending from "@/components/ReportPending";
import { ATTESTATION_TEXT } from "@/lib/compliance/attestation";
import { getCategoryExplainers } from "@/lib/ux/explainers";
import { crossBureauNote, differingAnswerLine } from "@/lib/ux/crossBureau";
import { useFlags, type FlagsMap } from "@/lib/ux/flagsStore";
import { useChatThread, type ChatMsg } from "@/lib/ux/chatStore";
import { messageText, messageVoice } from "@/lib/ux/chatMessages";
import { HUMAN_HELP, humanHelpHref } from "@/lib/ux/humanHelp";
import { itemCheckHints, itemKindLine, itemReadAloud, itemTitle } from "@/lib/ux/itemDisplay";
import { approvedMessage, letterCoverageRows, waitingNote } from "@/lib/ux/roundCopy";
import { canConfirmDispute, includedCheckIds, reasonLabel } from "@/lib/ux/disputeReason";
import type { DisputeReasonCode } from "@/lib/letters/reasons";
import { sessionPlan } from "@/lib/ux/sessionPlan";
import { LETTERS_OUT_LINE, reviewCompleteLine, reviewFinishedLine, reviewIntroLine } from "@/lib/ux/reviewChatCopy";
import { useServiceOption } from "@/lib/service/useServiceOption";
import { useLocale } from "@/lib/i18n";
import { DICTS } from "@/lib/i18n/dictionaries";
import DisputeFields, { EMPTY_DRAFT } from "@/components/DisputeFields";
import CreditReview from "@/components/CreditReview";
import { ClientLoading, ReviewStatus, ReviewUnavailable } from "@/components/ReviewStatus";
import { CHAT_PRIVACY, CHAT_BLOCKED, hasPrivateNumber, requestsTeammate } from "@/lib/coach/clientGuidance";
import { useAgreement } from "@/lib/ux/agreementStore";
import { nextAction, sessionJourneyState } from "@/lib/ux/journey";
import { checksForItem, checksReadAloud, dataChecks } from "@/lib/domain/checks";
import ItemFacts from "@/components/ItemFacts";
import SpeakButton from "@/components/SpeakButton";
import Icon from "@/components/Icon";
import { InfoNote, WaitingNote } from "@/components/RoundNotes";
import { CharacterAvatar } from "@/components/Character";
import { ASSISTANT_NAME, BRAND, aiByline } from "@/lib/brand";
import TeamMessage from "@/components/TeamMessage";
import { markMilestone } from "@/lib/ux/firstWeek";

// The conversation. The client's whole journey lives in one thread with their
// AI assistant: it leads with proactive messages and action cards. The client
// decides and attests, item by item; those answers are theirs alone. What comes
// next depends on the service mode. Full service (the business today): the
// team prepares and mails the letters, and the card after the review only
// shows what goes in each one. Self-serve (kept for later): the same card
// carries the approve button. Free-text questions go to the guardrailed coach. The
// assistant is always identified as AI; a human teammate is one tap away.
// When a teammate answers in the thread, their message is signed with their
// first name and "del equipo" and looks different from the assistant's (TeamMessage).
//
// Faces and labels (owner's decision, 2026-11-24; docs/BRAND.md): Alti is the
// AI assistant. The header reads "Alti · AI assistant", and every run of his
// messages starts with the same label beside his face (each bubble also
// carries it for screen readers), because he looks like a person and the law
// asks that an AI never pass for one. A teammate's message never gets a
// character: it is signed with the real person's name ("Ana · Credalti
// team"), so nobody's words are put in a mascot's mouth. The "Person" button
// shows a plain person icon, never Alti: he is not a person. No other
// character ever appears in this chat.
// The thread itself is saved (server-side when signed in), so the client picks
// up the same conversation on any device.

type Msg = ChatMsg;

const BUREAU_LABEL: Record<string, string> = {
  equifax: "Equifax",
  experian: "Experian",
  transunion: "TransUnion",
};

/** Button labels in the dictionary carry a leading symbol; the chat uses icons instead. */
const plain = (label: string) => label.replace(/^[^\p{L}]+/u, "");

export default function Asistente() {
  const { locale, d } = useLocale();
  const es = locale === "es";
  const { flags, review, roundApproved, roundMailedAt, roundSchedule, hydrated, unavailable, saving, saveFailed } = useFlags();
  const { messages, append, hydrated: chatHydrated, signedIn, unavailable: chatUnavailable } = useChatThread();
  // The client's option (Credalti Complete or Credalti DIY): what Alti says after the review, and whether there is anything to approve.
  const { option: SERVICE_MODE, hydrated: optionReady } = useServiceOption();
  const { agreement, hydrated: agreementReady, unavailable: agreementUnavailable } = useAgreement();
  // Only typed exchanges from this visit are ever sent for follow-up questions.
  // Saved team messages and scripted review lines can contain personal information.
  const coachContext = useRef<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [showStep, setShowStep] = useState(false);
  const isFullService = SERVICE_MODE === "full_service";
  const seeded = useRef(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [flagging, setFlagging] = useState(false);
  /** The reason, the customer's own words and the attestation checkbox for the item on screen. */
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const threadRef = useRef<HTMLDivElement>(null);
  const flagFormRef = useRef<HTMLDivElement>(null);
  /** How many messages were on screen at the last look; null until the thread first shows. */
  const shownCount = useRef<number | null>(null);
  /** True when this visit started the thread (nothing was saved before). */
  const freshThread = useRef(false);

  // The sample report in the demo; the client's own with a database (lib/ux/reportStore.ts).
  const view = useClientReport();
  const items = view.items;
  const pending = useMemo(() => items.filter((i) => !flags[i.fingerprint]), [items, flags]);
  const current = pending[0];
  const humanHref = humanHelpHref(locale);
  const humanUnavailable = view.live ? {
    es: "El contacto por WhatsApp no está disponible en este momento. No se envió ninguna solicitud.",
    en: "Team contact by WhatsApp is unavailable right now. No request was sent.",
  } : HUMAN_HELP.demoChat;

  const session = useMemo(() => sessionPlan(items, flags, view.report.pulledAt), [items, flags, view.report.pulledAt]);
  // What the report's own data shows (domain/checks.ts). Shown on the item; never applied.
  const checks = useMemo(() => dataChecks(items, view.report.pulledAt), [items, view.report.pulledAt]);
  const currentChecks = current ? checksForItem(checks, current.fingerprint) : [];
  const { plan, roundNumber, attestedFlags } = session;
  const confirmedCount = attestedFlags.length;
  // Confirmed items that are not in this round's letters, said plainly above the approve button.
  const waiting = waitingNote(session, locale);

  const phase: "review" | "attack" | "waiting" | "done-empty" = !hydrated
    ? "review"
    : pending.length > 0
      ? "review"
      : roundApproved
        ? "waiting"
        : confirmedCount > 0
          ? "attack"
          : "done-empty";

  /**
   * A scripted line, written in both languages at once. The thread shows the
   * one that matches the active language, so it follows the language switch.
   */
  const line = (role: Msg["role"], esText: string, enText: string): Msg => ({
    role,
    text: es ? esText : enText,
    lang: locale,
    alt: es ? enText : esText,
  });
  const say = (esText: string, enText: string) => append([line("assistant", esText, enText)]);
  const youSay = (esText: string, enText: string) => append([line("user", esText, enText)]);

  // First week: the first time an item is on screen, the review has started (kept on this device only).
  useEffect(() => {
    if (phase === "review" && current) markMilestone("review_started");
  }, [phase, current]);

  // Seed the opening messages once, matched to where the client is. A saved
  // thread is shown as it was left: nothing is added on a return visit.
  useEffect(() => {
    // With a database the thread opens only once the client's own report is known (and there is one).
    if (!hydrated || !chatHydrated || chatUnavailable || !view.ready || !optionReady || unavailable || view.waiting || seeded.current) return;
    seeded.current = true;
    if (messages.length > 0) return;
    freshThread.current = true;
    const opening: Msg[] = [
      line(
        "assistant",
        `Hola, soy ${ASSISTANT_NAME}, tu asistente de crédito con IA. Tu reporte contiene ${DICTS.es.dashboard.items(items.length)}. Puedo ayudarte a entender los datos. Tú decides qué es correcto.`,
        `Hi, I'm ${ASSISTANT_NAME}, your AI credit assistant. Your report has ${DICTS.en.dashboard.items(items.length)}. I can help explain the details. You decide what's accurate.`,
      ),
    ];
    // What follows the review is said in the words of the service mode (reviewChatCopy.ts).
    const second =
      phase === "review"
        ? reviewIntroLine(SERVICE_MODE, pending.length)
        : phase === "attack"
          ? reviewCompleteLine(SERVICE_MODE, confirmedCount)
          : phase === "waiting"
            ? LETTERS_OUT_LINE
            : null;
    if (second) opening.push(line("assistant", second.es, second.en));
    append(opening);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hydrated, chatHydrated, chatUnavailable, view.ready, optionReady, unavailable]);

  /**
   * Bring the newest message into view. It goes to the top of the view, or the
   * view goes to the end of the thread, whichever comes first: a short tail
   * lands at the bottom as usual, and a tall card that follows the message is
   * read from its title down instead of from its buttons up.
   */
  const scrollToNewest = (smooth: boolean) => {
    const box = threadRef.current;
    if (!box) return;
    const end = box.scrollHeight - box.clientHeight;
    const newest = box.querySelector<HTMLElement>("[data-newest]");
    const top = newest
      ? newest.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 12
      : end;
    box.scrollTo({ top: Math.max(0, Math.min(top, end)), behavior: smooth ? "smooth" : "auto" });
  };

  // Where the thread sits. A thread started on this visit stays at the top, so
  // The assistant's greeting is the first thing read. A saved thread opens at its newest
  // message. After that, the view moves only when a message is added.
  useEffect(() => {
    if (!hydrated || !chatHydrated || messages.length === 0) return;
    if (shownCount.current === null) {
      shownCount.current = messages.length;
      if (freshThread.current) threadRef.current?.scrollTo({ top: 0 });
      else scrollToNewest(false);
      return;
    }
    if (messages.length > shownCount.current) scrollToNewest(true);
    shownCount.current = messages.length;
  }, [messages.length, hydrated, chatHydrated]);

  // Opening the "inaccurate" form is the customer's own tap: show the form,
  // from its first line (the list of reasons is taller than the screen).
  useEffect(() => {
    const box = threadRef.current;
    const form = flagFormRef.current;
    if (!flagging || !box || !form) return;
    const top = form.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - 12;
    box.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
  }, [flagging]);

  /**
   * After a decision. `confirmed` is how many items are confirmed once this
   * decision counts; `after` is the answers with this decision in them.
   */
  const afterDecision = (confirmed: number, after: FlagsMap) => {
    const left = pending.length - 1;
    // The same account on another bureau, answered differently: say so once,
    // plainly, without suggesting which answer to keep.
    if (current) {
      const differsEs = differingAnswerLine(current, items, after, "es");
      const differsEn = differingAnswerLine(current, items, after, "en");
      if (differsEs && differsEn) say(differsEs, differsEn);
    }
    if (left > 0) {
      say(
        left === 1 ? "Anotado. Último elemento:" : `Anotado. Quedan ${left}.`,
        left === 1 ? "Noted. Last item:" : `Noted. ${left} left.`,
      );
    } else if (roundApproved) {
      // An item reopened after the letters went out: the round itself does not change.
      say(DICTS.es.items.afterMailedNoted, DICTS.en.items.afterMailedNoted);
    } else if (confirmed > 0) {
      const finished = reviewFinishedLine(SERVICE_MODE);
      say(finished.es, finished.en);
    } else {
      say(
        "¡Revisaste todo! 🎉 No marcaste ningún elemento, así que no hay cartas por enviar.",
        "You reviewed everything! 🎉 You didn't flag any items, so there are no letters to send.",
      );
    }
  };

  // A personal detail (address, date of birth, etc.) belongs on the review
  // card. A category label and bureau are enough for the saved conversation.
  const decisionLabel = (lang: "es" | "en") => {
    if (!current) return "";
    const name = current.category === "personal_info"
      ? itemTitle(current, lang).kicker ?? (lang === "es" ? "Dato personal" : "Personal detail")
      : current.name;
    return `${name} · ${BUREAU_LABEL[current.bureau]}`;
  };

  const decideCorrect = async () => {
    if (!current || !(await review(current.fingerprint, "correct"))) return;
    youSay(
      `${decisionLabel("es")}\n${plain(DICTS.es.items.looksCorrect)}`,
      `${decisionLabel("en")}\n${plain(DICTS.en.items.looksCorrect)}`,
    );
    setDraft(EMPTY_DRAFT);
    afterDecision(confirmedCount, { ...flags, [current.fingerprint]: { state: "correct" } });
  };

  /** A reason, the customer's words when the reason is "other", and the attestation checkbox. */
  const canConfirm = current ? canConfirmDispute(current.category, draft) : false;

  const confirmFlag = async () => {
    if (!current || !canConfirm) return;
    const reasonCode = draft.reasonCode as DisputeReasonCode;
    const reason = draft.note.trim();
    const attestedAt = new Date().toISOString();
    // Only the facts the customer ticked "include" for, for the reason they picked.
    const checkIds = includedCheckIds(currentChecks, current.fingerprint, draft);
    const extra = checkIds.length > 0 ? { checkIds } : {};
    if (!(await review(current.fingerprint, "attested", { reason, reasonCode, attestedAt, ...extra }))) return;
    youSay(
      `${decisionLabel("es")}\n${DICTS.es.items.reasonOf(reasonLabel(reasonCode, "es") ?? "")}\n${ATTESTATION_TEXT.es}`,
      `${decisionLabel("en")}\n${DICTS.en.items.reasonOf(reasonLabel(reasonCode, "en") ?? "")}\n${ATTESTATION_TEXT.en}`,
    );
    setFlagging(false);
    setDraft(EMPTY_DRAFT);
    afterDecision(confirmedCount + 1, {
      ...flags,
      [current.fingerprint]: { state: "attested", reason, reasonCode, attestedAt, ...extra },
    });
  };

  /**
   * Credalti DIY only: under Credalti Complete the team mails the letters and this is never offered.
   * The OK prepares the letters for the client to print and mail, on the letters page: nothing is mailed here.
   */
  const approve = () => {
    if (isFullService) return;
    youSay("Prepara mis cartas para imprimirlas.", "Prepare my letters to print.");
    // Which letters there are, what each covers, and what waits for the next round.
    say(approvedMessage(session, items, "es"), approvedMessage(session, items, "en"));
    window.location.assign("/attack");
  };

  /** Explain an unavailable channel without sending a request. */
  const explainNoHuman = () => {
    const last = messages[messages.length - 1];
    if (last && (last.text === humanUnavailable.es || last.text === humanUnavailable.en)) return;
    say(humanUnavailable.es, humanUnavailable.en);
  };

  /** Record an exchange the coach endpoint did not store. Nothing is sent when signed out. */
  const saveExchange = (question: string, answer: string) => {
    if (!signedIn) return;
    fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [
          { role: "user", text: question.slice(0, 4000) },
          { role: "assistant", text: answer.slice(0, 4000) },
        ],
      }),
    }).catch(() => undefined);
  };

  const ask = async (text: string) => {
    const q = text.trim();
    if (!q || busy || hasPrivateNumber(q)) return;
    if (requestsTeammate(q)) {
      setInput("");
      const human = humanHref ? HUMAN_HELP.liveChat : humanUnavailable;
      append([line("assistant", human.es, human.en)], { remote: false });
      return;
    }
    if (/^(?:what(?:'s| is) (?:my )?next(?: step)?|what (?:can|should|do) i do next|qu[eé] sigue|cu[aá]l es mi siguiente paso|qu[eé] debo hacer ahora)[?!. ]*$/i.test(q.replace(/^¿/, ""))) {
      setInput("");
      setShowStep(true);
      return;
    }
    const turns = [...coachContext.current, { role: "user" as const, content: q }];
    // Shown now; the server records coach exchanges itself (remote: false).
    append([{ role: "user", text: q }], { remote: false });
    setInput("");
    setBusy(true);
    const fallback = {
      es: "No pude responder ahora. «Mi siguiente paso» muestra qué hacer. En «Mi caso» puedes consultar el estado de tu caso.",
      en: "I couldn't answer just now. Open “My next step” to see what to do, or “My Case” to check your status.",
    };
    const replyWithFallback = () => {
      append([line("assistant", fallback.es, fallback.en)], { remote: false });
      saveExchange(q, fallback[locale]);
    };
    try {
      const res = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // The app's language: Alti answers in the language of the question, else in this one.
        body: JSON.stringify({ messages: turns, locale, option: SERVICE_MODE }),
      });
      if (res.ok) {
        const { reply, stored } = (await res.json()) as { reply: string | null; stored?: boolean };
        if (typeof reply === "string" && reply) {
          coachContext.current = [...turns.slice(-11), { role: "assistant", content: reply }];
          append([{ role: "assistant", text: reply }], { remote: false });
          // Signed in but the server could not record it: save both lines the
          // ordinary way so the thread is still complete on other devices.
          if (!stored) saveExchange(q, reply);
        } else {
          // No reply and no error: the coach is not configured here (the demo).
          replyWithFallback();
        }
      } else {
        replyWithFallback();
      }
    } catch {
      replyWithFallback();
    } finally {
      setBusy(false);
    }
  };

  if (!hydrated || !chatHydrated || !view.ready || !agreementReady || !optionReady) return <ClientLoading />;
  if (unavailable || view.unavailable) return <ReviewUnavailable />;
  const step = nextAction(withReport(sessionJourneyState(items, flags, roundApproved, agreement), view, roundMailedAt, roundSchedule), locale, { mode: SERVICE_MODE });
  if (view.waiting) {
    return (
      <main className="animate-rise space-y-5">
        <ReportPending />
        {humanHref ? (
          <a href={humanHref} target="_blank" rel="noopener noreferrer" className="card flex items-center gap-2 p-4 font-semibold text-blue-700">
            <Icon name="person" size={19} />{es ? "Hablar con el equipo por WhatsApp" : "Talk to the team on WhatsApp"}
          </a>
        ) : <p className="text-sm text-slate-600">{view.live ? humanUnavailable[locale] : HUMAN_HELP.demoRow[locale]}</p>}
      </main>
    );
  }
  const explainer = current ? getCategoryExplainers(locale)[current.category] : null;
  const heading = current ? itemTitle(current, locale) : null;
  const kindLine = current ? itemKindLine(current, locale) : "";
  const hints = current ? itemCheckHints(current, locale, 3) : [];
  const otherBureaus = current ? crossBureauNote(current, items, flags, locale) : null;
  const humanButton =
    "pressable flex h-11 shrink-0 items-center gap-2 rounded-full bg-slate-100 pl-1.5 pr-4 text-[14px] font-semibold text-slate-900";
  // A person icon, never a character: Alti is the AI, and this button leads to people.
  const humanLabel = (
    <>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-blue-700 text-white">
        <Icon name="person" size={17} strokeWidth={2.25} />
      </span>
      {es ? "Persona" : "Person"}
    </>
  );

  return (
    <main className="card animate-rise -mt-1 flex h-[calc(100dvh-9.5rem-env(safe-area-inset-bottom))] min-h-96 flex-col overflow-hidden lg:h-[calc(100dvh-8.5rem)]">
      <header className="flex items-center gap-3 border-b hairline px-4 py-3">
        <CharacterAvatar character="assistant" size={44} decorative />
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[16px] font-semibold leading-tight text-slate-900" data-testid="chat-ai-title">
            {ASSISTANT_NAME}
            <span className="sr-only">·</span>
            <span className="rounded-full bg-amber-100 px-2 py-px text-[12px] font-semibold text-blue-900">{BRAND.aiLabel[locale]}</span>
          </span>
          <span className="flex items-center gap-1.5 text-xs text-slate-500">
            {es ? "Inteligencia artificial, no una persona" : "Artificial intelligence, not a person"}
          </span>
        </span>
        {humanHref ? (
          <a
            href={humanHref}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={es ? "Hablar con una persona por WhatsApp" : "Talk to a person on WhatsApp"}
            className={humanButton}
          >
            {humanLabel}
          </a>
        ) : (
          <button
            type="button"
            onClick={explainNoHuman}
            aria-label={es ? "Hablar con una persona" : "Talk to a person"}
            className={humanButton}
          >
            {humanLabel}
          </button>
        )}
      </header>

      <div className="flex shrink-0 items-center justify-between gap-2 border-b hairline px-4 text-sm font-semibold text-blue-700">
        <button className="flex min-h-11 items-center gap-1" aria-expanded={showStep} onClick={() => setShowStep(!showStep)}>
          {es ? "Mi siguiente paso" : "My next step"}
          <Icon name="chevron" size={15} className={showStep ? "-rotate-90" : "rotate-90"} />
        </button>
        <Link href="/caso" className="inline-flex min-h-11 items-center">{es ? "Mi caso" : "My Case"}</Link>
      </div>
      {showStep && (
        <section className="max-h-[30dvh] overflow-y-auto border-b hairline bg-blue-50 p-4 text-sm text-blue-900">
          {agreementUnavailable ? <ReviewUnavailable /> : (
            <>
              <h2 className="font-semibold">{step.title}</h2>
              <p className="mt-1">{step.description}</p>
              <Link className="inline-flex min-h-11 items-center font-semibold underline" href={step.key === "review" ? "/items" : step.href}>{step.cta}</Link>
            </>
          )}
        </section>
      )}
      <div ref={threadRef} className="flex-1 space-y-2 overflow-y-auto px-3 py-4">
        {chatUnavailable && (
          <p role="alert" className="rounded-xl bg-slate-100 p-3 text-sm text-slate-700">
            {es ? "No se pudo cargar el historial. Tus mensajes de esta visita podrían no guardarse." : "Chat history couldn't load. Messages from this visit may not be saved."}
          </p>
        )}
        {messages.map((m, i) => {
          const shown = messageText(m, locale);
          const voice = messageVoice(m, locale);
          // Alti's face on the assistant's lines only, once per run of them (on the last),
          // and the AI label above the first line of every run.
          const next = messages[i + 1];
          const prev = messages[i - 1];
          const lastOfRun = !next || messageVoice(next, locale).kind !== "assistant";
          const firstOfRun = !prev || messageVoice(prev, locale).kind !== "assistant";
          return (
            <div key={i} data-newest={i === messages.length - 1 ? "" : undefined} className="animate-rise">
            {voice.kind === "assistant" && firstOfRun && (
              <p data-testid="ai-byline" className="mb-1 ml-9 flex items-center gap-1.5 text-xs font-semibold text-slate-500">
                {aiByline(locale)}
              </p>
            )}
            <div className={`flex items-end gap-1.5 ${voice.kind === "client" ? "justify-end" : ""}`}>
              {voice.kind === "assistant" &&
                (lastOfRun ? (
                  <CharacterAvatar character="assistant" size={28} decorative className="mb-0.5" />
                ) : (
                  <span aria-hidden="true" className="w-7 shrink-0" />
                ))}
              {voice.kind === "team" && voice.byline ? (
                // A person wrote this one: signed, outlined, and never labelled as AI.
                <TeamMessage byline={voice.byline} text={shown} />
              ) : (
                <div
                  className={`max-w-[78%] whitespace-pre-line break-words px-4 py-2.5 text-[16px] leading-snug ${
                    voice.kind === "client"
                      ? "rounded-[22px] rounded-br-md bg-blue-700 text-white"
                      : "rounded-[22px] rounded-bl-md bg-slate-100 text-slate-900"
                  }`}
                >
                  {voice.kind === "assistant" && <span className="sr-only">{aiByline(locale)}: </span>}
                  {shown}
                </div>
              )}
              {/* Read-aloud says who wrote a teammate's message before reading it. */}
              {voice.kind !== "client" && (
                // Alti's words may get his own voice one day (src/lib/voice); a teammate's never get a character's.
                <SpeakButton text={voice.spoken} compact speaker={voice.kind === "assistant" ? "assistant" : "neutral"} />
              )}
            </div>
            </div>
          );
        })}

        {phase === "review" && current && heading && (
          <div key={current.fingerprint} className="animate-rise mt-3 rounded-3xl border hairline bg-white p-3 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.25)]">
            <div className="flex items-start justify-between gap-2">
              <p className="flex min-h-11 min-w-0 flex-1 flex-wrap items-center content-center gap-x-2 gap-y-1 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <span>{BUREAU_LABEL[current.bureau]}</span>
                {current.negative && (
                  <span className="whitespace-nowrap rounded-full bg-red-50 px-2.5 py-0.5 text-[13px] font-medium normal-case tracking-normal text-red-700">
                    {d.items.negativeBadge}
                  </span>
                )}
              </p>
              <SpeakButton text={[itemReadAloud(current, locale), hints.join(" "), checksReadAloud(currentChecks, locale)].filter(Boolean).join(" ")} />
            </div>
            {heading.kicker && <p className="mt-2 text-[14px] font-semibold text-slate-500">{heading.kicker}</p>}
            <p className={`break-words text-[22px] font-semibold leading-tight text-slate-900 ${heading.kicker ? "mt-0.5" : "mt-2"}`}>
              {heading.title}
            </p>
            {roundApproved && (
              <InfoNote testId="after-mailed-note" className="mt-3">
                {d.items.afterMailedCard}
              </InfoNote>
            )}
            <CreditReview item={current} items={items} checks={currentChecks} locale={locale} otherBureaus={otherBureaus?.text ?? null}>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{kindLine}</p>
              <p className="mt-2 text-[15px] leading-relaxed text-slate-600">{explainer?.whyItMatters}</p>
              {hints.length > 0 && (
                <ul className="mt-3 space-y-2">
                  {hints.map((h, i) => (
                    <li key={i} className="flex gap-2 text-[14px] leading-snug text-slate-600">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-slate-300" />
                      {h}
                    </li>
                  ))}
                </ul>
              )}
            </CreditReview>
            <fieldset className="min-w-0" disabled={saving}>
              <legend className="sr-only">{es ? "Tu respuesta" : "Your answer"}</legend>
              {!flagging ? (
                <div className="mt-2 grid gap-2">
                  <button
                    onClick={decideCorrect}
                    className="pressable flex h-[52px] items-center justify-center rounded-full bg-blue-50 text-center text-[16px] font-semibold text-blue-700"
                  >
                    {plain(d.items.looksCorrect)}
                  </button>
                  <button
                    onClick={() => setFlagging(true)}
                    className="pressable flex h-[52px] items-center justify-center rounded-full bg-blue-50 text-[16px] font-semibold text-blue-700"
                  >
                    {plain(d.items.looksWrong)}
                  </button>
                </div>
              ) : (
                <div ref={flagFormRef} className="mt-5 border-t hairline pt-5">
                  <DisputeFields category={current.category} draft={draft} onChange={setDraft} checks={currentChecks} fingerprint={current.fingerprint} />
                  <div className="mt-3 grid grid-cols-[1fr_auto] gap-2.5">
                    <button
                      onClick={confirmFlag}
                      disabled={!canConfirm}
                      className="pressable h-[52px] rounded-full bg-amber-400 text-[16px] font-semibold text-blue-900 disabled:bg-slate-200 disabled:text-slate-500"
                    >
                      {d.items.confirm}
                    </button>
                    <button
                      onClick={() => {
                        setFlagging(false);
                        setDraft({ ...draft, attested: false });
                      }}
                      className="pressable h-[52px] rounded-full bg-slate-100 px-5 text-[16px] font-medium text-slate-700"
                    >
                      {d.items.back}
                    </button>
                  </div>
                </div>
              )}
            </fieldset>
            <ReviewStatus saving={saving} failed={saveFailed} />
          </div>
        )}

        {phase === "attack" && (
          <div className="animate-rise mt-3 rounded-3xl border hairline bg-white p-5 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.25)]">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
              <p className="text-[20px] font-semibold text-slate-900">{d.attack.title(roundNumber)}</p>
              {isFullService && (
                <span
                  data-testid="letter-status"
                  className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[13px] font-semibold text-amber-700"
                >
                  {d.team.statusPreparing}
                </span>
              )}
            </div>
            {isFullService && (
              <p className="mt-1.5 text-[15px] font-semibold leading-snug text-slate-900">{d.team.lettersLead}</p>
            )}
            <p className="mt-1 text-[14px] leading-snug text-slate-500">
              {isFullService
                ? d.team.lettersSubtitle(plan.letters.length, session.inRound.length)
                : d.attack.subtitle(plan.letters.length, session.inRound.length)}
            </p>
            {/* Every letter, with what it covers: the recipient alone does not say what is being mailed. */}
            <ul className="mt-3 divide-y divide-slate-100">
              {plan.letters.map((l, i) => (
                <li key={i} className="flex items-start gap-3 py-2.5 text-[15px] leading-snug text-slate-700">
                  <Icon name="doc" size={18} className="mt-0.5 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1">
                    <span className="block break-words font-medium text-slate-900">{l.target.name}</span>
                    {letterCoverageRows(l, items, session.itemReasons, locale).map((row) => (
                      <span key={row.key} data-testid="letter-covers" className="mt-1 block break-words text-[14px] text-slate-600">
                        {row.label}
                        {/* The reason the customer gave, and the sentence the letter prints for it. */}
                        {row.reasonLabel && (
                          <span className="block text-[13px] text-slate-500">{d.items.reasonOf(row.reasonLabel)}</span>
                        )}
                        {row.sentence && (
                          <span data-testid="reason-sentence" className="block text-[13px] text-slate-500">
                            {d.items.inLetter} <span className="font-serif italic text-slate-700">{row.sentence}</span>
                          </span>
                        )}
                      </span>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            {waiting && <WaitingNote note={waiting} className="mt-3" />}
            <div className="mt-4 grid gap-2.5">
              {/* Full service has no approve step: the team prepares and mails. */}
              {!isFullService && (
                <button
                  onClick={approve}
                  className="pressable h-14 w-full rounded-full bg-amber-400 text-[17px] font-semibold text-blue-900 hover:bg-amber-500"
                >
                  {d.attack.approveButton(plan.letters.length)}
                </button>
              )}
              <Link
                href="/attack"
                className="pressable flex h-12 w-full items-center justify-center rounded-full bg-slate-100 text-[16px] font-medium text-slate-900 hover:bg-slate-200"
              >
                {d.team.readLetters(plan.letters.length)}
              </Link>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-slate-500">
              {isFullService ? d.team.changeNote : d.attack.approveNote}
            </p>
          </div>
        )}

        {phase === "done-empty" && (
          <div className="animate-rise mt-3 rounded-3xl bg-green-50 p-5 text-[15px] leading-relaxed text-green-900">
            {d.items.doneNoItems}
          </div>
        )}
      </div>

      <p role="status" id="chat-privacy" className="px-4 py-1 text-xs leading-snug text-slate-600">
        {hasPrivateNumber(input) ? CHAT_BLOCKED[locale] : CHAT_PRIVACY[locale]}
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask(input);
        }}
        className="flex items-center gap-2 border-t hairline px-3 py-2.5"
      >
        <input
          value={input}
          aria-describedby="chat-privacy"
          maxLength={4000}
          onChange={(e) => setInput(e.target.value)}
          placeholder={es ? "Pregúntame lo que sea" : "Ask me anything"}
          aria-label={es ? "Escribe tu mensaje" : "Type your message"}
          className="h-11 min-w-0 flex-1 rounded-full bg-slate-100 px-5 text-[16px] outline-none placeholder:text-slate-500 focus:ring-2 focus:ring-blue-300"
        />
        <button
          type="submit"
          disabled={busy || !input.trim() || hasPrivateNumber(input)}
          aria-label={es ? "Enviar" : "Send"}
          className="pressable flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-amber-400 text-blue-900 disabled:bg-slate-200 disabled:text-slate-400"
        >
          <Icon name="arrowUp" size={20} strokeWidth={2.25} />
        </button>
      </form>
    </main>
  );
}
