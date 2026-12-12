import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { REMINDERS_CONSENT } from "../../webinars/publicCopy";
import { REGISTRANT_COOKIE, VISITOR_COOKIE } from "../../webinars/offer";
import { registrantToken } from "../../webinars/offerToken";
import { startHarness, type Harness } from "./pg";
import { addClient, addStaff } from "./seed";

// Migration 0048 («Fix my credit», docs/WEBINARS.md) against the real
// migrations, with row level security: the host's switch (recorded each time,
// append-only), the taps (once per browser per webinar, no personal data),
// the public short link /webinar/<slug>/empezar (counts, remembers the
// registrant in an httpOnly cookie, lands on /live attributed to the webinar),
// the public switch's state, and /live's form using the registration's number
// without it ever being in a link.

const session = vi.hoisted(() => ({ reader: null as unknown, admin: null as unknown }));
vi.mock("@/lib/supabase/server", () => {
  const user = async () => {
    const reader = session.reader as SupabaseClient | null;
    return reader ? (await reader.auth.getUser()).data.user : null;
  };
  return {
    getServerSupabase: async () => session.reader,
    getSessionUser: user,
    resolveActingUser: async () => {
      const u = await user();
      return u ? { userId: u.id, via: "session" as const } : null;
    },
  };
});
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: () => session.admin }));

let h: Harness;
let ip = 0;
const as = (who: SupabaseClient | null) => {
  session.reader = who;
  session.admin = h.service;
};
const request = (path: string, body?: unknown, headers: Record<string, string> = {}) =>
  new Request(`https://app.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.45.${Math.floor(++ip / 250)}.${ip % 250}`, "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/604.1", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });
/** A Set-Cookie's value, by name. */
const setCookie = (res: Response, name: string): string | null => {
  const all = res.headers.getSetCookie?.() ?? [res.headers.get("set-cookie") ?? ""];
  for (const line of all) {
    const [pair] = line.split(";");
    const [k, ...v] = (pair ?? "").split("=");
    if (k?.trim() === name) return decodeURIComponent(v.join("="));
  }
  return null;
};
const setCookieLine = (res: Response, name: string) => (res.headers.getSetCookie?.() ?? []).find((l) => l.startsWith(`${name}=`)) ?? "";
const count = async (reader: SupabaseClient, table: string) => {
  const { data, error } = await reader.from(table).select("*");
  return error ? `error: ${error.message}` : ((data as unknown[] | null) ?? []).length;
};

let admin: Awaited<ReturnType<typeof addStaff>>;
let marta: Awaited<ReturnType<typeof addStaff>>;
let clientId: string;
let webinarId: string;
let draftId: string;
let rosaCookie = "";

const registration = (over: Record<string, unknown> = {}) => ({
  slug: "credito-en-vivo",
  firstName: "Rosa",
  lastName: "Martínez",
  phone: "(713) 555-0142",
  email: "rosa@example.com",
  state: "TX",
  locale: "es",
  goal: "home",
  timeline: "months_6",
  question: null,
  remindersConsent: true,
  consentVersion: REMINDERS_CONSENT.version,
  ...over,
});

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  process.env.UNSUBSCRIBE_SECRET = "test-unsubscribe-secret";
  h = await startHarness();
  admin = await addStaff(h, "admin", "carmen", "Carmen Ruiz");
  marta = await addStaff(h, "specialist", "marta", "Marta Leal");
  clientId = await addClient(h, { phone: "+17135559900" });
  // A class that started 10 minutes ago (live), and a draft.
  const [live] = await h.sql<{ id: string }>(
    `insert into public.webinars (slug, title_en, title_es, host_name, starts_at, duration_minutes, language, campaign_tag, keyword, facebook_url, zoom_url, status)
     values ('credito-en-vivo', 'Credit questions, live', 'Preguntas de crédito, en vivo', 'Daniela Ruiz', now() - interval '10 minutes', 45, 'both', 'webinar-test-1', 'CREDIT', 'https://facebook.com/credalti/live', 'https://zoom.us/j/1', 'published') returning id`,
  );
  webinarId = live!.id;
  const [draft] = await h.sql<{ id: string }>(`insert into public.webinars (slug, title_en, title_es, host_name, starts_at, status) values ('borrador-1', 'A draft class', 'Una clase borrador', 'Daniela', now() + interval '3 days', 'draft') returning id`);
  draftId = draft!.id;
}, 60_000);

afterAll(() => {
  delete process.env.UNSUBSCRIBE_SECRET;
});

describe("the host's «Show the offer now» switch", () => {
  it("whoever runs the console turns it on and off; each time is recorded with who and when; a draft cannot", async () => {
    const route = await import("@/app/api/staff/webinars/route");
    as(h.as(marta.userId));
    const on = await json(await route.POST(request("/api/staff/webinars", { action: "set_offer", id: webinarId, shown: true })));
    expect(on).toMatchObject({ status: 200, body: { ok: true, offer: { shown: true } } });
    as(h.as(admin.userId));
    const off = await json(await route.POST(request("/api/staff/webinars", { action: "set_offer", id: webinarId, shown: false })));
    expect(off.body.offer).toMatchObject({ shown: false });
    expect((off.body.offer as { history: Array<{ shown: boolean; by: string }> }).history.map((x) => [x.shown, x.by])).toEqual([
      [false, "Carmen"],
      [true, "Marta"],
    ]);
    expect((await route.POST(request("/api/staff/webinars", { action: "set_offer", id: draftId, shown: true }))).status).toBe(409);
    as(h.anon);
    expect([401, 403]).toContain((await route.POST(request("/api/staff/webinars", { action: "set_offer", id: webinarId, shown: true }))).status);
    const client = h.as(clientId);
    as(client);
    expect([401, 403]).toContain((await route.POST(request("/api/staff/webinars", { action: "set_offer", id: webinarId, shown: true }))).status);
    // Append-only.
    await expect(h.sql(`update public.webinar_offer_switches set shown = true`)).rejects.toThrow();
    await expect(h.sql(`delete from public.webinar_offer_switches`)).rejects.toThrow();
  });

  it("the class page asks the public route: one yes or no, nothing about who", async () => {
    const route = await import("@/app/api/staff/webinars/route");
    as(h.as(admin.userId));
    await route.POST(request("/api/staff/webinars", { action: "set_offer", id: webinarId, shown: true }));
    const pub = await import("@/app/api/webinars/offer/route");
    as(null);
    const res = await json(await pub.GET(request("/api/webinars/offer?slug=credito-en-vivo")));
    expect(res).toEqual({ status: 200, body: { shown: true } });
    expect((await pub.GET(request("/api/webinars/offer?slug=borrador-1"))).status).toBe(404);
    expect((await pub.GET(request("/api/webinars/offer?slug=../x"))).status).toBe(404);
  });
});

describe("registering remembers the person on this device (an httpOnly cookie, never a link)", () => {
  it("a new registration gets the signed token; the same number again does not (typing someone's number shows nothing of theirs)", async () => {
    const reg = await import("@/app/api/webinars/route");
    as(null);
    const first = await reg.POST(request("/api/webinars", registration()));
    expect(first.status).toBe(200);
    rosaCookie = setCookie(first, REGISTRANT_COOKIE) ?? "";
    const [row] = await h.sql<{ id: string }>(`select id from public.webinar_registrations where phone_e164 = '+17135550142'`);
    expect(rosaCookie).toBe(registrantToken(row!.id, "test-unsubscribe-secret"));
    expect(rosaCookie).not.toMatch(/Rosa|7135550142|example\.com/);
    expect(setCookieLine(first, REGISTRANT_COOKIE)).toMatch(/HttpOnly/i);
    const again = await reg.POST(request("/api/webinars", registration({ firstName: "Someone" })));
    expect(setCookie(again, REGISTRANT_COOKIE)).toBeNull();
  });
});

describe("/webinar/<slug>/empezar: «Fix my credit» and the short link", () => {
  it("lands on /live credited to the webinar, with no personal data in the link, and counts the tap once per browser", async () => {
    const route = await import("@/app/webinar/[slug]/empezar/route");
    as(null);
    const params = Promise.resolve({ slug: "credito-en-vivo" });
    const res = await route.GET(request("/webinar/credito-en-vivo/empezar?p=facebook&lang=es"), { params });
    expect(res.status).toBe(303);
    const to = new URL(res.headers.get("location")!);
    expect(to.pathname).toBe("/live");
    expect(Object.fromEntries(to.searchParams)).toMatchObject({ src: "webinar", c: "webinar-test-1", w: webinarId, p: "facebook", from: "class", utm_source: "webinar", utm_medium: "facebook", utm_campaign: "webinar-test-1", lang: "es" });
    const visitor = setCookie(res, VISITOR_COOKIE)!;
    expect(visitor).toMatch(/^[0-9a-f-]{36}$/);
    // The same browser again: not counted twice.
    await route.GET(request("/webinar/credito-en-vivo/empezar?p=facebook", undefined, { cookie: `${VISITOR_COOKIE}=${visitor}` }), { params: Promise.resolve({ slug: "credito-en-vivo" }) });
    // A link preview (the moderator pasting the link in Facebook) is not a person.
    await route.GET(request("/webinar/credito-en-vivo/empezar", undefined, { "user-agent": "facebookexternalhit/1.1" }), { params: Promise.resolve({ slug: "credito-en-vivo" }) });
    const taps = await h.sql<{ phase: string; platform: string; offer_shown: boolean; registered: boolean; visitor_hash: string }>(`select phase, platform, offer_shown, registered, visitor_hash from public.webinar_offer_taps where webinar_id = $1`, [webinarId]);
    expect(taps).toHaveLength(1);
    expect(taps[0]).toMatchObject({ phase: "live", platform: "facebook", offer_shown: true, registered: false });
    expect(taps[0]!.visitor_hash).not.toContain(visitor);
  });

  it("a registrant (cookie, or the signed ?r= of their reminder) is remembered for /live; a bad token is ignored", async () => {
    const route = await import("@/app/webinar/[slug]/empezar/route");
    as(null);
    const withCookie = await route.GET(request("/webinar/credito-en-vivo/empezar", undefined, { cookie: `${REGISTRANT_COOKIE}=${encodeURIComponent(rosaCookie)}` }), { params: Promise.resolve({ slug: "credito-en-vivo" }) });
    expect(new URL(withCookie.headers.get("location")!).pathname).toBe("/live");
    expect(setCookie(withCookie, REGISTRANT_COOKIE)).toBe(rosaCookie);
    expect(withCookie.headers.get("location")).not.toMatch(/Rosa|7135550142|example/);
    const fromLink = await route.GET(request(`/webinar/credito-en-vivo/empezar?r=${encodeURIComponent(rosaCookie)}`), { params: Promise.resolve({ slug: "credito-en-vivo" }) });
    expect(setCookie(fromLink, REGISTRANT_COOKIE)).toBe(rosaCookie);
    const forged = await route.GET(request(`/webinar/credito-en-vivo/empezar?r=${encodeURIComponent(rosaCookie.slice(0, -2) + "xx")}`), { params: Promise.resolve({ slug: "credito-en-vivo" }) });
    expect(setCookie(forged, REGISTRANT_COOKIE)).toBeNull();
    const [{ n }] = await h.sql<{ n: number }>(`select count(*)::int as n from public.webinar_offer_taps where webinar_id = $1 and registered`, [webinarId]);
    expect(n).toBeGreaterThanOrEqual(1);
  });

  it("a registrant from another state goes back to the class page (Texas only); a draft or unknown class has no link", async () => {
    const reg = await import("@/app/api/webinars/route");
    as(null);
    const ca = await reg.POST(request("/api/webinars", registration({ phone: "7135550150", email: null, state: "CA", remindersConsent: false })));
    const token = setCookie(ca, REGISTRANT_COOKIE)!;
    const route = await import("@/app/webinar/[slug]/empezar/route");
    const res = await route.GET(request("/webinar/credito-en-vivo/empezar", undefined, { cookie: `${REGISTRANT_COOKIE}=${encodeURIComponent(token)}` }), { params: Promise.resolve({ slug: "credito-en-vivo" }) });
    expect(new URL(res.headers.get("location")!).pathname).toBe("/webinar/credito-en-vivo");
    const draft = await route.GET(request("/webinar/borrador-1/empezar"), { params: Promise.resolve({ slug: "borrador-1" }) });
    expect(new URL(draft.headers.get("location")!).pathname).toBe("/webinar/borrador-1");
  });
});

describe("/live from a class: the registration's number is used, never typed or shown", () => {
  it("creates the lead with the registrant's phone and email, credited to the webinar", async () => {
    const live = await import("@/app/api/live/route");
    as(null);
    const body = { firstName: "Rosa", fromRegistration: true, state: "TX", goal: "mortgage", locale: "es", consentMessages: true, consentReport: true, origin: { src: "webinar", c: "webinar-test-1", p: "facebook", w: webinarId } };
    const res = await json(await live.POST(request("/api/live", body, { cookie: `${REGISTRANT_COOKIE}=${encodeURIComponent(rosaCookie)}` })));
    expect(res.status).toBe(200);
    expect(res.body.uploadToken).toBeTruthy();
    const [lead] = await h.sql<{ phone_e164: string; first_touch: Record<string, unknown> }>(`select phone_e164, first_touch from public.leads where phone_e164 = '+17135550142'`);
    expect(lead!.first_touch).toMatchObject({ campaign: "webinar-test-1", webinarId, funnel: { tag: "webinar", platform: "facebook" } });
    const [ll] = await h.sql<{ email: string }>(`select email from public.live_leads ll join public.leads l on l.id = ll.lead_id where l.phone_e164 = '+17135550142'`);
    expect(ll!.email).toBe("rosa@example.com");
    // No cookie (or another state's): the person types their number.
    const none = await json(await live.POST(request("/api/live", body)));
    expect(none).toMatchObject({ status: 400, body: { code: "registration" } });
  });

  it("the console counts the tap before the reports, and the scorecard's funnel does too", async () => {
    const { loadLive, loadCampaignsView } = await import("../../webinars/server");
    const view = await loadLive(h.as(admin.userId), h.service, webinarId, { contact: true }, new Date());
    expect(view!.counters.tapped).toBeGreaterThanOrEqual(2);
    expect(view!.offer.shown).toBe(true);
    expect(view!.startLinks.main).toMatch(/\/webinar\/credito-en-vivo\/empezar$/);
    expect(view!.startLinks.byPlatform.map((l) => l.platform).sort()).toEqual(["facebook", "zoom"]);
    // The webinar's lead: Rosa, by her webinar id and her registration.
    expect(view!.counters.reportsUploaded).toBe(0);
    const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
    const [camp] = await h.sql<{ id: string }>(`insert into public.campaigns (name, start_day, end_day) values ('Webinar test #1', $1::date - 1, $1::date + 14) returning id`, [today]);
    await h.sql(`update public.webinars set campaign_id = $1 where id = $2`, [camp!.id, webinarId]);
    const campaigns = await loadCampaignsView(h.as(admin.userId), new Date());
    expect(campaigns.scorecards[0]!.funnel.tapped).toBe(view!.counters.tapped);
  });
});

describe("who reads the taps and the switch (row level security)", () => {
  it("every member of staff reads them; anonymous visitors and clients read nothing; taps never change", async () => {
    expect(await count(h.as(marta.userId), "webinar_offer_taps")).toBeGreaterThan(0);
    expect(await count(h.as(marta.userId), "webinar_offer_switches")).toBeGreaterThan(0);
    for (const table of ["webinar_offer_taps", "webinar_offer_switches"]) {
      for (const reader of [h.anon, h.as(clientId)]) {
        const n = await count(reader, table);
        expect(n === 0 || (typeof n === "string" && /permission denied/.test(n)), table).toBe(true);
      }
    }
    await expect(h.sql(`update public.webinar_offer_taps set platform = 'zoom'`)).rejects.toThrow();
    await expect(h.sql(`delete from public.webinar_offer_taps`)).rejects.toThrow();
    await expect(h.sql(`insert into public.webinar_offer_taps (webinar_id, visitor_hash, phase) values ($1, 'not-a-hash', 'live')`, [webinarId])).rejects.toThrow();
  });
});
