import type { ChannelAvailability } from "../autopilot/types";
import type { PlannedReminder } from "./reminders";
import type { Registration } from "./types";

// The class reminders on WhatsApp THROUGH HIGHLEVEL (docs/HIGHLEVEL.md §6).
// Credalti's WhatsApp number is connected inside the HighLevel sub-account,
// and the team already sends from there, so the app does not talk to Meta for
// these: it decides everything (who ticked the box, which reminder is due,
// quiet hours, STOP, each one once) and hands the one message to a HighLevel
// workflow, whose "Inbound Webhook" trigger receives it and whose WhatsApp
// action sends the approved template to the contact.
//
//   app (cron, every 10 min) ──POST one reminder──▶ HighLevel Inbound Webhook
//                                                     → find or create the contact by phone
//                                                     → send the WhatsApp template named in `template`
//
// A STOP / BAJA answered on WhatsApp lands in HighLevel, so a second workflow
// hands it back (POST /api/webhooks/highlevel/optout) and the app stops the
// reminders for that number.
//
// When HIGHLEVEL_WHATSAPP_WEBHOOK_URL is set this route is used for the class
// reminders, even if Meta's own keys are set too. Email is still the fallback
// when WhatsApp cannot carry a reminder. Never SMS.
//
// UNVERIFIED (to check on the first test with a made-up contact): the exact
// names HighLevel gives the webhook's fields in its merge-field picker
// (usually {{inboundWebhookRequest.<key>}}), and that its WhatsApp action can
// fill a template's variables from them. The keys below are flat on purpose,
// so they are easy to pick.

export interface HighLevelReminderPayload {
  event: "webinar_reminder";
  /** The same reminder never goes twice: HighLevel may ignore a key it has seen. */
  dedupeKey: string;
  kind: PlannedReminder["kind"];
  /** The WhatsApp template's name, as approved; the workflow has one branch per name. */
  template: string;
  /** The template's language in HighLevel/Meta: en or es. */
  language: "en" | "es";
  /** "template" outside the 24-hour window; "text" inside it (the workflow may still send the template). */
  mode: "text" | "template";
  phone: string;
  firstName: string;
  /** The template's variables {{1}}…{{4}} (empty when the template has fewer). */
  var1: string;
  var2: string;
  var3: string;
  var4: string;
  /** The words as the person reads them, for a plain message inside the window. */
  message: string;
}

/** The workflow's Inbound Webhook URL (https only), or null: then the class reminders use Meta directly, or email. */
export function highLevelWhatsAppUrl(env: Record<string, string | undefined> = process.env): string | null {
  const url = (env.HIGHLEVEL_WHATSAPP_WEBHOOK_URL ?? "").trim();
  if (!/^https:\/\/[^\s]+$/.test(url)) return null;
  try {
    const parsed = new URL(url);
    return parsed.username || parsed.password || parsed.hash || parsed.pathname === "/" ? null : url;
  } catch { return null; }
}

/** The channels for the class reminders: WhatsApp is open when either HighLevel or Meta can carry it. */
export function reminderChannels(base: ChannelAvailability, env: Record<string, string | undefined> = process.env): ChannelAvailability {
  if (!env.HIGHLEVEL_WHATSAPP_WEBHOOK_URL?.trim()) return base;
  // Do not silently switch numbers or enable WhatsApp with no STOP return path.
  return { ...base, whatsapp: !!highLevelWhatsAppUrl(env) && !!env.HIGHLEVEL_WEBHOOK_SECRET?.trim() };
}

export function highLevelReminderPayload(registration: Pick<Registration, "phone" | "firstName">, message: PlannedReminder): HighLevelReminderPayload {
  const p = (i: number) => (message.params[i] ?? "").trim();
  return {
    event: "webinar_reminder",
    dedupeKey: message.dedupeKey,
    kind: message.kind,
    template: message.template.name,
    language: message.locale,
    mode: message.mode === "text" ? "text" : "template",
    phone: registration.phone,
    firstName: registration.firstName.trim().split(/\s+/)[0] ?? "",
    var1: p(0),
    var2: p(1),
    var3: p(2),
    var4: p(3),
    message: message.body,
  };
}

export type HighLevelPost = (url: string, payload: HighLevelReminderPayload) => Promise<{ ok: boolean; error?: string }>;

/** POST the reminder. A 2xx means HighLevel took it, not that WhatsApp delivered it (HighLevel's conversation shows that). */
export const postToHighLevel: HighLevelPost = async (url, payload) => {
  try {
    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
    });
    return res.ok ? { ok: true } : { ok: false, error: `HTTP ${res.status}` };
  } catch (error) {
    return { ok: false, error: (error as Error).name || "network error" };
  }
};

// ── STOP / BAJA, handed back by HighLevel ────────────────────────────────

/**
 * What a HighLevel workflow sends when a contact answers on WhatsApp:
 * { "phone": "{{contact.phone}}", "message": "{{message.body}}" }. Only a
 * message that IS a keyword counts (autopilot/optout.ts: "STOP", "BAJA",
 * "ALTA"…), so "stop by tomorrow" changes nothing. Anything else in the body
 * is ignored and never stored.
 */
export function parseHighLevelOptMessage(
  body: unknown,
  parseKeyword: (text: string) => { kind: "opt_out" | "opt_in"; keyword: string } | null,
  normalizePhone: (value: string) => string | null,
): { ok: true; phone: string; kind: "opt_out" | "opt_in"; keyword: string } | { ok: false; why: "bad_body" | "bad_phone" | "not_a_keyword" } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, why: "bad_body" };
  const b = body as Record<string, unknown>;
  const phone = typeof b.phone === "string" ? normalizePhone(b.phone) : null;
  if (!phone) return { ok: false, why: "bad_phone" };
  const message = typeof b.message === "string" ? b.message.slice(0, 200) : "";
  const opt = parseKeyword(message);
  if (!opt) return { ok: false, why: "not_a_keyword" };
  return { ok: true, phone, ...opt };
}
