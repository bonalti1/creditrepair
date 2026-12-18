import { describe, expect, it } from "vitest";
import { checkClaimGuardrails, checkMarketingCopy } from "../compliance/guardrails";
import { MIGRATION_SENTINELS } from "../launch/checklist";
import { LIVE_COPY } from "../live/copy";
import { originFromParams } from "../live/keywords";
import { helpForPath } from "../staff/playbook";
import { dayInZone } from "../ads/window";
import { demoCampaigns, demoCosts, demoAdDays, demoFunnelEvents, demoFunnelLeads, demoRegistrations, demoReportClients, demoValues, demoWebinars } from "../webinars/demo";
import { leadTags, liveCounters } from "../webinars/live";
import {
  cleanWebinarId,
  demoOfferTaps,
  isLinkPreview,
  liveGoalOf,
  liveLandingPath,
  offerFor,
  offerPhase,
  offerState,
  platformParam,
  REGISTRANT_COOKIE,
  startLinks,
  startPath,
  VISITOR_COOKIE,
} from "../webinars/offer";
import { demoRegistrantToken, readDemoRegistrantToken, registrantCookieOptions, registrantToken, verifyRegistrantToken } from "../webinars/offerToken";
import { WEBINAR_PUBLIC_COPY } from "../webinars/publicCopy";
import { servedFor } from "../webinars/register";
import { buildScorecard } from "../webinars/scorecard";
import { moderatorMessages, PRICE_PLACEHOLDER, type ScriptVars } from "../webinars/scripts";
import { TEXAS_TZ } from "../webinars/time";
import { scorecardsFor, webinarLinks } from "../webinars/views";

// «Request my private report review» on the class page (docs/WEBINARS.md, «The Request my private report review
// button»), without a database: the links and their attribution, who sees the
// button, the host's switch, the registrant's token, counting, the words, and
// the demo. The database side is db/webinarOffer.test.ts.

const ID = "3f2b0c1e-8a4d-4c1b-9e2f-0a1b2c3d4e5f";
const webinar = { id: ID, slug: "credito-en-vivo", campaignTag: "webinar-test-1", links: { zoom: "https://zoom.us/j/1", facebook: "https://facebook.com/x" } };

describe("the links: attributed to the webinar, nothing personal in them", () => {
  it("the short link for any chat, and one per platform the class streams on", () => {
    expect(startPath("credito-en-vivo")).toBe("/webinar/credito-en-vivo/empezar");
    expect(startPath("credito-en-vivo", "facebook")).toBe("/webinar/credito-en-vivo/empezar?p=facebook");
    const links = startLinks(webinar, "https://credalti.com/");
    expect(links.main).toBe("https://credalti.com/webinar/credito-en-vivo/empezar");
    expect(links.byPlatform.map((l) => l.platform)).toEqual(["zoom", "facebook"]);
    expect(webinarLinks(webinar, "https://credalti.com").start).toBe(links.main);
  });

  it("lands on /live with the webinar's id, its tag, utm_source=webinar and the platform, marked as from a class", () => {
    const path = liveLandingPath(webinar, { platform: "tiktok", locale: "es" });
    const q = new URL(path, "https://x.test").searchParams;
    expect(Object.fromEntries(q)).toEqual({ src: "webinar", c: "webinar-test-1", w: ID, p: "tiktok", from: "class", utm_source: "webinar", utm_medium: "tiktok", utm_campaign: "webinar-test-1", lang: "es" });
    expect(new URL(liveLandingPath({ ...webinar, campaignTag: null }, { platform: null, locale: "en" }), "https://x.test").searchParams.get("utm_medium")).toBe("page");
    // /live reads the webinar into the lead's first touch, and the webinars read it back.
    const origin = originFromParams(q);
    expect(origin).toMatchObject({ tag: "webinar", campaign: "webinar-test-1", platform: "tiktok", webinarId: ID });
    expect(leadTags("live", { campaign: "webinar-test-1", webinarId: ID, funnel: { tag: "webinar" } })).toMatchObject({ webinarId: ID, fromWebinar: true });
    expect(cleanWebinarId("'; drop table")).toBeNull();
    expect(originFromParams(new URLSearchParams("w=<script>")).webinarId).toBeUndefined();
  });

  it("a platform as links name it", () => {
    expect(["facebook", "fb", "yt", "ig", "tt", "zoom", "x", null].map((p) => platformParam(p))).toEqual(["facebook", "facebook", "youtube", "instagram", "tiktok", "zoom", null, null]);
  });
});

describe("who sees the button, and when", () => {
  it("live and under the replay; never before the class or on a cancelled one", () => {
    expect([offerPhase("live"), offerPhase("ended"), offerPhase("upcoming"), offerPhase("cancelled"), offerPhase("draft")]).toEqual(["live", "replay", null, null, null]);
  });

  it("Texas registrants and people we don't know see it; another state sees why not; Georgia never registers", () => {
    expect(offerFor("texas")).toBe("button");
    expect(offerFor(null)).toBe("button");
    expect(offerFor("out_of_state")).toBe("out_of_state");
    expect(servedFor("GA")).toBe("refused");
  });

  it("the host's switch: the newest record says; off when never turned on; the history is kept", () => {
    expect(offerState([])).toEqual({ shown: false, since: null, history: [] });
    const s = offerState([
      { shown: true, at: "2026-12-04T01:10:00.000Z", by: "Carmen R." },
      { shown: false, at: "2026-12-04T01:30:00.000Z", by: "Marta L." },
      { shown: true, at: "2026-12-04T01:20:00.000Z", by: "Carmen R." },
    ]);
    expect(s.shown).toBe(false);
    expect(s.since).toBe("2026-12-04T01:30:00.000Z");
    expect(s.history.map((h) => h.shown)).toEqual([false, true, true]);
  });
});

describe("the registrant's token: opaque, signed, httpOnly", () => {
  it("verifies only with our secret, and only untouched", () => {
    const token = registrantToken(ID, "s3cret");
    expect(verifyRegistrantToken(token, "s3cret")).toBe(ID);
    expect(verifyRegistrantToken(token, "other")).toBeNull();
    expect(verifyRegistrantToken(token, null)).toBeNull();
    expect(verifyRegistrantToken(`${token.slice(0, -1)}A`, "s3cret")).toBeNull();
    expect(verifyRegistrantToken(registrantToken("not-a-uuid", "s3cret"), "s3cret")).toBeNull();
    expect(verifyRegistrantToken(`${ID}`, "s3cret")).toBeNull();
  });

  it("the demo's token carries the sample's first name and last 4 digits only, signed; a changed one is refused", () => {
    const token = demoRegistrantToken({ firstName: "Rosa", phoneLast4: "0142", hasEmail: true, state: "TX", locale: "es", goal: "mortgage", served: "texas" });
    expect(readDemoRegistrantToken(token)).toEqual({ firstName: "Rosa", phoneLast4: "0142", hasEmail: true, state: "TX", locale: "es", goal: "mortgage", served: "texas" });
    const [d, body, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ firstName: "Eve", phoneLast4: "9999", state: "TX" })).toString("base64url");
    expect(readDemoRegistrantToken(`${d}.${forged}.${mac}`)).toBeNull();
    expect(readDemoRegistrantToken(`${d}.${body}`)).toBeNull();
    expect(readDemoRegistrantToken(registrantToken(ID, "s3cret"))).toBeNull();
  });

  it("cookies: httpOnly, first-party, never a template name; the goal maps to /live's", () => {
    expect(registrantCookieOptions(true)).toMatchObject({ httpOnly: true, sameSite: "lax", secure: true, path: "/" });
    expect(REGISTRANT_COOKIE).not.toMatch(/^credalti_/);
    expect(VISITOR_COOKIE).not.toMatch(/^credalti_/);
    expect([liveGoalOf("home"), liveGoalOf("car"), liveGoalOf("understand"), liveGoalOf("learning")]).toEqual(["mortgage", "auto", "general", "general"]);
  });
});

describe("counting «Tapped Request my private report review»", () => {
  it("link previews are not people", () => {
    expect(isLinkPreview("facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)")).toBe(true);
    expect(isLinkPreview("WhatsApp/2.23.20.0")).toBe(true);
    expect(isLinkPreview("Twitterbot/1.0")).toBe(true);
    expect(isLinkPreview(null)).toBe(true);
    expect(isLinkPreview("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1")).toBe(false);
  });

  it("the console's counter; the scorecard counts the campaign's webinars' taps in its dates; null when they cannot be read", () => {
    const counters = liveCounters({ registrations: [], leads: [], keyword: "CREDIT", reportClients: new Set(), videos: null, taps: 7 });
    expect(counters.tapped).toBe(7);
    expect(liveCounters({ registrations: [], leads: [], keyword: "CREDIT", reportClients: new Set(), videos: null }).tapped).toBeNull();
    const campaign = { id: "c1", name: "Test", startDay: "2026-12-01", endDay: "2026-12-10", budgetCents: null, metaCampaignIds: [], webinarIds: ["w1"], keywords: [], organicSources: [], note: null, createdAt: "2026-11-20T00:00:00.000Z" };
    const base = { campaign, costs: [], adDays: [], webinars: [], registrations: [], leads: [], reportClients: new Set<string>(), videos: null, values: new Map(), dayOf: (iso: string) => iso.slice(0, 10) };
    const taps = [
      { webinarId: "w1", at: "2026-12-03T01:00:00.000Z" },
      { webinarId: "w1", at: "2026-12-03T01:05:00.000Z" },
      { webinarId: "w2", at: "2026-12-03T01:05:00.000Z" },
      { webinarId: "w1", at: "2026-12-20T01:05:00.000Z" },
    ];
    expect(buildScorecard({ ...base, taps }).funnel.tapped).toBe(2);
    expect(buildScorecard(base).funnel.tapped).toBeNull();
  });

  it("the demo: sensible numbers that keep arriving during the live class, the replay's after", () => {
    const now = new Date("2026-11-26T18:00:00Z");
    const webinars = demoWebinars(now);
    const taps = demoOfferTaps(webinars, now);
    const live = taps.filter((t) => t.webinarId === "demo-webinar-live");
    const ended = taps.filter((t) => t.webinarId === "demo-webinar-ended");
    expect(live.length).toBeGreaterThan(3);
    expect(live.length).toBeLessThan(demoOfferTaps(webinars, new Date(now.getTime() + 30 * 60_000)).filter((t) => t.webinarId === "demo-webinar-live").length + 1);
    expect(ended.some((t) => t.phase === "replay")).toBe(true);
    expect(taps.filter((t) => t.webinarId === "demo-webinar-next")).toHaveLength(0);
    const [card] = scorecardsFor({ campaigns: demoCampaigns(now).map((c) => ({ ...c, webinarIds: webinars.map((w) => w.id) })), costs: demoCosts(now), adDays: demoAdDays(now), webinars, registrations: demoRegistrations(now), leads: demoFunnelLeads(now), reportClients: demoReportClients(now), videos: demoFunnelEvents(now), values: demoValues(now), dayOf: (iso) => dayInZone(iso, TEXAS_TZ), taps });
    expect(card!.funnel.tapped).toBeGreaterThan(card!.funnel.reportsUploaded);
    expect(card!.funnel.tapped).toBeLessThan(card!.funnel.registered);
  });
});

describe("the words: Credalti Complete only, no promise, never free", () => {
  const all = (locale: "en" | "es") => {
    const p = WEBINAR_PUBLIC_COPY[locale];
    const l = LIVE_COPY[locale];
    return [p.offerTitle, p.offerBody, p.offerCta, p.offerKnown("Rosa"), p.offerSample, l.fromClass.kicker, l.fromClass.altiHello, l.fromClass.title, ...l.fromClass.steps.flat(), l.fromClass.note, l.fromClass.chatInstead, l.known.hello("Rosa"), l.known.phone("0142"), l.known.email, l.known.other];
  };
  for (const locale of ["en", "es"] as const) {
    it(`${locale}: every line passes the claim and advertising rules; no DIY on attendee pages; the charge rule names Complete`, () => {
      for (const line of all(locale)) {
        expect(checkMarketingCopy(line, "full_service"), line).toEqual([]);
        expect(checkClaimGuardrails(line, "full_service"), line).toEqual([]);
        expect(line, line).not.toMatch(/\bfree\b|gratis|gratuit|\bDIY\b|score|puntaje|guarantee|garantiz|we('ll| will) (remove|delete|fix)/i);
      }
      const steps = LIVE_COPY[locale].fromClass.steps;
      expect(steps).toHaveLength(3);
      expect(steps[2]!.join(" ")).toMatch(locale === "en" ? /Credalti Complete.*charged each month right after your letters are mailed/ : /Credalti Complete.*se te cobra cada mes justo después de que se envían tus cartas/);
      expect(LIVE_COPY[locale].fromClass.note).toMatch(locale === "en" ? /You decide what is inaccurate/ : /Tú decides qué es inexacto/);
    });
  }

  it("the button reads «Request my private report review»", () => {
    expect(WEBINAR_PUBLIC_COPY.en.offerCta).toBe("Request my private report review");
    expect(WEBINAR_PUBLIC_COPY.es.offerCta).toBe("Pedir mi revisión privada del reporte");
  });

  it("the moderator's message with the short link passes the rules and names only Complete", () => {
    const vars: ScriptVars = { keyword: "CREDIT", signupLink: "https://credalti.com/registro", pageLink: "https://credalti.com/webinar/x", startLink: "https://credalti.com/webinar/x/empezar", whatsapp: null, prices: { complete: PRICE_PLACEHOLDER, diy: PRICE_PLACEHOLDER } };
    const m = moderatorMessages(vars).find((x) => x.key === "fixMyCredit")!;
    for (const line of [m.text.en, m.text.es, m.when.en, m.when.es]) {
      expect(checkMarketingCopy(line, "full_service"), line).toEqual([]);
      expect(line).not.toMatch(/\bDIY\b|\bfree\b|gratis/i);
    }
    expect(m.text.en).toContain("https://credalti.com/webinar/x/empezar");
    expect(moderatorMessages({ ...vars, startLink: undefined }).some((x) => x.key === "fixMyCredit")).toBe(false);
  });
});

describe("where it lives", () => {
  it("migration 0048 has its sentinel; the console's help mentions the switch", () => {
    expect(MIGRATION_SENTINELS["0048_webinar_offer"]).toEqual({ table: "webinar_offer_taps" });
    expect(JSON.stringify(helpForPath("/equipo/webinars", "en"))).toMatch(/Show the offer now/);
    expect(JSON.stringify(helpForPath("/equipo/webinars", "es"))).toMatch(/Mostrar la oferta ahora/);
  });
});
