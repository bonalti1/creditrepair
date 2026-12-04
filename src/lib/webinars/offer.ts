import type { RegistrantGoal, Served, Webinar, WebinarPhase, WebinarPlatform } from "./types";
import { PLATFORMS } from "./types";

// The webinar's «Fix my credit» button (docs/WEBINARS.md, «The Fix my credit
// button»). Pure and browser-safe: the links, the landing page's address, the
// host's switch, the counting rules and the demo's sample taps. The token that
// says who registered is signed on the server (offerToken.ts); the database
// side is offerServer.ts.
//
//   /webinar/<slug>            the button, while live and under the replay
//   /webinar/<slug>/empezar    the short link the moderator pastes in any chat
//                              (?p=facebook names the platform); both count the
//                              tap and land on /live, attributed to the webinar
//   /live?src=webinar&c=<tag>&w=<id>&p=<platform>&from=class&utm_…
//
// Nothing here carries a name, a phone or an email: the person is known by an
// httpOnly cookie (or a signed, opaque token in their reminder's link).

/** The short link's path. */
export const START_SEGMENT = "empezar";

/** Cookies: who registered (a signed token, httpOnly), and a random id that counts a browser's tap once (httpOnly). */
export const REGISTRANT_COOKIE = "credalti.webinar-reg";
export const VISITOR_COOKIE = "credalti.offer-visitor";
/** 30 days: long enough for the class, its replay and the follow-ups. */
export const REGISTRANT_COOKIE_DAYS = 30;

/** How often the public page asks whether the host is showing the offer. */
export const OFFER_POLL_MS = 5_000;

/** A platform as a link names it (?p=facebook, ?p=fb…), or null. */
export function platformParam(value: string | null | undefined): WebinarPlatform | null {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return null;
  if ((PLATFORMS as readonly string[]).includes(v)) return v as WebinarPlatform;
  if (/^(fb|meta)$/.test(v)) return "facebook";
  if (/^(yt)$/.test(v)) return "youtube";
  if (/^(ig|insta)$/.test(v)) return "instagram";
  if (/^(tt)$/.test(v)) return "tiktok";
  return null;
}

/** The short link's path, with the platform when one is named. */
export function startPath(slug: string, platform?: WebinarPlatform | null, token?: string | null): string {
  const q = new URLSearchParams();
  if (platform) q.set("p", platform);
  if (token) q.set("r", token);
  const qs = q.toString();
  return `/webinar/${slug}/${START_SEGMENT}${qs ? `?${qs}` : ""}`;
}

export interface StartLinks {
  /** For any chat: /webinar/<slug>/empezar */
  main: string;
  /** One per platform the webinar streams on, so the scorecard knows where the tap came from. */
  byPlatform: Array<{ platform: WebinarPlatform; url: string }>;
}

export function startLinks(webinar: Pick<Webinar, "slug" | "links">, origin: string): StartLinks {
  const base = origin.replace(/\/+$/, "");
  return {
    main: `${base}${startPath(webinar.slug)}`,
    byPlatform: PLATFORMS.filter((p) => webinar.links[p]).map((platform) => ({ platform, url: `${base}${startPath(webinar.slug, platform)}` })),
  };
}

/**
 * Where «Fix my credit» lands: /live, attributed to the webinar (its id, its
 * campaign tag, utm_source=webinar with the platform as the medium) and marked
 * as coming from a class, so /live shows «What happens next» first.
 */
export function liveLandingPath(webinar: Pick<Webinar, "id" | "slug" | "campaignTag">, input: { platform: WebinarPlatform | null; locale: "en" | "es" }): string {
  const tag = webinar.campaignTag ?? webinar.slug;
  const q = new URLSearchParams();
  q.set("src", "webinar");
  q.set("c", tag);
  q.set("w", webinar.id);
  if (input.platform) q.set("p", input.platform);
  q.set("from", "class");
  q.set("utm_source", "webinar");
  q.set("utm_medium", input.platform ?? "page");
  q.set("utm_campaign", tag);
  q.set("lang", input.locale);
  return `/live?${q.toString()}`;
}

/** A webinar id as /live's `w` carries it (a uuid, or a demo id). */
export function cleanWebinarId(value: string | null | undefined): string | null {
  const v = (value ?? "").trim().toLowerCase();
  return /^[a-z0-9-]{3,64}$/.test(v) ? v : null;
}

/** The button shows while the class is live and under the replay (never before, never on a cancelled class). */
export function offerPhase(phase: WebinarPhase): "live" | "replay" | null {
  return phase === "live" ? "live" : phase === "ended" ? "replay" : null;
}

/** Texas registrants and people we don't know see the button; a registrant from another state sees why not (Georgia never registers). */
export function offerFor(served: Served | null): "button" | "out_of_state" {
  return served === "out_of_state" ? "out_of_state" : "button";
}

// ── The host's switch ────────────────────────────────────────────────────

export interface OfferSwitch {
  shown: boolean;
  at: string;
  /** "Carmen R." on the console; never shown on the public page. */
  by: string;
}

export interface OfferState {
  shown: boolean;
  /** When it was last turned on or off. */
  since: string | null;
  /** Newest first. */
  history: OfferSwitch[];
}

/** The switch's state from its records (any order): the newest says. Off when never turned on. */
export function offerState(switches: readonly OfferSwitch[]): OfferState {
  const history = [...switches].sort((a, b) => b.at.localeCompare(a.at));
  return { shown: history[0]?.shown ?? false, since: history[0]?.at ?? null, history: history.slice(0, 20) };
}

// ── Counting taps ────────────────────────────────────────────────────────

export interface OfferTap {
  webinarId: string;
  at: string;
  phase: "before" | "live" | "replay";
  platform: WebinarPlatform | null;
  offerShown: boolean;
  registered: boolean;
}

/** Link previews (Facebook, WhatsApp, X, Slack…) fetch a pasted link: they are not people and are never counted. */
export function isLinkPreview(userAgent: string | null | undefined): boolean {
  const ua = (userAgent ?? "").toLowerCase();
  if (!ua) return true;
  return /bot|crawl|spider|preview|facebookexternalhit|facebookcatalog|whatsapp|telegram|slack|discord|skype|linkedin|embedly|vkshare|pinterest|bitly|curl|wget|python|go-http|okhttp|headless/.test(ua);
}

/** Taps per webinar. */
export function tapsByWebinar(taps: readonly Pick<OfferTap, "webinarId">[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const t of taps) out.set(t.webinarId, (out.get(t.webinarId) ?? 0) + 1);
  return out;
}

// ── The registrant /live already knows ───────────────────────────────────

/** What /live may show of a registrant: a first name and the last 4 digits. The phone and email stay on the server. */
export interface KnownRegistrant {
  firstName: string;
  phoneLast4: string;
  hasEmail: boolean;
  state: string;
  locale: "en" | "es";
  goal: LiveGoal;
}

export type LiveGoal = "mortgage" | "auto" | "card" | "general";

/** The registration's goal, as /live's form asks it. */
export function liveGoalOf(goal: RegistrantGoal): LiveGoal {
  return goal === "home" ? "mortgage" : goal === "car" ? "auto" : "general";
}

export function phoneLast4(e164: string): string {
  return e164.replace(/\D/g, "").slice(-4);
}

// ── The demo ─────────────────────────────────────────────────────────────

const DEMO_TAPS: Record<string, { taps: number; minutes: number }> = {
  // The ended class: its live taps plus the replay's, spread over the days after.
  "demo-webinar-ended": { taps: 27, minutes: 45 + 3 * 24 * 60 },
  // The live class: they keep arriving as the minutes pass (about one every two minutes).
  "demo-webinar-live": { taps: 22, minutes: 44 },
};

/** The sample taps (deterministic for a `now`): the live class's arrive as the minutes pass. */
export function demoOfferTaps(webinars: readonly Pick<Webinar, "id" | "startsAt" | "durationMinutes">[], now: Date): OfferTap[] {
  const out: OfferTap[] = [];
  for (const w of webinars) {
    const plan = DEMO_TAPS[w.id];
    if (!plan) continue;
    const start = Date.parse(w.startsAt);
    for (let i = 0; i < plan.taps; i++) {
      const at = start + Math.round(((i + 1) / plan.taps) * plan.minutes * 60_000);
      if (at > now.getTime()) break;
      const live = at <= start + w.durationMinutes * 60_000;
      out.push({ webinarId: w.id, at: new Date(at).toISOString(), phase: live ? "live" : "replay", platform: (["facebook", "zoom", "youtube", "instagram", "tiktok"] as const)[i % 5]!, offerShown: live && i % 3 !== 0, registered: i % 4 === 0 });
    }
  }
  return out;
}
