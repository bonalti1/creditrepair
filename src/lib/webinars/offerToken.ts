import { createHmac } from "crypto";
import { safeEqual } from "../security/signatures";
import type { KnownRegistrant } from "./offer";
import { REGISTRANT_COOKIE_DAYS } from "./offer";
import type { Served } from "./types";

// Who registered, without their name or number in any link (docs/WEBINARS.md,
// «The Fix my credit button»). Server only.
//
// The token is the registration's id and an HMAC of it (UNSUBSCRIBE_SECRET,
// the secret the reminders' email links already need, under its own prefix so
// one token can never stand for the other). It rides in an httpOnly cookie set
// when the person registers or taps «Fix my credit», and in the reminders' link
// to the class page (?r=), so the phone that opens the WhatsApp reminder is
// known too. It opens nothing but a prefilled /live form: the page shows a
// first name and the last 4 digits; the number and the email stay on the server.
//
// In the demo (no database) the token carries the sample's details themselves,
// signed with a fixed demo key, and is accepted only when there is no database.

const PREFIX = "credalti-webinar-registrant:v1:";
const DEMO_KEY = "credalti-demo-registrant-not-a-secret";
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function registrantSecret(env: Record<string, string | undefined> = process.env): string | null {
  const s = env.UNSUBSCRIBE_SECRET?.trim();
  return s ? s : null;
}

const sign = (text: string, key: string) => createHmac("sha256", key).update(PREFIX + text, "utf8").digest("base64url").slice(0, 32);

export function registrantToken(registrationId: string, secret: string): string {
  return `${registrationId}.${sign(registrationId, secret)}`;
}

/** The registration's id, or null when the token is not ours. */
export function verifyRegistrantToken(token: string | null | undefined, secret: string | null): string | null {
  if (!secret || typeof token !== "string" || token.length > 120) return null;
  const [id, mac, ...rest] = token.split(".");
  if (rest.length || !id || !mac || !ID.test(id)) return null;
  return safeEqual(mac, sign(id, secret)) ? id : null;
}

// ── The demo ─────────────────────────────────────────────────────────────

export type DemoRegistrant = KnownRegistrant & { served: Served };

export function demoRegistrantToken(r: DemoRegistrant): string {
  const body = Buffer.from(JSON.stringify(r), "utf8").toString("base64url");
  return `d.${body}.${sign(body, DEMO_KEY)}`;
}

export function readDemoRegistrantToken(token: string | null | undefined): DemoRegistrant | null {
  if (typeof token !== "string" || token.length > 600) return null;
  const [d, body, mac, ...rest] = token.split(".");
  if (d !== "d" || !body || !mac || rest.length || !safeEqual(mac, sign(body, DEMO_KEY))) return null;
  try {
    const r = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<DemoRegistrant>;
    if (typeof r.firstName !== "string" || typeof r.phoneLast4 !== "string" || typeof r.state !== "string") return null;
    return {
      firstName: r.firstName.slice(0, 40),
      phoneLast4: r.phoneLast4.replace(/\D/g, "").slice(-4),
      hasEmail: Boolean(r.hasEmail),
      state: r.state.slice(0, 2).toUpperCase(),
      locale: r.locale === "es" ? "es" : "en",
      goal: r.goal === "mortgage" || r.goal === "auto" || r.goal === "card" ? r.goal : "general",
      served: r.served === "out_of_state" ? "out_of_state" : "texas",
    };
  } catch {
    return null;
  }
}

/** The cookie: httpOnly (no script reads it), first-party, 30 days. */
export function registrantCookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: "lax" as const, secure, path: "/", maxAge: REGISTRANT_COOKIE_DAYS * 24 * 3600 };
}
