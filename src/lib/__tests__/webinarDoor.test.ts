import { describe, expect, it } from "vitest";
import { webinarCopyProblems } from "../webinars/check";
import { cleanEntry, consentHash, doorOpen, doorPhase, entryBodySchema, FOLLOWUP_CONSENT, icsFor, makePass, maskPhone, readPass, roomCookie, roomUrl, TEXT_CONSENT } from "../webinars/room/door";
import { DOOR_COPY } from "../webinars/room/doorCopy";
import { cleanRegistration, registerBodySchema } from "../webinars/register";
import type { Webinar } from "../webinars/types";

// Step 1, Level A (docs/WEBINAR-PLAN.md §5): the class's one link and its
// door. Made-up people only; nothing is sent anywhere.

const START = "2027-01-15T01:00:00Z"; // 7:00 p.m. Texas
const W = "11111111-2222-4333-8444-555555555555";
const R = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
const SECRET = "test-secret-not-real";
const at = (minutesFromStart: number) => new Date(Date.parse(START) + minutesFromStart * 60_000);

const webinar = (over: Partial<Webinar> = {}): Pick<Webinar, "id" | "slug" | "status" | "title" | "startsAt" | "durationMinutes" | "liveRoom"> => ({
  id: W,
  slug: "credito-en-vivo",
  status: "published",
  title: { en: "Credit questions, live", es: "Preguntas de crédito, en vivo" },
  startsAt: START,
  durationMinutes: 60,
  liveRoom: true,
  ...over,
});

describe("the door's phases", () => {
  it("early, then the lobby 30 minutes before, live from the start, ended at the end", () => {
    expect(doorPhase(webinar(), at(-31))).toBe("early");
    expect(doorPhase(webinar(), at(-30))).toBe("lobby");
    expect(doorPhase(webinar(), at(-1))).toBe("lobby");
    expect(doorPhase(webinar(), at(0))).toBe("live");
    expect(doorPhase(webinar(), at(59))).toBe("live");
    expect(doorPhase(webinar(), at(60))).toBe("ended");
    expect([at(-31), at(-30), at(0), at(60)].map((t) => doorOpen(doorPhase(webinar(), t)))).toEqual([false, true, true, false]);
  });

  it("a class not in our room, or a draft, has no door; a cancelled one says so", () => {
    expect(doorPhase(webinar({ liveRoom: false }), at(0))).toBe("not_room");
    expect(doorPhase(webinar({ status: "draft" }), at(0))).toBe("not_room");
    expect(doorPhase(webinar({ status: "cancelled" }), at(0))).toBe("cancelled");
  });
});

describe("what the door asks", () => {
  it("a first name and a US phone, tidied", () => {
    expect(cleanEntry("  Rosa  María ", "(713) 555-0142")).toEqual({ ok: true, firstName: "Rosa", phone: "+17135550142" });
    expect(cleanEntry("Ana", "1-832-555-0199")).toEqual({ ok: true, firstName: "Ana", phone: "+18325550199" });
  });

  it("refuses an empty name, digits in the name, a number that looks like a Social Security number, and a bad phone", () => {
    expect(cleanEntry("", "7135550142")).toEqual({ ok: false, problems: ["firstName"] });
    expect(cleanEntry("Rosa1", "7135550142")).toEqual({ ok: false, problems: ["firstName"] });
    expect(cleanEntry("123-45-6789", "7135550142")).toEqual({ ok: false, problems: ["firstName"] });
    expect(cleanEntry("Rosa", "555-0142")).toEqual({ ok: false, problems: ["phone"] });
    expect(cleanEntry(undefined, undefined)).toEqual({ ok: false, problems: ["firstName", "phone"] });
  });

  it("the schema is strict: nothing else can be sent", () => {
    const base = { firstName: "Rosa", phone: "7135550142", locale: "es", followupConsent: false, consentVersion: FOLLOWUP_CONSENT.version };
    expect(entryBodySchema.safeParse(base).success).toBe(true);
    expect(entryBodySchema.safeParse({ ...base, email: "rosa@example.com" }).success).toBe(false);
    expect(entryBodySchema.safeParse({ ...base, score: 580 }).success).toBe(false);
  });

  it("a known number is shown as its last 4 digits only", () => {
    expect(maskPhone("+17135550142")).toBe("•••• 0142");
    expect(maskPhone("")).toBe("••••");
  });
});

describe("the pass (reminder link and this device)", () => {
  it("names one person in one class and holds no phone or name", () => {
    const pass = makePass("reg", R, W, SECRET);
    expect(pass).toMatch(/^reg\.[0-9a-f-]{36}\.[A-Za-z0-9_-]{32}$/);
    expect(pass).not.toMatch(/713|555|0142|Rosa/);
    expect(readPass(pass, W, SECRET)).toEqual({ kind: "reg", id: R });
  });

  it("does not open another class, a changed id or kind, another secret, or no secret", () => {
    const pass = makePass("reg", R, W, SECRET);
    expect(readPass(pass, "99999999-2222-4333-8444-555555555555", SECRET)).toBeNull();
    expect(readPass(pass.replace("reg.", "entry."), W, SECRET)).toBeNull();
    expect(readPass(pass.replace("aaaaaaaa", "bbbbbbbb"), W, SECRET)).toBeNull();
    expect(readPass(pass, W, "another-secret")).toBeNull();
    expect(readPass(pass, W, undefined)).toBeNull();
    expect(readPass("reg.not-a-uuid.x", W, SECRET)).toBeNull();
    expect(readPass(`${pass}.extra`, W, SECRET)).toBeNull();
    expect(readPass(null, W, SECRET)).toBeNull();
  });

  it("the cookie is http-only, sent only to this class's room, and kept a day past the class", () => {
    const cookie = roomCookie(webinar(), makePass("entry", R, W, SECRET), at(-10), true);
    expect(cookie).toMatchObject({ name: "credalti_sala", path: "/webinar/credito-en-vivo/sala", httpOnly: true, sameSite: "lax", secure: true });
    expect(cookie.maxAge).toBe((70 + 24 * 60) * 60);
  });

  it("the class has one link; a registrant's reminders add their pass", () => {
    expect(roomUrl("https://app.test/", "credito-en-vivo")).toBe("https://app.test/webinar/credito-en-vivo/sala");
    expect(roomUrl("https://app.test", "credito-en-vivo", "reg.x.y")).toBe("https://app.test/webinar/credito-en-vivo/sala?r=reg.x.y");
  });
});

describe("the two unticked boxes", () => {
  it("the follow-up box is WhatsApp only, says how many and how to stop; the text box is about the class only", () => {
    expect(FOLLOWUP_CONSENT.en).toMatch(/WhatsApp/);
    expect(FOLLOWUP_CONSENT.en).not.toMatch(/\btext\b/i);
    expect(FOLLOWUP_CONSENT.en).toMatch(/up to 3 messages/);
    expect(FOLLOWUP_CONSENT.es).toMatch(/BAJA/);
    expect(TEXT_CONSENT.en).toMatch(/Up to 5 texts/);
    expect(TEXT_CONSENT.en).toMatch(/Message and data rates may apply/);
    expect(TEXT_CONSENT.en).toMatch(/Reply STOP/);
    expect(TEXT_CONSENT.es).toMatch(/Responde BAJA/);
  });

  it("each consent is recorded by version and the hash of its exact words, per language", () => {
    expect(consentHash(TEXT_CONSENT, "en")).toMatch(/^[0-9a-f]{64}$/);
    expect(consentHash(TEXT_CONSENT, "en")).not.toBe(consentHash(TEXT_CONSENT, "es"));
    expect(consentHash(FOLLOWUP_CONSENT, "es")).not.toBe(consentHash(TEXT_CONSENT, "es"));
  });

  it("the door's and the boxes' words pass the public copy rules", () => {
    for (const locale of ["en", "es"] as const) {
      const c = DOOR_COPY[locale];
      const words = [c.title, c.lead, c.phoneHint, c.followup, c.earlyTitle, c.lobbyBody("Itzel"), c.liveBody, c.endedTitle, TEXT_CONSENT[locale]];
      for (const w of words) expect(webinarCopyProblems(w), w).toEqual([]);
    }
  });

  it("the registration form carries the text box separately; it is off unless ticked", () => {
    const body = { slug: "credito-en-vivo", firstName: "Rosa", phone: "(713) 555-0142", state: "TX", locale: "es", goal: "home", timeline: "months_6", remindersConsent: false, consentVersion: "x" };
    const off = registerBodySchema.parse(body);
    const on = registerBodySchema.parse({ ...body, textConsent: true, textConsentVersion: TEXT_CONSENT.version });
    expect(cleanRegistration(off)).toMatchObject({ ok: true, value: { textConsent: false, remindersConsent: false } });
    expect(cleanRegistration(on)).toMatchObject({ ok: true, value: { textConsent: true, remindersConsent: false } });
  });
});

describe("add to calendar", () => {
  it("an .ics with the class's one link, its time in UTC, a 15-minute alarm, and nothing personal", () => {
    const ics = icsFor(webinar(), "https://app.test/webinar/credito-en-vivo/sala", "es", new Date("2027-01-10T12:00:00Z"));
    expect(ics).toMatch(/^BEGIN:VCALENDAR\r\n/);
    expect(ics).toContain("DTSTART:20270115T010000Z\r\n");
    expect(ics).toContain("DTEND:20270115T020000Z\r\n");
    expect(ics).toContain("SUMMARY:Preguntas de crédito\\, en vivo\r\n");
    expect(ics).toContain("URL:https://app.test/webinar/credito-en-vivo/sala\r\n");
    expect(ics).toContain("TRIGGER:-PT15M");
    expect(ics).not.toMatch(/\?r=|713|Rosa/);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
  });
});

describe("the live class screen's words (mockup 5b)", () => {
  it("every label passes the public copy rules, in both languages, and Alti is always called an AI", async () => {
    const { CLASS_COPY, DEMO_CLASS } = await import("../webinars/room/classCopy");
    for (const locale of ["en", "es"] as const) {
      const c = CLASS_COPY[locale];
      const words = [c.pubNote, c.privP("Itzel"), c.altiHello, c.next.upload.p, c.next.signup.p, c.nextDone, c.warn, ...DEMO_CLASS[locale].captions, ...DEMO_CLASS[locale].replies];
      for (const w of words) expect(webinarCopyProblems(w), w).toEqual([]);
      expect(c.altiHello).toMatch(locale === "es" ? /asistente con IA/ : /AI assistant/);
      expect(c.ai).toMatch(/AI|IA/);
    }
  });
});

describe("reminders on WhatsApp through HighLevel (owner's decision: no text messages)", () => {
  it("the text box is off; the HighLevel route needs an https address and opens WhatsApp for the reminders", async () => {
    const { TEXT_REMINDERS_ON } = await import("../webinars/room/door");
    const { highLevelWhatsAppUrl, reminderChannels } = await import("../webinars/highlevelWhatsApp");
    expect(TEXT_REMINDERS_ON).toBe(false);
    expect(highLevelWhatsAppUrl({ HIGHLEVEL_WHATSAPP_WEBHOOK_URL: "http://hooks.example.test/x" })).toBeNull();
    expect(highLevelWhatsAppUrl({})).toBeNull();
    expect(highLevelWhatsAppUrl({ HIGHLEVEL_WHATSAPP_WEBHOOK_URL: " https://hooks.example.test/x " })).toBe("https://hooks.example.test/x");
    const none = { whatsapp: false, email: false, approvedTemplates: [] as string[], simulated: false };
    expect(reminderChannels(none, {}).whatsapp).toBe(false);
    expect(reminderChannels(none, { HIGHLEVEL_WHATSAPP_WEBHOOK_URL: "https://hooks.example.test/x" }).whatsapp).toBe(false);
    expect(reminderChannels(none, { HIGHLEVEL_WEBHOOK_SECRET:"test", HIGHLEVEL_WHATSAPP_WEBHOOK_URL: "https://hooks.example.test/x" }).whatsapp).toBe(true);
    expect(reminderChannels({...none, whatsapp:true}, { HIGHLEVEL_WEBHOOK_SECRET:"test", HIGHLEVEL_WHATSAPP_WEBHOOK_URL: "invalid" }).whatsapp).toBe(false);
  });

  it("a room class's reminders before and during it carry the person's own room link; the replay keeps the page", async () => {
    const { reminderParams } = await import("../webinars/reminders");
    const w = { ...webinar(), language: "es", host: "Itzel", replayUrl: "https://x.test/r" } as unknown as Parameters<typeof reminderParams>[1];
    const links = { page: "https://app.test/webinar/credito-en-vivo", signup: "https://app.test/registro", room: "https://app.test/webinar/credito-en-vivo/sala?r=reg.x.y" };
    const who = { firstName: "Rosa", locale: "es" as const };
    expect(reminderParams("hour", w, who, links).at(-1)).toBe(links.room);
    expect(reminderParams("live", w, who, links).at(-1)).toBe(links.room);
    expect(reminderParams("replay", w, who, links).at(-1)).toBe(links.page);
    expect(reminderParams("hour", w, who, { page: links.page, signup: links.signup }).at(-1)).toBe(links.page);
  });
});
