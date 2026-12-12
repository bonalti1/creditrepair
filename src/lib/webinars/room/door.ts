import { createHmac } from "crypto";
import { z } from "zod";
import { containsTaxpayerNumber } from "../../aftercare/itin";
import { sha256Hex } from "../../agreement/sha256";
import { BRAND } from "../../brand";
import { safeEqual } from "../../security/signatures";
import { cleanPersonName, normalizePhone } from "../../staff/team";
import { endsAt } from "../time";
import type { Webinar } from "../types";

// The door of a live class (docs/WEBINAR-PLAN.md §5, step 1). The owner's
// decision: ONE link per class, /webinar/<slug>/sala, that anyone can be
// sent; to enter, a person types a first name and a phone number.
//
//   - The phone is how they get in, not a consent to messages. Follow-ups go
//     only to someone who ticks the door's own unticked box (FOLLOWUP_CONSENT),
//     recorded with its version and the hash of its words.
//   - No code is texted to check the number.
//   - A registrant's reminder link carries a signed pass (?r=) that names the
//     registration, never the phone: the door shows "Continue as Rosa
//     (•••• 0142)", so a forwarded link never shows a stranger the number.
//   - The device remembers them (a signed, http-only cookie) for rejoining.
//   - A phone that matches a registration means "registered and came";
//     any other phone is a new walk-in for the team.
//
// Pure: no database and no network. The server side is ../roomServer.ts.

/** The lobby (and the door) opens this long before the start. */
export const LOBBY_OPENS_MINUTES = 30;
/** Live-room classes default to 60 minutes. */
export const LIVE_ROOM_DEFAULT_MINUTES = 60;

export type DoorPhase = "not_room" | "cancelled" | "early" | "lobby" | "live" | "ended";

export function doorPhase(webinar: Pick<Webinar, "status" | "startsAt" | "durationMinutes" | "liveRoom">, now: Date): DoorPhase {
  if (!webinar.liveRoom || webinar.status === "draft") return "not_room";
  if (webinar.status === "cancelled") return "cancelled";
  const t = now.getTime();
  const start = Date.parse(webinar.startsAt);
  if (t >= Date.parse(endsAt(webinar))) return "ended";
  if (t >= start) return "live";
  if (t >= start - LOBBY_OPENS_MINUTES * 60_000) return "lobby";
  return "early";
}

/** Whether the door lets people in now. */
export const doorOpen = (phase: DoorPhase): boolean => phase === "lobby" || phase === "live";

// ── What the door asks ──

export const entryBodySchema = z
  .object({
    firstName: z.string().max(80).optional(),
    phone: z.string().max(30).optional(),
    /** "Continue as Rosa": use the person the reminder link or this device already knows. */
    known: z.boolean().optional(),
    /** The ?r= pass of a reminder link, when they came from one. */
    pass: z.string().max(200).optional(),
    locale: z.enum(["en", "es"]),
    followupConsent: z.boolean(),
    consentVersion: z.string().max(40),
    attribution: z.unknown().optional(),
  })
  .strict();

export type EntryBody = z.infer<typeof entryBodySchema>;
export type EntryProblem = "firstName" | "phone";

/** A typed first name and phone, tidied, or what to fix. */
export function cleanEntry(firstName: string | undefined, phone: string | undefined): { ok: true; firstName: string; phone: string } | { ok: false; problems: EntryProblem[] } {
  const problems: EntryProblem[] = [];
  const raw = (firstName ?? "").trim();
  // A first name only; nothing that looks like a number someone should not type here.
  const name = raw && !/\d/.test(raw) && !containsTaxpayerNumber(raw) ? cleanPersonName(raw.split(/\s+/)[0] ?? "", 60) : null;
  if (!name) problems.push("firstName");
  const e164 = normalizePhone(phone ?? "");
  if (!e164) problems.push("phone");
  return problems.length > 0 ? { ok: false, problems } : { ok: true, firstName: name!, phone: e164! };
}

/** "•••• 0142": all the door ever shows of a number it already knows. */
export function maskPhone(e164: string): string {
  const digits = e164.replace(/\D/g, "");
  return digits.length >= 4 ? `•••• ${digits.slice(-4)}` : "••••";
}

// ── The two unticked boxes ──

/** On the door: follow-ups after the class, by WhatsApp only (never by text: carriers filter credit-repair texts). */
export const FOLLOWUP_CONSENT = {
  version: "room-followup-v1",
  en: `Send me the slides and follow-ups about this class by WhatsApp (up to 3 messages). Reply STOP to stop.`,
  es: `Mándenme las diapositivas y seguimientos de esta clase por WhatsApp (hasta 3 mensajes). Responde BAJA para no recibir más.`,
} as const;

/**
 * Text messages are OFF (owner's decision, December 2026): the class
 * reminders go on WhatsApp through HighLevel (webinars/highlevelWhatsApp.ts),
 * which the team already uses, because carriers' A2P review lists credit
 * repair as a rejected business type. The text box, its consent and the text
 * reminders (room/textReminders.ts) stay written but unused; turning this on
 * is a decision, not a code change alone (docs/WEBINAR-PLAN.md D-13).
 */
export const TEXT_REMINDERS_ON = false;

/** On the registration form of a live-room class: text reminders about the class only (room/textReminders.ts). */
export const TEXT_CONSENT = {
  version: "webinar-texts-v1",
  en: `Also text me about this class: a confirmation, 1 day and 1 hour before, when we go live, and the replay. Up to 5 texts. Message and data rates may apply. Reply STOP to stop.`,
  es: `También mándenme mensajes de texto sobre esta clase: una confirmación, 1 día y 1 hora antes, cuando empecemos y la repetición. Hasta 5 mensajes. Pueden aplicar cargos de mensajes y datos. Responde BAJA para no recibir más.`,
} as const;

export function consentHash(copy: { version: string; en: string; es: string }, locale: "en" | "es"): string {
  return sha256Hex(`${copy.version}\n${copy[locale]}`);
}

// ── The signed pass (reminder link and this device) ──

/** "reg": from a registrant's reminder link. "entry": this device entered before. */
export type PassKind = "reg" | "entry";

const PASS_PREFIX = "credalti-room-pass:v1:";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function passSignature(kind: PassKind, id: string, webinarId: string, secret: string): string {
  return createHmac("sha256", secret).update(`${PASS_PREFIX}${kind}:${webinarId}:${id}`, "utf8").digest("base64url").slice(0, 32);
}

/** A pass for one person in ONE class: it opens nothing else, and holds no phone or name. */
export function makePass(kind: PassKind, id: string, webinarId: string, secret: string): string {
  return `${kind}.${id}.${passSignature(kind, id, webinarId, secret)}`;
}

export function readPass(value: string | null | undefined, webinarId: string, secret: string | undefined): { kind: PassKind; id: string } | null {
  if (!secret || typeof value !== "string") return null;
  const [kind, id, sig, ...rest] = value.split(".");
  if (rest.length > 0 || (kind !== "reg" && kind !== "entry") || !id || !UUID.test(id) || !sig) return null;
  return safeEqual(sig, passSignature(kind, id, webinarId, secret)) ? { kind, id } : null;
}

/** The device's cookie: http-only, only sent to this class's room, kept a day past the class. */
export const ROOM_COOKIE = "credalti_sala";
export function roomCookie(webinar: Pick<Webinar, "slug" | "startsAt" | "durationMinutes">, value: string, now: Date, secure: boolean): { name: string; value: string; path: string; httpOnly: true; sameSite: "lax"; secure: boolean; maxAge: number } {
  const maxAge = Math.max(60, Math.round((Date.parse(endsAt(webinar)) + 24 * 3_600_000 - now.getTime()) / 1000));
  return { name: ROOM_COOKIE, value, path: `/webinar/${webinar.slug}/sala`, httpOnly: true, sameSite: "lax", secure, maxAge };
}

/** The class's one link; a registrant's reminders add their pass. */
export function roomUrl(base: string, slug: string, pass?: string | null): string {
  return `${base.replace(/\/+$/, "")}/webinar/${slug}/sala${pass ? `?r=${encodeURIComponent(pass)}` : ""}`;
}

// ── Add to calendar ──

const icsText = (s: string) => s.replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");

/** An .ics file for the class: the one link, no personal detail. */
export function icsFor(webinar: Pick<Webinar, "id" | "title" | "startsAt" | "durationMinutes">, link: string, locale: "en" | "es", now: Date): string {
  const title = webinar.title[locale] || webinar.title.en;
  const desc = locale === "es" ? `Clase en vivo de ${BRAND.name}. Entra aquí: ${link}` : `${BRAND.name} live class. Join here: ${link}`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:-//${BRAND.name}//Live class//EN`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${webinar.id}@credalti-live`,
    `DTSTAMP:${icsTime(now.toISOString())}`,
    `DTSTART:${icsTime(webinar.startsAt)}`,
    `DTEND:${icsTime(endsAt(webinar))}`,
    `SUMMARY:${icsText(title)}`,
    `DESCRIPTION:${icsText(desc)}`,
    `URL:${link}`,
    "BEGIN:VALARM",
    "TRIGGER:-PT15M",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsText(title)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}
