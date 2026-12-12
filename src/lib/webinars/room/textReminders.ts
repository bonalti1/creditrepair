import { isQuietHour } from "../../autopilot/clock";
import { BRAND } from "../../brand";
import { endsAt, TEXAS_TZ, WEBINAR_QUIET, webinarWhen } from "../time";
import type { Registration, Webinar } from "../types";
import { reminderWindow } from "../reminders";

// Text reminders (docs/WEBINAR-PLAN.md, step 1), ONLY for a registrant who
// ticked the separate, unticked "Text me reminders about this class" box. The
// owner's rule: someone who asked for the class may be texted about it; no
// cold texts and no texts to anyone who did not fill out the form.
//
//   - about the class they registered for, nothing else (no offers, no
//     results: carriers filter credit-repair texts);
//   - confirmation (with the class's link), 1 day, 1 hour, "we're live", the replay;
//   - never in quiet hours (9 p.m. to 8 a.m. Texas time); a reminder whose
//     window closes while it waits is dropped, never sent late;
//   - never after STOP (parseOptKeyword in ../../autopilot/optout.ts), each
//     one once (dedupe key), and only to the number on the registration.
//
// The sender is behind an interface (TextSender): HighLevel or a text provider
// (decision D-13). Tests use FakeTextSender, which sends nothing anywhere.

export const TEXT_KINDS = ["confirmation", "day", "hour", "live", "replay"] as const;
export type TextKind = (typeof TEXT_KINDS)[number];

export interface TextRegistration extends Pick<Registration, "id" | "phone" | "firstName" | "locale" | "createdAt"> {
  /** The separate text box. Never pre-ticked; false for everyone who did not tick it. */
  textConsent: boolean;
}

export interface TextContext {
  now: Date;
  /** Their number's newest keyword was STOP (or the registration was opted out). */
  optedOut: boolean;
  /** Text reminders already written for this registration. */
  written: ReadonlySet<TextKind>;
  /** The class's one link with this registrant's pass (room/door.ts roomUrl): the door shows "Continue as Rosa (•••• 0142)", never the phone. */
  personalLink: string;
}

export type NoText = "no_consent" | "opted_out" | "quiet_hours" | "nothing_due" | "already_sent" | "registered_after" | "no_replay_yet" | "not_published";

export interface PlannedText {
  dedupeKey: string;
  kind: TextKind;
  to: string;
  body: string;
}

const HOUR = 3_600_000;

export function textWindow(kind: TextKind, webinar: Pick<Webinar, "startsAt" | "durationMinutes">, registeredAt: string): { from: number; until: number } {
  if (kind === "confirmation") {
    const r = Date.parse(registeredAt);
    return { from: r, until: Math.min(r + 12 * HOUR, Date.parse(endsAt(webinar))) };
  }
  return reminderWindow(kind, webinar);
}

export function textDedupeKey(registrationId: string, kind: TextKind): string {
  return `webinar-text:${registrationId}:${kind}`;
}

const STOP_LINE = { en: "Reply STOP to stop.", es: "Responde BAJA para no recibir más." } as const;

export function textBody(kind: TextKind, webinar: Pick<Webinar, "title" | "startsAt">, firstName: string, locale: "en" | "es", link: string): string {
  const title = webinar.title[locale];
  const when = webinarWhen(webinar.startsAt, locale);
  const name = firstName.trim().split(/\s+/)[0] ?? "";
  const b = BRAND.name;
  const en: Record<TextKind, string> = {
    confirmation: `${b}: Hi ${name}, you're registered for "${title}", ${when}. Your link: ${link}`,
    day: `${b}: ${name}, your live class "${title}" is tomorrow, ${when}. Your link: ${link}`,
    hour: `${b}: ${name}, "${title}" starts in 1 hour. Turn on sound and join here: ${link}`,
    live: `${b}: We're live now: "${title}". Join here: ${link}`,
    replay: `${b}: Thanks for registering for "${title}". The slides and the guide are here: ${link}`,
  };
  const es: Record<TextKind, string> = {
    confirmation: `${b}: Hola ${name}, ya estás registrado(a) en «${title}», ${when}. Tu enlace: ${link}`,
    day: `${b}: ${name}, tu clase en vivo «${title}» es mañana, ${when}. Tu enlace: ${link}`,
    hour: `${b}: ${name}, «${title}» empieza en 1 hora. Activa el sonido y entra aquí: ${link}`,
    live: `${b}: Estamos en vivo: «${title}». Entra aquí: ${link}`,
    replay: `${b}: Gracias por registrarte en «${title}». Las diapositivas y la guía están aquí: ${link}`,
  };
  return `${(locale === "es" ? es : en)[kind]} ${STOP_LINE[locale]}`;
}

/** The text due now for this registration, or why none goes. */
export function planText(
  webinar: Pick<Webinar, "status" | "title" | "startsAt" | "durationMinutes" | "replayUrl">,
  reg: TextRegistration,
  ctx: TextContext,
): { ok: true; text: PlannedText } | { ok: false; why: NoText } {
  if (webinar.status !== "published") return { ok: false, why: "not_published" };
  if (!reg.textConsent) return { ok: false, why: "no_consent" };
  if (ctx.optedOut) return { ok: false, why: "opted_out" };
  const t = ctx.now.getTime();
  const kind = TEXT_KINDS.find((k) => {
    const w = textWindow(k, webinar, reg.createdAt);
    return t >= w.from && t < w.until && !ctx.written.has(k);
  });
  if (!kind) {
    const anyOpen = TEXT_KINDS.some((k) => {
      const w = textWindow(k, webinar, reg.createdAt);
      return t >= w.from && t < w.until;
    });
    return { ok: false, why: anyOpen ? "already_sent" : "nothing_due" };
  }
  // A reminder is only for people who registered before its window opened (the confirmation covers the rest).
  if (kind !== "confirmation" && Date.parse(reg.createdAt) >= textWindow(kind, webinar, reg.createdAt).from) return { ok: false, why: "registered_after" };
  if (kind === "replay" && !webinar.replayUrl) return { ok: false, why: "no_replay_yet" };
  if (isQuietHour(ctx.now, TEXAS_TZ, WEBINAR_QUIET)) return { ok: false, why: "quiet_hours" };
  return {
    ok: true,
    text: { dedupeKey: textDedupeKey(reg.id, kind), kind, to: reg.phone, body: textBody(kind, webinar, reg.firstName, reg.locale, kind === "replay" ? webinar.replayUrl! : ctx.personalLink) },
  };
}

// ── The sender ──

export interface TextSender {
  send(text: PlannedText): Promise<{ ok: true; id: string } | { ok: false; error: string }>;
}

/** Sends nothing: keeps what it was asked to send. For tests and the demo. */
export class FakeTextSender implements TextSender {
  readonly sent: PlannedText[] = [];
  async send(text: PlannedText) {
    this.sent.push(text);
    return { ok: true as const, id: `fake-${this.sent.length}` };
  }
}

/**
 * One run of the reminder job for one class: plans each registration's text,
 * claims its dedupe key BEFORE sending (so two runs never send twice), and
 * sends only to numbers that are on a registration with the text box ticked.
 */
export async function runTextReminders(
  webinar: Parameters<typeof planText>[0],
  registrations: readonly TextRegistration[],
  ctxFor: (reg: TextRegistration) => TextContext,
  claim: (dedupeKey: string) => Promise<boolean>,
  sender: TextSender,
): Promise<{ sent: number; skipped: Partial<Record<NoText | "claimed_elsewhere" | "send_failed", number>> }> {
  let sent = 0;
  const skipped: Partial<Record<NoText | "claimed_elsewhere" | "send_failed", number>> = {};
  const skip = (why: keyof typeof skipped) => (skipped[why] = (skipped[why] ?? 0) + 1);
  for (const reg of registrations) {
    const plan = planText(webinar, reg, ctxFor(reg));
    if (!plan.ok) {
      skip(plan.why);
      continue;
    }
    if (!(await claim(plan.text.dedupeKey))) {
      skip("claimed_elsewhere");
      continue;
    }
    const r = await sender.send(plan.text);
    if (r.ok) sent += 1;
    else skip("send_failed");
  }
  return { sent, skipped };
}
