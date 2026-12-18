import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { REMINDERS_CONSENT } from "../../webinars/publicCopy";
import { consentHash, FOLLOWUP_CONSENT, makePass, TEXT_CONSENT } from "../../webinars/room/door";
import { startHarness, type Harness } from "./pg";
import { addStaff } from "./seed";

// Migration 0045 against the real migrations, with row level security: a
// class in Credalti's own room, its ONE link and the door (first name and
// phone), the separate text-reminders box on the registration, and texts
// allowed only for the class's own reminders and only with that box ticked.
// Made-up people only (555 numbers); nothing is sent anywhere.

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
  new NextRequest(`https://app.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.45.${Math.floor(++ip / 250)}.${ip % 250}`, "user-agent": "vitest", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });

const SLUG = "credito-en-vivo";
let webinarId: string;
let registrationId: string;
let admin: Awaited<ReturnType<typeof addStaff>>;
let ana: Awaited<ReturnType<typeof addStaff>>;
const door = async () => (await import("@/app/webinar/[slug]/sala/entrar/route")).POST;
const params = { params: Promise.resolve({ slug: SLUG }) };
const enter = (over: Record<string, unknown> = {}, headers: Record<string, string> = {}) => ({ firstName: "Rosa", phone: "(713) 555-0142", locale: "es", followupConsent: false, consentVersion: FOLLOWUP_CONSENT.version, ...over, _h: headers });

async function knock(body: Record<string, unknown>) {
  const { _h, ...rest } = body as Record<string, unknown> & { _h?: Record<string, string> };
  as(null);
  return (await door())(request(`/webinar/${SLUG}/sala/entrar`, rest, _h ?? {}), params);
}

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  process.env.UNSUBSCRIBE_SECRET = "test-door-secret";
  h = await startHarness();
  admin = await addStaff(h, "admin", "carmen", "Carmen Ruiz");
  ana = await addStaff(h, "sales", "ana", "Ana Prieto");
  const day = new Date(Date.now() + 2 * 24 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const staff = await import("@/app/api/staff/webinars/route");
  as(h.as(admin.userId));
  const saved = await json(
    await staff.POST(
      request("/api/staff/webinars", {
        action: "save_webinar",
        slug: SLUG,
        titleEn: "Credit questions, live",
        titleEs: "Preguntas de crédito, en vivo",
        host: "Itzel",
        day,
        time: "19:00",
        durationMinutes: 60,
        language: "es",
        topic: "",
        campaignTag: null,
        keyword: "credit",
        links: { zoom: null, facebook: null, youtube: null, instagram: null, tiktok: null },
        replayUrl: null,
        liveRoom: true,
      }),
    ),
  );
  expect(saved.status).toBe(200);
  expect(saved.body.webinar).toMatchObject({ liveRoom: true, durationMinutes: 60 });
  webinarId = String((saved.body.webinar as { id: string }).id);
  // The lobby is open: the class starts in 10 minutes (moved while still a draft), then it is published.
  await h.sql(`update public.webinars set starts_at = now() + interval '10 minutes' where id = $1`, [webinarId]);
  as(h.as(admin.userId));
  expect((await staff.POST(request("/api/staff/webinars", { action: "publish", id: webinarId }))).status).toBe(200);
}, 60_000);

afterAll(() => {
  delete process.env.UNSUBSCRIBE_SECRET;
});

describe("live classes: the registration's text box", () => {
  it("records the text consent separately, with its version and the hash of its words", async () => {
    const register = (await import("@/app/api/webinars/route")).POST;
    as(null);
    const body = { slug: SLUG, firstName: "Rosa", lastName: "Martínez", phone: "(713) 555-0142", email: null, state: "TX", locale: "es", goal: "home", timeline: "months_6", question: null, remindersConsent: false, consentVersion: REMINDERS_CONSENT.version, textConsent: true, textConsentVersion: TEXT_CONSENT.version };
    expect((await register(request("/api/webinars", { ...body, textConsentVersion: "old-words" }))).status).toBe(409);
    expect((await json(await register(request("/api/webinars", body)))).status).toBe(200);
    const [row] = await h.sql<Record<string, unknown>>(`select id, reminders_consent, text_consent, text_consent_version, text_consent_hash from public.webinar_registrations where webinar_id = $1`, [webinarId]);
    expect(row).toMatchObject({ reminders_consent: false, text_consent: true, text_consent_version: TEXT_CONSENT.version, text_consent_hash: consentHash(TEXT_CONSENT, "es") });
    registrationId = String(row!.id);
    // What the person gave never changes, the text box included.
    await expect(h.sql(`update public.webinar_registrations set text_consent = false where id = $1`, [registrationId])).rejects.toThrow(/never changes/);
  });

  it("texts only for the class's own reminders, and only to a registration whose box was ticked", async () => {
    const insert = (kind: string, key: string, reg = registrationId) =>
      h.sql(`insert into public.webinar_messages (registration_id, webinar_id, kind, channel, locale, body, dedupe_key) values ($1, $2, $3, 'sms', 'es', 'x', $4)`, [reg, webinarId, kind, key]);
    await insert("confirmation", `webinar-text:${registrationId}:confirmation`);
    await expect(insert("followup_2", `webinar-text:${registrationId}:followup_2`)).rejects.toThrow(/sms_reminders_only/);
    await expect(insert("week", `webinar-text:${registrationId}:week`)).rejects.toThrow(/sms_reminders_only/);
    // Another registration, box not ticked.
    const [other] = await h.sql<{ id: string }>(
      `insert into public.webinar_registrations (webinar_id, first_name, phone_e164, state, served, locale, goal, timeline, reminders_consent) values ($1, 'Luis', '+18325550199', 'TX', 'texas', 'es', 'learning', 'learning', false) returning id`,
      [webinarId],
    );
    await expect(insert("day", `webinar-text:${other!.id}:day`, other!.id)).rejects.toThrow(/text consent/);
  });
});

describe("live classes: the door", () => {
  it("a registrant enters with name and phone: registered but the lobby is not attendance; the answer has no phone; the device gets a pass", async () => {
    const res = await knock(enter({ followupConsent: true }));
    const out = await json(res);
    expect(out).toMatchObject({ status: 200, body: { ok: true, live: true, firstName: "Rosa", returning: false, phase: "lobby" } });
    expect(JSON.stringify(out.body)).not.toMatch(/713|555|0142/);
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/credalti_sala=entry\./);
    expect(cookie).toMatch(/Path=\/webinar\/credito-en-vivo\/sala/);
    expect(cookie).toMatch(/HttpOnly/i);
    const [entry] = await h.sql<Record<string, unknown>>(`select * from public.webinar_room_entries where webinar_id = $1`, [webinarId]);
    expect(entry).toMatchObject({ registration_id: registrationId, first_name: "Rosa", phone_e164: "+17135550142", followup_consent: true, consent_version: FOLLOWUP_CONSENT.version, consent_text_hash: consentHash(FOLLOWUP_CONSENT, "es"), entries: 1 });
    const [reg] = await h.sql<Record<string, unknown>>(`select attended, attendance_source from public.webinar_registrations where id = $1`, [registrationId]);
    expect(reg).toMatchObject({ attended: false, attendance_source: null });
  });

  it("a forwarded link: someone else types their own name and phone and is a walk-in, with no consent unless ticked", async () => {
    expect((await knock(enter({ firstName: "Carlos", phone: "281-555-0123" }))).status).toBe(200);
    const [walkIn] = await h.sql<Record<string, unknown>>(`select registration_id, followup_consent, consent_version from public.webinar_room_entries where phone_e164 = '+12815550123'`);
    expect(walkIn).toMatchObject({ registration_id: null, followup_consent: false, consent_version: null });
  });

  it("rejoining counts again; a consent given before stays when the box is left unticked", async () => {
    const out = await json(await knock(enter({ firstName: "Rosa", followupConsent: false })));
    expect(out.body).toMatchObject({ returning: true });
    const [entry] = await h.sql<Record<string, unknown>>(`select entries, followup_consent from public.webinar_room_entries where phone_e164 = '+17135550142'`);
    expect(entry).toMatchObject({ entries: 2, followup_consent: true });
  });

  it("'Continue as Rosa': the reminder link's pass or this device's cookie lets her in without typing; a bad pass asks for the form", async () => {
    const pass = makePass("reg", registrationId, webinarId, "test-door-secret");
    expect(await json(await knock({ known: true, pass, locale: "es", followupConsent: false, consentVersion: FOLLOWUP_CONSENT.version }))).toMatchObject({ status: 200, body: { firstName: "Rosa", returning: true } });
    const [entry] = await h.sql<{ id: string }>(`select id from public.webinar_room_entries where phone_e164 = '+17135550142'`);
    const cookie = `credalti_sala=${makePass("entry", entry!.id, webinarId, "test-door-secret")}`;
    expect((await knock({ known: true, locale: "es", followupConsent: false, consentVersion: FOLLOWUP_CONSENT.version, _h: { cookie } })).status).toBe(200);
    const forged = makePass("reg", registrationId, webinarId, "someone-elses-secret");
    expect(await json(await knock({ known: true, pass: forged, locale: "es", followupConsent: false, consentVersion: FOLLOWUP_CONSENT.version }))).toMatchObject({ status: 422, body: { code: "unknown" } });
  });

  it("refuses a bad name or phone, old consent words, and a class not in the room", async () => {
    expect(await json(await knock(enter({ firstName: "Rosa7" })))).toMatchObject({ status: 422, body: { problems: ["firstName"] } });
    expect(await json(await knock(enter({ phone: "123" })))).toMatchObject({ status: 422, body: { problems: ["phone"] } });
    expect((await knock(enter({ followupConsent: true, consentVersion: "room-followup-v0" }))).status).toBe(409);
    as(null);
    const other = await (await door())(request(`/webinar/nope-nope/sala/entrar`, (({ _h, ...b }) => b)(enter())), { params: Promise.resolve({ slug: "nope-nope" }) });
    expect(other.status).toBe(404);
  });

  it("an entry is a record: never deleted, its phone never changes, a consent stays; only admins and sales read it", async () => {
    await expect(h.sql(`delete from public.webinar_room_entries where webinar_id = $1`, [webinarId])).rejects.toThrow(/never deleted/);
    await expect(h.sql(`update public.webinar_room_entries set phone_e164 = '+17135550000' where phone_e164 = '+17135550142'`)).rejects.toThrow(/never changes/);
    await expect(h.sql(`update public.webinar_room_entries set followup_consent = false where phone_e164 = '+17135550142'`)).rejects.toThrow(/consent never changes/);
    await expect(h.sql(`update public.webinar_room_entries set entries = 1 where phone_e164 = '+17135550142'`)).rejects.toThrow(/only grows/);
    const read = async (who: SupabaseClient) => ((await who.from("webinar_room_entries").select("id")).data ?? []).length;
    expect(await read(h.as(admin.userId))).toBe(2);
    expect(await read(h.as(ana.userId))).toBe(2);
    expect(await read(h.anon)).toBe(0);
  });
});

describe("class reminders on WhatsApp through HighLevel", () => {
  // The class is moved to a fixed evening (7:00 p.m. Texas) so the run's clock is never in quiet hours.
  const START = "2027-01-15T01:00:00Z";
  const at = (minutes: number) => new Date(Date.parse(START) + minutes * 60_000);
  const HOOK = "https://hooks.example.test/credalti-class-reminders";
  const PHONE = "+18325550177";
  let sent: Array<{ url: string; body: Record<string, unknown> }> = [];
  let marisol: string;

  beforeAll(async () => {
    await h.sql(`update public.webinars set starts_at = $2 where id = $1`, [webinarId, START]);
    const [row] = await h.sql<{ id: string }>(
      `insert into public.webinar_registrations (webinar_id, first_name, phone_e164, state, served, locale, goal, timeline, reminders_consent, consent_version, consent_text_hash, created_at)
       values ($1, 'Marisol', $2, 'TX', 'texas', 'es', 'learning', 'learning', true, $3, $4, '2027-01-10T18:00:00Z') returning id`,
      [webinarId, PHONE, REMINDERS_CONSENT.version, "a".repeat(64)],
    );
    marisol = row!.id;
    process.env.HIGHLEVEL_WHATSAPP_WEBHOOK_URL = HOOK;
    process.env.WHATSAPP_APPROVED_TEMPLATES = "credalti_webinar_una_hora,credalti_webinar_en_vivo";
    process.env.HIGHLEVEL_WEBHOOK_SECRET = "test-highlevel-secret";
    const real = globalThis.fetch;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url !== HOOK) return real(input, init);
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return new Response("{}", { status: 200 });
    });
  });

  afterAll(() => {
    vi.restoreAllMocks();
    delete process.env.HIGHLEVEL_WHATSAPP_WEBHOOK_URL;
    delete process.env.WHATSAPP_APPROVED_TEMPLATES;
    delete process.env.HIGHLEVEL_WEBHOOK_SECRET;
  });

  it("one hour before: the app hands HighLevel one template, in her language, with her own way into the room (a pass, never her phone)", async () => {
    const { runWebinarReminders } = await import("../../webinars/server");
    sent = [];
    const summary = await runWebinarReminders(h.service, at(-30));
    expect(summary).toMatchObject({ sent: 1, failed: 0 });
    expect(sent).toHaveLength(1);
    const body = sent[0]!.body;
    expect(body).toMatchObject({ event: "webinar_reminder", kind: "hour", template: "credalti_webinar_una_hora", language: "es", mode: "template", phone: PHONE, firstName: "Marisol", var1: "Marisol", var2: "Preguntas de crédito, en vivo" });
    expect(String(body.var4)).toMatch(new RegExp(`/webinar/${SLUG}/sala\\?r=reg\\.${marisol}\\.`));
    expect(String(body.var4)).not.toMatch(/832|0177/);
    expect(Object.keys(body).sort()).toEqual(["dedupeKey", "event", "firstName", "kind", "language", "message", "mode", "phone", "template", "var1", "var2", "var3", "var4"]);
    const [msg] = await h.sql<Record<string, unknown>>(`select channel, status, provider_ref, template from public.webinar_messages where registration_id = $1`, [marisol]);
    expect(msg).toMatchObject({ channel: "whatsapp", status: "sent", provider_ref: "highlevel", template: "credalti_webinar_una_hora" });
    // A second run sends nothing: each reminder once.
    sent = [];
    await runWebinarReminders(h.service, at(-20));
    expect(sent).toHaveLength(0);
  });

  it("BAJA answered on WhatsApp comes back from HighLevel and stops the next reminder; an ordinary message or a wrong secret changes nothing", async () => {
    const optout = (await import("@/app/api/webhooks/highlevel/optout/route")).POST;
    as(null);
    expect((await optout(request("/api/webhooks/highlevel/optout", { phone: "(832) 555-0177", message: "BAJA" }, { "x-credalti-secret": "wrong" }))).status).toBe(401);
    expect(await json(await optout(request("/api/webhooks/highlevel/optout", { phone: "(832) 555-0177", message: "stop by tomorrow?" }, { "x-credalti-secret": "test-highlevel-secret" })))).toEqual({ status: 200, body: { ok: true, recorded: false } });
    expect((await optout(request("/api/webhooks/highlevel/optout", { phone: "555-0177", message: "BAJA" }, { "x-credalti-secret": "test-highlevel-secret" }))).status).toBe(422);
    expect(await json(await optout(request("/api/webhooks/highlevel/optout", { phone: "(832) 555-0177", message: " baja " }, { authorization: "Bearer test-highlevel-secret" })))).toEqual({ status: 200, body: { ok: true, recorded: true, kind: "opt_out" } });
    const { runWebinarReminders } = await import("../../webinars/server");
    sent = [];
    await runWebinarReminders(h.service, at(5)); // "we're live" would be due
    expect(sent).toHaveLength(0);
    const opts = await h.sql<Record<string, unknown>>(`select phone_e164, kind, channel, keyword from public.message_opt_outs where phone_e164 = $1`, [PHONE]);
    expect(opts).toEqual([{ phone_e164: PHONE, kind: "opt_out", channel: "whatsapp", keyword: "BAJA" }]);
  });
});
