"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AltiWaveLoop } from "@/components/Character";
import { attributionFromSearch, readAttribution, sanitizeAttribution } from "@/lib/ads/capture";
import { FOLLOWUP_CONSENT, LOBBY_OPENS_MINUTES, type DoorPhase } from "@/lib/webinars/room/door";
import { DOOR_COPY } from "@/lib/webinars/room/doorCopy";

// The door and the waiting room of a live class (/webinar/<slug>/sala),
// drawn as mockup 2 ("Reminders and countdown, phone"): a full navy screen,
// Alti waving beside Itzel, the clock in three boxes, the safety note, and
// the pulsing gold "Turn on sound and wait here". At the start it becomes
// "You're in" with Alti's thumbs-up and "Open the class". The door itself
// (first name and phone, the owner's one-link decision) uses the same look.
// The phase follows the server's clock, so a phone with the wrong time
// still opens the door when it should.

const NAVY = "#12213A";
const FIELD = "h-12 w-full rounded-2xl border border-white/15 bg-white/[0.08] px-4 text-[16px] text-white outline-none placeholder:text-[#9AA9BE] focus:border-[#EFB537]";
const GOLD_BUTTON = "flex min-h-14 w-full items-center justify-center rounded-full border-0 bg-[#EFB537] px-4 py-4 text-[16px] font-semibold text-[#12213A] disabled:opacity-60";
const MASK = { WebkitMaskImage: "linear-gradient(to bottom,#000 72%,transparent 98%)", maskImage: "linear-gradient(to bottom,#000 72%,transparent 98%)" } as const;

type Problem = "firstName" | "phone" | "unknown" | "failed";

function phaseAt(t: number, start: number, end: number, initial: DoorPhase): DoorPhase {
  if (initial === "cancelled" || initial === "not_room") return initial;
  if (t >= end) return "ended";
  if (t >= start) return "live";
  if (t >= start - LOBBY_OPENS_MINUTES * 60_000) return "lobby";
  return "early";
}

/** Alti (the real waving loop) beside Itzel, in proportion, fading into the navy as in the mockup. */
export function AltiAndItzel({ locale, size = 236 }: { locale: "en" | "es"; size?: number }) {
  const w = Math.round((size * 260) / 236);
  return (
    <div className="relative shrink-0" style={{ width: w, height: size }}>
      <div aria-hidden="true" className="absolute inset-0" style={{ background: "radial-gradient(closest-side,rgba(244,200,98,0.22),rgba(154,169,190,0.16) 55%,transparent 100%)" }} />
      <div className="absolute" style={{ left: 4, top: Math.round(size * 0.042), ...MASK, filter: "drop-shadow(0 12px 16px rgba(0,0,0,0.4))" }}>
        <AltiWaveLoop height={Math.round(size * 0.958)} priority />
      </div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/brand/team/itzel-cutout@1x.webp"
        srcSet="/brand/team/itzel-cutout@1x.webp 1x, /brand/team/itzel-cutout@2x.webp 2x"
        width={Math.round((size * 584) / 1000)}
        height={size}
        alt={locale === "es" ? "Itzel, del equipo de Credalti" : "Itzel, Credalti team"}
        className="absolute right-0 top-0 h-auto"
        style={{ width: Math.round((size * 584) / 1000), ...MASK, filter: "drop-shadow(0 0 1px rgba(255,255,255,0.35))" }}
        draggable={false}
      />
    </div>
  );
}

function Clock({ ms, locale }: { ms: number; locale: "en" | "es" }) {
  const c = DOOR_COPY[locale];
  const s = Math.max(0, Math.floor(ms / 1000));
  const pad = (n: number) => String(n).padStart(2, "0");
  const days = Math.floor(s / 86400);
  const boxes = days > 0
    ? [{ v: pad(days), l: c.daysLong }, { v: pad(Math.floor((s % 86400) / 3600)), l: c.hoursLong }, { v: pad(Math.floor((s % 3600) / 60)), l: c.minutes }]
    : [{ v: pad(Math.floor(s / 3600)), l: c.hoursLong }, { v: pad(Math.floor((s % 3600) / 60)), l: c.minutes }, { v: pad(s % 60), l: c.seconds }];
  return (
    <div className="flex gap-2" data-testid="room-countdown" role="timer">
      {boxes.map((b) => (
        <div key={b.l} className="min-w-[58px] rounded-2xl border border-white/[0.14] bg-white/[0.08] px-3.5 py-2.5">
          <div className="font-display text-[30px] font-semibold tabular-nums">{b.v}</div>
          <div className="text-[11px] text-[#C3CDDB]">{b.l}</div>
        </div>
      ))}
    </div>
  );
}

export default function RoomDoor(props: {
  slug: string;
  locale: "en" | "es";
  title: string;
  host: string;
  when: string;
  time: string;
  startsAt: string;
  endsAt: string;
  serverNow: string;
  initialPhase: DoorPhase;
  known: { firstName: string; masked: string } | null;
  pass: string | null;
  demo: boolean;
  /** The class itself, shown after "Open the class". */
  renderClass?: (firstName: string) => React.ReactNode;
}) {
  const { slug, title, host, known, pass, demo } = props;
  const [locale, setLocale] = useState(props.locale);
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
  const [sound, setSound] = useState(false);
  const [open, setOpen] = useState(false);

  // A tap unlocks sound on phones that keep pages silent until the person touches them.
  const turnOnSound = () => {
    try {
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctx) void new Ctx().resume();
    } catch {
      /* the class still plays; the person can tap the video */
    }
    setSound(true);
  };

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

  if (open && inside && props.renderClass) return <>{props.renderClass(inside)}</>;

  const err = (p: "firstName" | "phone") => (problems.includes(p) ? <span className="mt-1 block text-left text-[13.5px] font-medium text-[#FFB4B4]">{c.problems[p]}</span> : null);
  const calendar = `/webinar/${slug}/sala/calendario?lang=${locale}`;
  const youreIn = phase === "live" && inside !== null;

  return (
    <div className="flex min-h-[100dvh] flex-col text-white" style={{ background: NAVY }} data-testid="room-screen">
      <nav className="flex items-center gap-1.5 bg-[#0E1A2E] px-3.5 py-3" aria-label={c.eyebrow}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo/credalti-logo-white.svg" alt="Credalti" className="h-5 w-auto" />
        <span className="ml-auto flex items-center gap-2 text-[11px] font-semibold tracking-[0.14em] text-[#C3CDDB]">
          {phase === "live" && <span className="h-2 w-2 rounded-full bg-[#E5484D]" aria-hidden="true" />}
          {phase === "live" ? c.live : c.eyebrow.toUpperCase()}
        </span>
        <button
          type="button"
          onClick={() => setLocale(locale === "es" ? "en" : "es")}
          aria-label={locale === "es" ? "English" : "Español"}
          className="ml-2 min-h-9 rounded-full border border-white/20 bg-transparent px-2.5 py-2 text-[12px] font-semibold text-white"
          data-testid="room-lang"
        >
          {locale === "es" ? "EN" : "ES"}
        </button>
      </nav>

      {youreIn ? (
        <section className="room-rise mx-auto flex w-full max-w-[420px] flex-1 flex-col items-center justify-center gap-4 px-6 py-7 text-center" data-testid="room-live">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/characters/alti_thumbsup@1x.webp" srcSet="/brand/characters/alti_thumbsup@1x.webp 1x, /brand/characters/alti_thumbsup@2x.webp 2x" alt={locale === "es" ? "Alti, asistente con IA, pulgar arriba" : "Alti, AI assistant, thumbs up"} className="h-60 w-auto" />
          <span className="flex items-center gap-2 text-[12px] font-semibold tracking-[0.14em]">
            <span className="h-2 w-2 rounded-full bg-[#E5484D]" aria-hidden="true" />
            {c.live}
          </span>
          <h1 className="m-0 font-display text-[30px] font-bold tracking-[-0.01em]">{c.in}</h1>
          <p className="m-0 leading-normal text-[#C3CDDB]">{c.tap}</p>
          <button type="button" onClick={() => { turnOnSound(); setOpen(true); }} className={GOLD_BUTTON} data-testid="room-open">
            {c.open}
          </button>
        </section>
      ) : (
        <section
          className="mx-auto flex w-full max-w-[420px] flex-1 flex-col items-center gap-3.5 px-5 pb-6 pt-[18px] text-center"
          style={{ background: "radial-gradient(420px 360px at 50% 30%,#2E3C52 0%,#12213A 70%)" }}
        >
          <AltiAndItzel locale={locale} />
          <span className="text-[11px] font-semibold tracking-[0.12em] text-[#9AA9BE]">
            ALTI · {c.ai} · {host.split(/\s+/)[0]?.toUpperCase()} · {c.team}
          </span>
          <h1 className="m-0 font-display text-[24px] font-bold leading-[1.15] tracking-[-0.01em]">{title}</h1>
          <p className="m-0 text-[13px] text-[#C3CDDB]">{props.when}</p>

          {phase === "cancelled" && <p className="w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] p-4 text-[15px]" data-testid="room-cancelled">{c.cancelled}</p>}

          {phase === "ended" && (
            <div className="w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] p-4" data-testid="room-ended">
              <p className="font-display text-[20px] font-bold">{c.endedTitle}</p>
              <Link data-on-navy href={`/webinar/${slug}`} className="mt-2 inline-flex min-h-11 items-center font-semibold text-[#EFB537] underline underline-offset-2">
                {c.endedLink}
              </Link>
            </div>
          )}

          {phase === "early" && (
            <div className="flex w-full flex-col items-center gap-3.5" data-testid="room-early">
              <Clock ms={start - now} locale={locale} />
              <div className="w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3 py-2.5 text-left text-[13px] leading-[1.45] text-[#DFE5EE]">{c.earlyTitle}</div>
              <a href={calendar} className={`room-pulse ${GOLD_BUTTON}`} data-testid="room-calendar">
                {c.addToCalendar}
              </a>
              <span className="text-[12px] text-[#C3CDDB]">{c.auto(props.time)}</span>
            </div>
          )}

          {(phase === "lobby" || phase === "live") && inside && (
            <div className="flex w-full flex-col items-center gap-3.5" data-testid="room-inside">
              <p className="m-0 font-display text-[18px] font-semibold">{c.lobbyTitle(inside)}</p>
              <Clock ms={start - now} locale={locale} />
              <div className="w-full rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3 py-2.5 text-left text-[13px] leading-[1.45] text-[#DFE5EE]">{c.safe}</div>
              <button type="button" onClick={turnOnSound} className={`${sound ? "" : "room-pulse"} ${GOLD_BUTTON}`} aria-pressed={sound} data-testid="room-sound">
                {sound ? c.soundOn : c.sound}
              </button>
              <span className="text-[12px] text-[#C3CDDB]">{c.auto(props.time)}</span>
            </div>
          )}

          {(phase === "lobby" || phase === "live") && !inside && (
            <form onSubmit={enter} noValidate className="flex w-full flex-col gap-3 text-left" aria-labelledby="door-title" data-testid="room-door">
              {phase === "lobby" && (
                <div className="flex justify-center">
                  <Clock ms={start - now} locale={locale} />
                </div>
              )}
              <h2 id="door-title" className="m-0 text-center font-display text-[18px] font-semibold">
                {c.title}
              </h2>
              {useKnown && known ? (
                <>
                  <button type="submit" disabled={sending} className={`room-pulse ${GOLD_BUTTON}`} data-testid="door-known">
                    {sending ? c.entering : c.known(known.firstName, known.masked)}
                  </button>
                  <button type="button" className="min-h-11 text-center text-[14px] font-semibold text-[#C3CDDB] underline underline-offset-2" onClick={() => setUseKnown(false)} data-testid="door-not-you">
                    {c.notYou}
                  </button>
                </>
              ) : (
                <>
                  <p className="m-0 text-center text-[13px] text-[#C3CDDB]">{c.lead}</p>
                  {problems.includes("unknown") && <p className="m-0 text-[13.5px] font-medium text-[#FFB4B4]" role="alert">{c.unknown}</p>}
                  <label className="block">
                    <span className="mb-1 block text-[13px] font-semibold text-[#DFE5EE]">{c.firstName}</span>
                    <input className={FIELD} autoComplete="given-name" value={form.firstName} maxLength={60} onChange={(e) => setForm((f) => ({ ...f, firstName: e.target.value }))} aria-invalid={problems.includes("firstName")} data-testid="door-first" />
                    {err("firstName")}
                  </label>
                  <label className="block">
                    <span className="mb-1 block text-[13px] font-semibold text-[#DFE5EE]">{c.phone}</span>
                    <input className={FIELD} type="tel" inputMode="tel" autoComplete="tel" value={form.phone} maxLength={30} placeholder="(713) 555-0142" onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))} aria-invalid={problems.includes("phone")} data-testid="door-phone" />
                    <span className="mt-1 block text-[12px] leading-snug text-[#9AA9BE]">{c.phoneHint}</span>
                    {err("phone")}
                  </label>
                </>
              )}
              <label className="flex items-start gap-3 rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3 py-2.5">
                <input type="checkbox" checked={form.followup} onChange={(e) => setForm((f) => ({ ...f, followup: e.target.checked }))} className="mt-0.5 h-5 w-5 shrink-0 accent-[#EFB537]" data-testid="door-followup" />
                <span className="text-[13px] leading-[1.45] text-[#DFE5EE]">{c.followup}</span>
              </label>
              <div className="rounded-2xl border border-white/[0.12] bg-white/[0.06] px-3 py-2.5 text-[13px] leading-[1.45] text-[#DFE5EE]">{c.safe}</div>
              {!(useKnown && known) && (
                <button type="submit" disabled={sending} className={`room-pulse ${GOLD_BUTTON}`} data-testid="door-enter">
                  {sending ? c.entering : c.enter}
                </button>
              )}
              {problems.includes("failed") && (
                <p className="m-0 text-[13.5px] font-medium text-[#FFB4B4]" role="alert">
                  {c.failed}
                </p>
              )}
              <p className="m-0 text-center text-[12px] text-[#9AA9BE]">
                <Link href="/privacidad" className="text-[#C3CDDB] underline underline-offset-2">
                  {c.privacy}
                </Link>
              </p>
              {demo && <p className="m-0 rounded-2xl bg-white/[0.06] px-3 py-2 text-center text-[12px] text-[#C3CDDB]">{locale === "es" ? "Demostración: no se guarda nada." : "Demo: nothing is stored."}</p>}
            </form>
          )}
        </section>
      )}
    </div>
  );
}
