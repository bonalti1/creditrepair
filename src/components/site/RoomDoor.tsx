"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AltiWaveLoop } from "@/components/Character";
import { Container } from "@/components/site/ui";
import { attributionFromSearch, readAttribution, sanitizeAttribution } from "@/lib/ads/capture";
import { FOLLOWUP_CONSENT, LOBBY_OPENS_MINUTES, type DoorPhase } from "@/lib/webinars/room/door";
import { DOOR_COPY } from "@/lib/webinars/room/doorCopy";

// The door and the lobby of a live class (/webinar/<slug>/sala). Phone first,
// big fields, labels above. The follow-up box is never pre-ticked. The phase
// follows the server's clock (the page passes its "now"), so a phone with the
// wrong time still opens the door when it should.

const FIELD = "h-12 w-full rounded-2xl bg-white px-4 text-[16px] text-slate-900 shadow-[0_0_0_1px_rgba(0,0,0,0.14)] outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-blue-300";
const BUTTON = "pressable flex h-14 w-full items-center justify-center rounded-full bg-amber-400 px-6 text-[17px] font-semibold text-blue-900 hover:bg-amber-500 disabled:bg-slate-200 disabled:text-slate-500";

type Problem = "firstName" | "phone" | "unknown" | "failed";

function phaseAt(t: number, start: number, end: number, initial: DoorPhase): DoorPhase {
  if (initial === "cancelled" || initial === "not_room") return initial;
  if (t >= end) return "ended";
  if (t >= start) return "live";
  if (t >= start - LOBBY_OPENS_MINUTES * 60_000) return "lobby";
  return "early";
}

function Countdown({ ms, locale }: { ms: number; locale: "en" | "es" }) {
  const c = DOOR_COPY[locale];
  const s = Math.max(0, Math.floor(ms / 1000));
  const parts: Array<[number, string]> = [
    [Math.floor(s / 86400), c.days],
    [Math.floor((s % 86400) / 3600), c.hours],
    [Math.floor((s % 3600) / 60), c.minutes],
    [s % 60, c.seconds],
  ];
  const shown = parts[0]![0] > 0 ? parts.slice(0, 3) : parts.slice(1);
  return (
    <p className="font-display text-[40px] font-bold tabular-nums leading-none text-white" data-testid="room-countdown" aria-live="off">
      {shown.map(([n, unit]) => (
        <span key={unit} className="mr-3 inline-block">
          {String(n).padStart(2, "0")}
          <span className="ml-1 text-[16px] font-semibold text-blue-200">{unit}</span>
        </span>
      ))}
    </p>
  );
}

export default function RoomDoor(props: {
  slug: string;
  locale: "en" | "es";
  title: string;
  host: string;
  when: string;
  startsAt: string;
  endsAt: string;
  serverNow: string;
  initialPhase: DoorPhase;
  known: { firstName: string; masked: string } | null;
  pass: string | null;
  demo: boolean;
}) {
  const { slug, locale, title, host, when, known, pass, demo } = props;
  const c = DOOR_COPY[locale];
  const start = Date.parse(props.startsAt);
  const end = Date.parse(props.endsAt);
  const [offset] = useState(() => Date.parse(props.serverNow) - Date.now());
  const [now, setNow] = useState(() => Date.parse(props.serverNow));
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now() + offset), 1000);
    return () => clearInterval(id);
  }, [offset]);
  const phase = useMemo(() => phaseAt(now, start, end, props.initialPhase), [now, start, end, props.initialPhase]);

  const [useKnown, setUseKnown] = useState(known !== null);
  const [form, setForm] = useState({ firstName: "", phone: "", followup: false });
  const [problems, setProblems] = useState<Problem[]>([]);
  const [sending, setSending] = useState(false);
  const [inside, setInside] = useState<string | null>(null);

  const enter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!useKnown) {
      const local: Problem[] = [];
      if (form.firstName.trim().length < 2) local.push("firstName");
      if (form.phone.replace(/\D/g, "").length < 10) local.push("phone");
      setProblems(local);
      if (local.length > 0) return;
    }
    setSending(true);
    const attribution = readAttribution() ?? sanitizeAttribution(attributionFromSearch(window.location.search));
    const res = await fetch(`/webinar/${slug}/sala/entrar`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(useKnown ? { known: true, ...(pass ? { pass } : {}) } : { firstName: form.firstName, phone: form.phone }),
        locale,
        followupConsent: form.followup,
        consentVersion: FOLLOWUP_CONSENT.version,
        ...(attribution ? { attribution } : {}),
      }),
    }).catch(() => null);
    setSending(false);
    const body = res ? ((await res.json().catch(() => ({}))) as { firstName?: string; code?: string; problems?: string[] }) : null;
    if (res?.ok && body?.firstName) {
      setInside(body.firstName);
      return;
    }
    if (body?.code === "unknown") {
      setUseKnown(false);
      setProblems(["unknown"]);
      return;
    }
    const fromServer = (body?.problems ?? []).filter((p): p is Problem => p === "firstName" || p === "phone");
    setProblems(fromServer.length > 0 ? fromServer : ["failed"]);
  };

  const err = (p: "firstName" | "phone") => (problems.includes(p) ? <span className="mt-1 block text-[14px] font-medium text-red-700">{c.problems[p]}</span> : null);
  const calendar = `/webinar/${slug}/sala/calendario?lang=${locale}`;

  return (
    <section className="relative overflow-hidden bg-blue-900 text-white">
      <Container className="grid grid-cols-[minmax(0,1fr)] items-end gap-6 pt-10 sm:pt-14 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="pb-10 sm:pb-14">
          <p data-on-navy className="text-[13px] font-semibold uppercase tracking-[0.08em] text-amber-300">{c.eyebrow}</p>
          <h1 className="mt-2 font-display text-[30px] font-bold leading-[1.1] sm:text-[42px]">{title}</h1>
          <p className="mt-2 text-[16px] text-blue-100">
            {when} · {host}
          </p>

          <div className="mt-6 max-w-md" aria-live="polite">
            {phase === "cancelled" && <p className="rounded-3xl bg-white/10 p-5 text-[16px]" data-testid="room-cancelled">{c.cancelled}</p>}

            {phase === "ended" && (
              <div className="rounded-3xl bg-white/10 p-5" data-testid="room-ended">
                <p className="font-display text-[22px] font-bold">{c.endedTitle}</p>
                <Link data-on-navy href={`/webinar/${slug}`} className="mt-3 inline-flex min-h-11 items-center font-semibold text-amber-300 underline underline-offset-2">
                  {c.endedLink}
                </Link>
              </div>
            )}

            {phase === "early" && (
              <div className="rounded-3xl bg-white/10 p-5" data-testid="room-early">
                <p className="text-[14px] font-semibold text-blue-200">{c.startsIn}</p>
                <div className="mt-2">
                  <Countdown ms={start - now} locale={locale} />
                </div>
                <p className="mt-4 text-[15px] text-blue-100">{c.earlyTitle}</p>
                <a href={calendar} className="pressable mt-4 inline-flex h-12 items-center rounded-full bg-amber-400 px-6 text-[16px] font-semibold text-blue-900 hover:bg-amber-500" data-testid="room-calendar">
                  {c.addToCalendar}
                </a>
              </div>
            )}

            {(phase === "lobby" || phase === "live") && inside && (
              <div className="rounded-3xl bg-white/10 p-5" data-testid="room-inside">
                <p className="font-display text-[24px] font-bold">{c.lobbyTitle(inside)}</p>
                {phase === "lobby" ? (
                  <>
                    <p className="mt-2 text-[16px] text-blue-100">{c.lobbyBody(host)}</p>
                    <p className="mt-4 text-[14px] font-semibold text-blue-200">{c.startsIn}</p>
                    <div className="mt-2">
                      <Countdown ms={start - now} locale={locale} />
                    </div>
                  </>
                ) : (
                  <div data-testid="room-live">
                    <p className="mt-3 flex items-center gap-2 font-display text-[20px] font-bold text-red-300">
                      <span className="h-3 w-3 animate-pulse rounded-full bg-red-500 motion-reduce:animate-none" aria-hidden="true" />
                      {c.liveTitle}
                    </p>
                    <p className="mt-2 text-[16px] text-blue-100">{c.liveBody}</p>
                  </div>
                )}
              </div>
            )}

            {(phase === "lobby" || phase === "live") && !inside && (
              <form onSubmit={enter} noValidate className="space-y-4 rounded-3xl bg-white p-5 text-slate-900 shadow-[0_8px_24px_-14px_rgba(0,0,0,0.4)]" aria-labelledby="door-title" data-testid="room-door">
                <h2 id="door-title" className="font-display text-[22px] font-bold text-blue-900">
                  {c.title}
                </h2>
                {useKnown && known ? (
                  <>
                    <button type="submit" disabled={sending} className={BUTTON} data-testid="door-known">
                      {sending ? c.entering : c.known(known.firstName, known.masked)}
                    </button>
                    <button type="button" className="min-h-11 text-[14.5px] font-semibold text-blue-700 underline underline-offset-2" onClick={() => setUseKnown(false)} data-testid="door-not-you">
                      {c.notYou}
                    </button>
                  </>
                ) : (
                  <>
                    <p className="text-[14.5px] text-slate-600">{c.lead}</p>
                    {problems.includes("unknown") && <p className="text-[14.5px] font-medium text-red-700" role="alert">{c.unknown}</p>}
                    <label className="block">
                      <span className="mb-1 block text-[15px] font-semibold text-slate-800">{c.firstName}</span>
                      <input className={FIELD} autoComplete="given-name" value={form.firstName} maxLength={60} onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))} aria-invalid={problems.includes("firstName")} data-testid="door-first" />
                      {err("firstName")}
                    </label>
                    <label className="block">
                      <span className="mb-1 block text-[15px] font-semibold text-slate-800">{c.phone}</span>
                      <input className={FIELD} type="tel" inputMode="tel" autoComplete="tel" value={form.phone} maxLength={30} placeholder="(713) 555-0142" onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} aria-invalid={problems.includes("phone")} data-testid="door-phone" />
                      <span className="mt-1 block text-[13.5px] text-slate-500">{c.phoneHint}</span>
                      {err("phone")}
                    </label>
                  </>
                )}
                <label className="flex items-start gap-3 rounded-2xl bg-slate-50 px-4 py-3">
                  <input type="checkbox" checked={form.followup} onChange={(e) => setForm((f) => ({ ...f, followup: e.target.checked }))} className="mt-0.5 h-6 w-6 shrink-0 accent-blue-700" data-testid="door-followup" />
                  <span className="text-[14.5px] leading-snug text-slate-800">{c.followup}</span>
                </label>
                {!(useKnown && known) && (
                  <button type="submit" disabled={sending} className={BUTTON} data-testid="door-enter">
                    {sending ? c.entering : c.enter}
                  </button>
                )}
                {problems.includes("failed") && (
                  <p className="text-[14.5px] font-medium text-red-700" role="alert">
                    {c.failed}
                  </p>
                )}
                <p className="text-[13px] text-slate-500">
                  <Link href="/privacidad" className="underline underline-offset-2">
                    {c.privacy}
                  </Link>
                </p>
                {demo && <p className="rounded-2xl bg-amber-50 px-3 py-2 text-[13.5px] text-blue-900">{locale === "es" ? "Demostración: no se guarda nada." : "Demo: nothing is stored."}</p>}
              </form>
            )}
          </div>
        </div>
        <AltiWaveLoop height={300} heightClassName="h-56 lg:h-80" decorative priority className="mx-auto hidden self-end sm:block" />
      </Container>
    </section>
  );
}
