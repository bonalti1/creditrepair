"use client";

import Link from "next/link";
import { useState } from "react";
import { attributionFromSearch, readAttribution, sanitizeAttribution } from "@/lib/ads/capture";
import { ALL_STATES, stateLaw, stateStatus } from "@/lib/compliance/states";
import { PAGE_COPY } from "@/lib/webinars/pageCopy";
import { REMINDERS_CONSENT, WEBINAR_PUBLIC_COPY } from "@/lib/webinars/publicCopy";
import { TEXT_CONSENT, TEXT_REMINDERS_ON } from "@/lib/webinars/room/door";

// The registration form of /webinar/<slug>, drawn as mockup 1: a white card
// with first name and mobile side by side, email, state and language, the
// biggest question, the two unticked boxes (WhatsApp or email; and, for a
// class in Credalti's room, texts), then "Save my seat". Afterwards, "You're
// in" with Alti celebrating and the calendar buttons. Georgia gets the
// restricted explanation and no button; any other state outside Texas may
// register to learn and is told so. An ad link's marketing tags travel with
// it (src/lib/ads/capture.ts, first touch).

const STATES = ["TX", ...ALL_STATES.filter((s) => s !== "TX")];
const FIELD = "min-h-12 w-full rounded-[14px] border border-[#DFE5EE] bg-[#F5F6F8] px-3.5 py-3 text-[16px] text-[#12213A] outline-none placeholder:text-[#9AA9BE] focus:border-[#EFB537]";
const LABEL = "flex flex-col gap-1.5 text-[13px] font-semibold text-[#12213A]";
const ERR = "text-[13px] font-medium text-[#B42318]";

type Problem = keyof (typeof WEBINAR_PUBLIC_COPY)["en"]["problems"];

export interface CalendarInfo {
  title: string;
  startsAt: string;
  endsAt: string;
  /** The link people use to watch (the room for a class in Credalti's room, else this page). */
  link: string;
  ics: string;
}

const gTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

export default function WebinarRegistration({ slug, locale, demo, liveRoom = false, calendar }: { slug: string; locale: "en" | "es"; demo: boolean; liveRoom?: boolean; calendar: CalendarInfo }) {
  // The text box shows only while texts are on (room/door.ts TEXT_REMINDERS_ON: off; reminders go on WhatsApp).
  const textBox = liveRoom && TEXT_REMINDERS_ON;
  const c = WEBINAR_PUBLIC_COPY[locale];
  const p = PAGE_COPY[locale];
  const [form, setForm] = useState({ firstName: "", phone: "", email: "", state: "TX", language: locale, question: "", consent: false, textConsent: false });
  const [problems, setProblems] = useState<Problem[]>([]);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<{ already: boolean; name: string; whatsapp: boolean; text: boolean } | null>(null);
  // The same rule as the server (webinars/register.ts servedFor): Georgia never; Texas served; others learn.
  const served = stateStatus(form.state) === "blocked" ? "refused" : form.state === "TX" ? "texas" : "out_of_state";
  const stateName = stateLaw(form.state)?.name ?? form.state;
  const set = (patch: Partial<typeof form>) => setForm((f) => ({ ...f, ...patch }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const local: Problem[] = [];
    if (form.firstName.trim().length < 1) local.push("firstName");
    if (form.phone.replace(/\D/g, "").length < 10) local.push("phone");
    if (form.email.trim() && !/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i.test(form.email.trim())) local.push("email");
    setProblems(local);
    if (local.length > 0 || served === "refused") return;
    setSending(true);
    const attribution = readAttribution() ?? sanitizeAttribution(attributionFromSearch(window.location.search));
    const res = await fetch("/api/webinars", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        slug,
        firstName: form.firstName,
        lastName: null,
        phone: form.phone,
        email: form.email || null,
        state: form.state,
        locale: form.language,
        question: form.question || null,
        remindersConsent: form.consent,
        consentVersion: REMINDERS_CONSENT.version,
        ...(textBox ? { textConsent: form.textConsent, textConsentVersion: TEXT_CONSENT.version } : {}),
        ...(attribution ? { attribution } : {}),
      }),
    }).catch(() => null);
    setSending(false);
    const body = res ? ((await res.json().catch(() => ({}))) as { already?: boolean; problems?: string[] }) : null;
    if (res?.ok) {
      setDone({ already: Boolean(body?.already), name: form.firstName.trim().split(/\s+/)[0] ?? "", whatsapp: form.consent, text: textBox && form.textConsent });
      return;
    }
    const fromServer = (body?.problems ?? []).filter((x): x is Problem => x in c.problems);
    setProblems(fromServer.length > 0 ? fromServer : ["server"]);
  };

  const card = "flex w-full flex-col gap-3.5 rounded-[28px] bg-white p-6 text-[#12213A] shadow-[0_30px_80px_-40px_rgba(18,33,58,0.35)] sm:p-8 lg:w-[480px] lg:shrink-0";

  if (done) {
    const via = demo || done.already ? null : [done.whatsapp ? p.viaWhatsApp : "", done.text ? p.viaText : ""].filter(Boolean).join(p.and) || null;
    const google = `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(calendar.title)}&dates=${gTime(calendar.startsAt)}/${gTime(calendar.endsAt)}&details=${encodeURIComponent(calendar.link)}`;
    const BTN = "flex min-h-12 flex-1 items-center justify-center rounded-full border border-[#DFE5EE] bg-[#F5F6F8] px-3 py-3 text-center text-[15px] font-semibold text-[#12213A] no-underline";
    return (
      <div className={`${card} room-rise`} role="status" data-testid="webinar-done">
        <div className="flex items-center gap-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/characters/alti_celebrate@1x.webp" srcSet="/brand/characters/alti_celebrate@1x.webp 1x, /brand/characters/alti_celebrate@2x.webp 2x" alt={locale === "es" ? "Alti celebrando" : "Alti celebrating"} className="h-[150px] w-auto" />
          <div>
            <h3 className="m-0 font-display text-[28px] font-bold leading-[1.15]">{done.already ? c.already : p.doneH(done.name)}</h3>
            <span className="text-[12px] font-semibold text-[#4D5F7A]">Alti · {p.ai2}</span>
          </div>
        </div>
        <p className="m-0 text-[15px] leading-[1.55] text-[#3A4A63]">{p.how(via, liveRoom)}</p>
        {served === "out_of_state" && <p className="m-0 text-[14px] text-[#3A4A63]">{c.outOfState(stateName)}</p>}
        <div className="flex gap-2.5">
          <a href={calendar.ics} className={BTN} data-testid="reg-calendar">
            {p.cal}
          </a>
          <a href={google} target="_blank" rel="noopener noreferrer" className={BTN} data-testid="reg-google">
            {p.google}
          </a>
        </div>
        {liveRoom && (
          <Link href={`/webinar/${slug}/sala`} className="self-start py-2 font-semibold text-[#12213A] underline underline-offset-2">
            {p.openRoom}
          </Link>
        )}
        {demo && <p className="m-0 rounded-2xl bg-[#FDF7E9] px-3 py-2 text-[13px] text-[#12213A]">{c.demo}</p>}
      </div>
    );
  }

  const err = (x: Problem) => (problems.includes(x) ? <span className={ERR}>{c.problems[x]}</span> : null);

  return (
    <form onSubmit={submit} noValidate className={card} aria-labelledby="register-title" data-testid="webinar-form-public">
      <h3 id="register-title" className="m-0 font-display text-[26px] font-bold tracking-[-0.01em]">
        {p.seatH}
      </h3>
      <div className="grid grid-cols-2 gap-3">
        <label className={LABEL}>
          {p.first}
          <input className={FIELD} autoComplete="given-name" value={form.firstName} maxLength={60} onChange={(e) => set({ firstName: e.target.value })} aria-invalid={problems.includes("firstName")} data-testid="reg-first" />
          {err("firstName")}
        </label>
        <label className={LABEL}>
          {p.phone}
          <input className={FIELD} type="tel" inputMode="tel" autoComplete="tel" value={form.phone} maxLength={30} onChange={(e) => set({ phone: e.target.value })} placeholder="(713) 555-0142" aria-invalid={problems.includes("phone")} data-testid="reg-phone" />
          {err("phone")}
        </label>
      </div>
      <label className={LABEL}>
        {p.email}
        <input className={FIELD} type="email" inputMode="email" autoComplete="email" value={form.email} maxLength={254} onChange={(e) => set({ email: e.target.value })} aria-invalid={problems.includes("email")} />
        {err("email")}
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={LABEL}>
          {p.state}
          <select className={FIELD} value={form.state} onChange={(e) => set({ state: e.target.value })} data-testid="reg-state">
            {STATES.map((s) => (
              <option key={s} value={s}>
                {stateLaw(s)?.name ?? s}
              </option>
            ))}
          </select>
        </label>
        <label className={LABEL}>
          {p.lang}
          <select className={FIELD} value={form.language} onChange={(e) => set({ language: e.target.value as "en" | "es" })} data-testid="reg-language">
            <option value="en">English</option>
            <option value="es">Español</option>
          </select>
        </label>
      </div>
      {served === "refused" && (
        <div className="rounded-2xl bg-[#F5F6F8] px-4 py-3" role="alert" data-testid="reg-georgia">
          <p className="m-0 text-[15px] font-semibold">{c.georgiaTitle}</p>
          <p className="m-0 mt-1 text-[14px] text-[#3A4A63]">{c.georgia}</p>
        </div>
      )}
      {served === "out_of_state" && (
        <p className="m-0 rounded-2xl bg-[#EEF1F6] px-4 py-3 text-[14px] leading-snug" data-testid="reg-out-of-state">
          {c.outOfState(stateName)}
        </p>
      )}
      <label className={LABEL}>
        {p.q}
        <input className={FIELD} value={form.question} maxLength={500} placeholder={p.qPh} onChange={(e) => set({ question: e.target.value })} aria-invalid={problems.includes("question")} />
        <span className="text-[12px] font-normal text-[#4D5F7A]">{p.qHint}</span>
        {err("question")}
      </label>
      <label className="flex items-start gap-2.5 text-[13px] leading-[1.45] text-[#2E3C52]">
        <input type="checkbox" checked={form.consent} onChange={(e) => set({ consent: e.target.checked })} className="m-0 h-5 w-5 shrink-0 accent-[#12213A]" data-testid="reg-consent" />
        {REMINDERS_CONSENT[locale]}
      </label>
      {textBox && (
        // A SEPARATE, unticked box: text reminders about this class only (room/door.ts TEXT_CONSENT).
        <label className="flex items-start gap-2.5 text-[13px] leading-[1.45] text-[#2E3C52]">
          <input type="checkbox" checked={form.textConsent} onChange={(e) => set({ textConsent: e.target.checked })} className="m-0 h-5 w-5 shrink-0 accent-[#12213A]" data-testid="reg-text-consent" />
          {TEXT_CONSENT[locale]}
        </label>
      )}
      {problems.includes("server") && (
        <p className={`m-0 ${ERR}`} role="alert">
          {c.problems.server}
        </p>
      )}
      <button type="submit" disabled={sending || served === "refused"} className="min-h-[54px] rounded-full border-0 bg-[#EFB537] p-4 text-[16px] font-semibold text-[#12213A] disabled:opacity-50" data-testid="reg-submit">
        {sending ? c.sending : p.seat}
      </button>
      <p className="m-0 text-[12px] text-[#4D5F7A]">
        <Link href="/privacidad" className="text-[#4D5F7A] underline underline-offset-2">
          {c.privacy}
        </Link>
      </p>
      {demo && <p className="m-0 rounded-2xl bg-[#FDF7E9] px-3 py-2 text-[13px]">{c.demo}</p>}
    </form>
  );
}
