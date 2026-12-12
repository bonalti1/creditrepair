import { describe, expect, it } from "vitest";
import { parseOptKeyword } from "../autopilot/optout";
import { webinarCopyProblems } from "../webinars/check";
import { altiMessage, approveDraft, groupQuestions, handOffFor, holdReason, personMessage, promisesResult, skipDraft, visibleTo, type RoomMessage } from "../webinars/room/messages";
import { attendanceFromEvents, peakViewers, type PresenceEvent } from "../webinars/room/presence";
import { canChangeOthers, canPublish, meetingTokenProperties, permissionsFor, roomNameFor, staffRoomRole } from "../webinars/room/roles";
import { SnapshotCache, notModified, type ClassSnapshot } from "../webinars/room/snapshot";
import { applyStage, EMPTY_STAGE, MAX_GUESTS_ON_STAGE, personLeft, type StageState } from "../webinars/room/stage";
import { FakeTextSender, planText, runTextReminders, TEXT_KINDS, textBody, type TextContext, type TextRegistration } from "../webinars/room/textReminders";
import type { Webinar } from "../webinars/types";

// Step 0, Level A (docs/WEBINAR-PLAN.md §4): local only, made-up people, no
// video provider, nothing sent anywhere.

const NOW = new Date("2027-01-14T18:00:00Z"); // noon in Texas
const START = "2027-01-15T01:00:00Z"; // 7:00 p.m. Texas, Thursday
const END = "2027-01-15T02:00:00Z";

describe("roles and room passes", () => {
  it("attendees cannot send camera, mic or screen; hosts can change others", () => {
    const a = permissionsFor("attendee");
    for (const k of ["video", "audio", "screenVideo", "screenAudio"] as const) expect(canPublish(a, k)).toBe(false);
    expect(canChangeOthers(a)).toBe(false);
    expect(canChangeOthers(permissionsFor("host"))).toBe(true);
    expect(canChangeOthers(permissionsFor("cohost"))).toBe(true);
    expect(canChangeOthers(permissionsFor("guest"))).toBe(false);
    expect(canPublish(permissionsFor("guest"), "video")).toBe(true);
    expect(canPublish(permissionsFor("guest"), "screenVideo")).toBe(false);
  });

  it("a staff member's room role follows their permissions", () => {
    expect(staffRoomRole((p) => p === "webinars.manage" || p === "webinars.view")).toBe("host");
    expect(staffRoomRole((p) => p === "webinars.view")).toBe("cohost");
    expect(staffRoomRole(() => false)).toBeNull();
  });

  it("a pass carries a first name and initial only, starts with camera off, and expires after the class", () => {
    const props = meetingTokenProperties({ role: "attendee", roomName: roomNameFor("wb-1"), personId: "reg-1", firstName: "Rosa María", lastName: "Garza", classEndsAt: END, now: NOW });
    expect(props.user_name).toBe("Rosa G.");
    expect(props.user_id).toBe("reg-1");
    expect(props.start_video_off && props.start_audio_off).toBe(true);
    expect(props.is_owner).toBe(false);
    expect(props.permissions.canSend).toBe(false);
    expect(JSON.stringify(props)).not.toMatch(/\+1|@|Garza/);
    // Expires 30 minutes after the end, but never more than 6 hours from now.
    expect(props.exp).toBe(Math.floor(NOW.getTime() / 1000) + 6 * 3600);
    const late = meetingTokenProperties({ role: "host", roomName: "r", personId: "s-1", firstName: "Ana", lastName: null, classEndsAt: END, now: new Date("2027-01-15T00:30:00Z") });
    expect(late.exp).toBe(Date.parse(END) / 1000 + 30 * 60);
    expect(late.is_owner).toBe(true);
    expect(roomNameFor("8f1C-22aa_X")).toBe("credalti-8f1c22aax");
  });
});

describe("the stage", () => {
  const host = { id: "s-1", role: "host" as const };
  const present = new Set(["p1", "p2", "p3", "p4", "p5"]);
  let s: StageState = EMPTY_STAGE;

  it("raise → bring on stage → back to audience, each with an audit row and a permission change", () => {
    const r1 = applyStage(s, { type: "raise", personId: "p1" }, { id: "p1", role: "attendee" }, present, NOW);
    expect(r1.ok).toBe(true);
    s = r1.ok ? r1.state : s;
    expect(s.hands).toEqual(["p1"]);
    const r2 = applyStage(s, { type: "bring", personId: "p1" }, host, present, NOW);
    expect(r2.ok && r2.permissionChange?.permissions.canSend).toEqual(["video", "audio"]);
    expect(r2.ok && r2.audit).toMatchObject({ actorId: "s-1", action: "bring", personId: "p1" });
    s = r2.ok ? r2.state : s;
    expect(s).toEqual({ hands: [], onStage: ["p1"] });
    const r3 = applyStage(s, { type: "back", personId: "p1" }, host, present, NOW);
    expect(r3.ok && r3.permissionChange).toMatchObject({ muteNow: true, permissions: { canSend: false } });
    s = r3.ok ? r3.state : s;
    expect(s.onStage).toEqual([]);
  });

  it("only staff bring people on stage; nobody raises another person's hand; the stage has a limit", () => {
    expect(applyStage(EMPTY_STAGE, { type: "bring", personId: "p2" }, { id: "p1", role: "attendee" }, present, NOW)).toEqual({ ok: false, why: "not_allowed" });
    expect(applyStage(EMPTY_STAGE, { type: "raise", personId: "p2" }, { id: "p1", role: "attendee" }, present, NOW)).toEqual({ ok: false, why: "not_allowed" });
    expect(applyStage(EMPTY_STAGE, { type: "bring", personId: "gone" }, host, present, NOW)).toEqual({ ok: false, why: "not_in_room" });
    let st: StageState = EMPTY_STAGE;
    for (let i = 1; i <= MAX_GUESTS_ON_STAGE; i++) {
      const r = applyStage(st, { type: "bring", personId: `p${i}` }, host, present, NOW);
      st = r.ok ? r.state : st;
    }
    expect(applyStage(st, { type: "bring", personId: "p5" }, host, present, NOW)).toEqual({ ok: false, why: "stage_full" });
    expect(personLeft(st, "p2").onStage).toEqual(["p1", "p3"]);
  });

  it("a guest can step down by themself; a cohost can mute a guest", () => {
    const st: StageState = { hands: [], onStage: ["p1"] };
    expect(applyStage(st, { type: "back", personId: "p1" }, { id: "p1", role: "guest" }, present, NOW).ok).toBe(true);
    const m = applyStage(st, { type: "mute", personId: "p1" }, { id: "s-2", role: "cohost" }, present, NOW);
    expect(m.ok && m.permissionChange?.muteNow).toBe(true);
  });
});

describe("the personal-info filter", () => {
  it.each([
    ["My SSN is 123-45-6789 can you check?", "taxpayer_number"],
    ["mi seguro es 123 45 6789", "taxpayer_number"],
    ["account 4111 1111 1111 1111 shows late", "account_number"],
    ["cuenta 00123456789", "account_number"],
    ["I was born 04/12/1988", "birth_date"],
    ["my score is 580 right now", "score"],
    ["tengo 612 de puntaje", "score"],
  ])("holds %s", (text, reason) => {
    expect(holdReason(text)).toBe(reason);
    const m = personMessage("m1", "public", "p1", text, NOW);
    expect(m.status).toBe("held");
    expect(visibleTo(m, { personId: "p2", staff: false })).toBe(false);
    expect(visibleTo(m, { personId: "p1", staff: false })).toBe(false);
    expect(visibleTo(m, { personId: null, staff: true })).toBe(true);
  });

  it.each(["How long does one round take?", "Can this help if I have collections?", "¿Cuánto tarda una ronda?", "I have 3 late payments from 2021", "Call me at 7 pm?", "Can you guarantee I'll get to 700?"])("lets through %s", (text) => {
    expect(holdReason(text)).toBeNull();
  });
});

describe("Alti and the team", () => {
  it("in the public chat Alti only drafts; a teammate approves, edits or skips", () => {
    const d = altiMessage("a1", "public", null, "Yes. You can dispute anything you believe is inaccurate, collections included.", NOW)!;
    expect(d.status).toBe("draft");
    expect(visibleTo(d, { personId: "p1", staff: false })).toBe(false);
    expect(approveDraft(d, "s-1", false)).toEqual({ ok: false, why: "not_allowed" });
    const ok = approveDraft(d, "s-1", true);
    expect(ok.ok && ok.message).toMatchObject({ status: "posted", visibility: "everyone", approvedBy: "s-1" });
    expect(ok.ok && visibleTo(ok.message, { personId: "p1", staff: false })).toBe(true);
    expect(approveDraft(d, "s-1", true, "We guarantee they will be deleted")).toEqual({ ok: false, why: "edit_refused" });
    expect(skipDraft(d).status).toBe("skipped");
  });

  it("in the private chat Alti answers the person directly, and nobody else sees it", () => {
    const m = altiMessage("a2", "private", "p1", "Upload it here and I'll read it with you. A specialist checks everything.", NOW)!;
    expect(m.status).toBe("posted");
    expect(visibleTo(m, { personId: "p1", staff: false })).toBe(true);
    expect(visibleTo(m, { personId: "p2", staff: false })).toBe(false);
  });

  it("Alti never promises a result and never repeats a personal detail", () => {
    for (const t of ["We guarantee a 700", "You'll get 720 in 30 days", "Those items will be deleted", "Garantizamos resultados", "Vamos a borrar esas cuentas"]) {
      expect(promisesResult(t)).toBe(true);
      expect(altiMessage("x", "private", "p1", t, NOW)).toBeNull();
    }
    expect(altiMessage("x", "private", "p1", "Your number 123-45-6789 is noted", NOW)).toBeNull();
    expect(promisesResult("I can't promise any score, and nobody honestly can.")).toBe(false);
  });

  it("hands calls, upset people, file changes and held details to a person", () => {
    const h = (t: string) => handOffFor(personMessage("m", "private", "p1", t, NOW));
    expect(h("Can I talk to someone today?")).toBe("wants_call");
    expect(h("¿Puedo hablar con una persona?")).toBe("wants_call");
    expect(h("Another company charged me and did nothing, it's a scam")).toBe("upset");
    expect(h("Please change my address on my file")).toBe("file_change");
    expect(h("my score is 540")).toBe("held_detail");
    expect(h("How long does a round take?")).toBeNull();
  });

  it("groups the same question asked many ways, most asked first", () => {
    const qs = [
      "How long does one round take?",
      "how long does a round take",
      "Can I dispute on my own?",
      "How long does each dispute round take?",
      "Will this help me buy a home this year?",
      "can I dispute myself on my own",
    ].map((text, i): RoomMessage => personMessage(`q${i}`, "question", `p${i}`, text, NOW));
    const g = groupQuestions(qs);
    expect(g[0]).toMatchObject({ text: "How long does one round take?", count: 3 });
    expect(g[1]).toMatchObject({ text: "Can I dispute on my own?", count: 2 });
    expect(g).toHaveLength(3);
  });
});

describe("many viewers, one class snapshot", () => {
  it("300 viewers polling every 3 s for 10 minutes read the database once per change", async () => {
    let clock = 0;
    let revision = 1;
    let loads = 0;
    let revisionReads = 0;
    const cache = new SnapshotCache({
      readRevision: async () => {
        revisionReads += 1;
        return revision;
      },
      load: async (): Promise<ClassSnapshot> => {
        loads += 1;
        return { revision, step: revision, onAir: null, nextStepShown: false, onStage: [] };
      },
      revisionTtlMs: 1000,
      now: () => clock,
    });
    const VIEWERS = 300;
    const SECONDS = 600;
    let requests = 0;
    let unchanged = 0;
    const seen = new Map<number, number>();
    for (let t = 0; t < SECONDS; t += 1) {
      clock = t * 1000;
      if (t > 0 && t % 60 === 0) revision += 1; // the host changes something once a minute
      const polling = Array.from({ length: VIEWERS }, (_, v) => v).filter((v) => (t + v) % 3 === 0);
      const results = await Promise.all(polling.map(() => cache.get()));
      polling.forEach((v, i) => {
        requests += 1;
        if (notModified(results[i]!, seen.get(v) ?? null)) unchanged += 1;
        seen.set(v, results[i]!.revision);
      });
    }
    expect(requests).toBe(VIEWERS * SECONDS / 3);
    expect(loads).toBe(10); // one full read per revision
    expect(revisionReads).toBeLessThanOrEqual(SECONDS); // at most one small read per second
    // Each viewer downloads the snapshot once per revision (10 times); every other poll is "not modified".
    expect(requests - unchanged).toBe(VIEWERS * 10);
    // Recorded in docs/WEBINAR-STEP0.md: 100 requests a second, 10 full reads, about 600 small reads in 10 minutes.
    console.info(`[step0] ${requests} requests (${requests / SECONDS}/s), ${loads} full reads, ${revisionReads} revision reads, ${(100 * unchanged / requests).toFixed(1)}% not modified`);
  });
});

describe("attendance from join and leave events", () => {
  const at = (min: number) => new Date(Date.parse(START) + min * 60000).toISOString();
  const ev = (personId: string, type: "join" | "leave", min: number): PresenceEvent => ({ personId, type, at: at(min) });

  it("adds up rejoins, counts only class time, and closes an open visit at the end", () => {
    const events = [
      ev("a", "join", -10), ev("a", "leave", 20), ev("a", "join", 25), // a: 0-20 + 25-60 = 55
      ev("b", "join", 30), ev("b", "leave", 33), // b: 3 minutes, not "attended"
      ev("c", "join", 5), ev("c", "join", 6), ev("c", "leave", 15), // c: duplicate join ignored, 10
      ev("d", "leave", 10), // d: a stray leave
    ];
    const r = attendanceFromEvents(events, START, END);
    const by = Object.fromEntries(r.map((x) => [x.personId, x]));
    expect(by.a).toMatchObject({ minutes: 55, visits: 2, attended: true });
    expect(by.b).toMatchObject({ minutes: 3, attended: false });
    expect(by.c).toMatchObject({ minutes: 10, visits: 1, attended: true });
    expect(by.d).toMatchObject({ minutes: 0, attended: false });
    expect(peakViewers(events, START)).toEqual({ peak: 2, atMinute: 5 });
  });
});

describe("text reminders (mocked sender)", () => {
  const webinar: Pick<Webinar, "status" | "title" | "startsAt" | "durationMinutes" | "replayUrl"> = {
    status: "published",
    title: { en: "Credit repair, explained live", es: "La reparación de crédito, explicada en vivo" },
    startsAt: START,
    durationMinutes: 60,
    replayUrl: null,
  };
  const reg = (id: string, textConsent: boolean, createdAt = "2027-01-05T18:00:00Z"): TextRegistration => ({ id, phone: `+1210555${id.padStart(4, "0")}`, firstName: "Rosa", locale: "en", createdAt, textConsent });
  const ctx = (over: Partial<TextContext> = {}): TextContext => ({ now: NOW, optedOut: false, written: new Set(), personalLink: "https://example.test/w/abc", ...over });

  it("texts only people who ticked the text box", async () => {
    const sender = new FakeTextSender();
    const claimed = new Set<string>();
    const regs = [reg("1", true), reg("2", false), reg("3", true)];
    const r = await runTextReminders(webinar, regs, () => ctx(), async (k) => (claimed.has(k) ? false : (claimed.add(k), true)), sender);
    expect(r.sent).toBe(2);
    expect(r.skipped.no_consent).toBe(1);
    expect(sender.sent.map((t) => t.to)).toEqual([regs[0]!.phone, regs[2]!.phone]);
    expect(sender.sent.every((t) => t.kind === "day")).toBe(true);
    // A second run sends nothing again.
    const again = await runTextReminders(webinar, regs, () => ctx(), async (k) => (claimed.has(k) ? false : (claimed.add(k), true)), sender);
    expect(again.sent).toBe(0);
    expect(sender.sent).toHaveLength(2);
  });

  it("STOP stops them; quiet hours hold them; nothing after the window", () => {
    expect(parseOptKeyword(" stop ")?.kind).toBe("opt_out");
    expect(planText(webinar, reg("1", true), ctx({ optedOut: true }))).toEqual({ ok: false, why: "opted_out" });
    expect(planText(webinar, reg("1", true), ctx({ now: new Date("2027-01-14T04:30:00Z") }))).toEqual({ ok: false, why: "quiet_hours" }); // 10:30 p.m. Texas
    expect(planText(webinar, reg("1", true), ctx({ now: new Date("2027-01-10T18:00:00Z") }))).toEqual({ ok: false, why: "nothing_due" });
  });

  it("someone who registers today gets the confirmation, not yesterday's reminder", () => {
    const r = planText(webinar, reg("9", true, "2027-01-14T17:30:00Z"), ctx());
    expect(r.ok && r.text.kind).toBe("confirmation");
    expect(r.ok && r.text.body).toContain("https://example.test/w/abc");
    const after = planText(webinar, reg("9", true, "2027-01-14T17:30:00Z"), ctx({ written: new Set(["confirmation"]) }));
    expect(after).toEqual({ ok: false, why: "registered_after" });
  });

  it("the words are about the class only, end with how to stop, and pass the copy checks", () => {
    for (const kind of TEXT_KINDS)
      for (const locale of ["en", "es"] as const) {
        const body = textBody(kind, webinar, "Rosa", locale, "https://example.test/w/abc");
        expect(webinarCopyProblems(body)).toEqual([]);
        expect(body).toMatch(locale === "en" ? /Reply STOP to stop\.$/ : /Responde BAJA para no recibir más\.$/);
        expect(body.length).toBeLessThan(320);
        expect(body).not.toMatch(/score|puntaje|delete|borrar|offer|oferta|\$/i);
      }
  });
});
