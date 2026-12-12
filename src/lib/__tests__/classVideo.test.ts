import { beforeEach, describe, expect, it } from "vitest";
import type { DailyParticipant } from "@daily-co/daily-js";
import { mainPicture, stageChanges, toPerson } from "@/components/video/useClassVideo";
import { viewerPass, staffPass } from "@/lib/webinars/classVideo";
import { DAILY_API, dailyConfigured, ensureRoom, forgetRooms, joinPass, listRecordings, recordingLink, roomPresence, roomProperties, setRecording } from "@/lib/webinars/daily";
import { DEMO_HOST_ID, DEMO_ROOM_ID, demoHostPass, demoRoomClass, demoVideoReady, demoViewerPass, hostCodeMatches } from "@/lib/webinars/demoVideo";
import { roomNameFor } from "@/lib/webinars/room/roles";

// Level A: the class's video against a fake Daily (no network, made-up people).
// The request shapes are checked against a real Daily account at Level B.

const KEY = "test-daily-key-0000000000";
const env = { DAILY_API_KEY: KEY };
const webinar = { id: "3f2c9a10-1111-4222-8333-944455556666", startsAt: "2027-01-15T01:00:00Z", durationMinutes: 60 };
const now = new Date("2027-01-15T00:45:00Z");
const room = roomNameFor(webinar.id);

type Call = { url: string; method: string; body: Record<string, unknown> | null; auth: string | null };

function fakeDaily(routes: Record<string, (body: Record<string, unknown> | null) => { status: number; body: unknown }>) {
  const calls: Call[] = [];
  const fetcher = async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : null;
    calls.push({ url, method, body, auth: new Headers(init?.headers).get("authorization") });
    const path = url.replace(DAILY_API, "").split("?")[0]!;
    const route = routes[`${method} ${path}`];
    const out = route ? route(body) : { status: 404, body: { error: "not-found" } };
    return new Response(JSON.stringify(out.body), { status: out.status, headers: { "content-type": "application/json" } });
  };
  return { calls, fetcher };
}

beforeEach(() => forgetRooms());

describe("the class's room on Daily", () => {
  it("is off without a key", async () => {
    expect(dailyConfigured({})).toBe(false);
    expect(await ensureRoom(webinar, now, {}, async () => new Response("{}"))).toEqual({ ok: false, code: "not_configured" });
  });

  it("is created once, private, cameras off, our own chat, cloud recording, open 3 hours past the end", async () => {
    const d = fakeDaily({
      [`GET /rooms/${room}`]: () => ({ status: 404, body: { error: "not-found" } }),
      "POST /rooms": (b) => ({ status: 200, body: { name: b!.name, url: `https://credalti.daily.co/${String(b!.name)}` } }),
    });
    const r = await ensureRoom(webinar, now, env, d.fetcher);
    expect(r).toEqual({ ok: true, value: { name: room, url: `https://credalti.daily.co/${room}` } });
    const made = d.calls.find((c) => c.method === "POST")!;
    expect(made.auth).toBe(`Bearer ${KEY}`);
    expect(made.body).toMatchObject({ name: room, privacy: "private", properties: { enable_recording: "cloud", enable_chat: false, start_video_off: true, start_audio_off: true, max_participants: 200, eject_at_room_exp: true } });
    expect((made.body!.properties as { exp: number }).exp).toBe(Date.parse("2027-01-15T02:00:00Z") / 1000 + 3 * 3600);
    // The name says nothing about the class or the people in it.
    expect(room).toMatch(/^credalti-[a-z0-9]+$/);
    // A second person: no second room check.
    await ensureRoom(webinar, now, env, d.fetcher);
    expect(d.calls).toHaveLength(2);
  });

  it("keeps an existing room, and moves its closing time when the class moved later", async () => {
    const d = fakeDaily({
      [`GET /rooms/${room}`]: () => ({ status: 200, body: { name: room, url: "https://credalti.daily.co/x", config: { exp: 1 } } }),
      [`POST /rooms/${room}`]: () => ({ status: 200, body: { name: room, url: "https://credalti.daily.co/x" } }),
    });
    expect((await ensureRoom(webinar, now, env, d.fetcher)).ok).toBe(true);
    expect(d.calls.map((c) => `${c.method} ${c.url.replace(DAILY_API, "")}`)).toEqual([`GET /rooms/${room}`, `POST /rooms/${room}`]);
  });

  it("an unreachable Daily is a code, never a thrown error", async () => {
    const r = await ensureRoom(webinar, now, env, async () => {
      throw new Error("offline");
    });
    expect(r).toEqual({ ok: false, code: "unreachable" });
  });

  it("room settings never end before the class", () => {
    expect(roomProperties(webinar, new Date("2027-01-16T00:00:00Z")).exp).toBeGreaterThan(Date.parse("2027-01-16T00:00:00Z") / 1000);
  });
});

describe("a person's pass", () => {
  const d = () =>
    fakeDaily({
      [`GET /rooms/${room}`]: () => ({ status: 200, body: { name: room, url: "https://credalti.daily.co/r", config: { exp: 9_999_999_999 } } }),
      "POST /meeting-tokens": () => ({ status: 200, body: { token: "tok-123" } }),
    });

  it("an attendee watches only: sends nothing, moves nobody, first name only", async () => {
    const f = d();
    const r = await joinPass(webinar, { role: "attendee", personId: "entry-1", firstName: "Rosa", lastName: null }, now, env, f.fetcher);
    expect(r).toEqual({ ok: true, value: { url: "https://credalti.daily.co/r", token: "tok-123", role: "attendee", personId: "entry-1" } });
    const props = f.calls.at(-1)!.body!.properties as Record<string, unknown>;
    expect(props).toMatchObject({ room_name: room, user_id: "entry-1", user_name: "Rosa", is_owner: false, start_video_off: true, start_audio_off: true, permissions: { canSend: false, canAdmin: false, hasPresence: true } });
    expect(JSON.stringify(f.calls.map((c) => c.body))).not.toContain(KEY);
  });

  it("the team: an administrator hosts, everyone else co-hosts; both can present and move people", async () => {
    const f = d();
    await staffPass(webinar, { userId: "u-1", name: "Carmen Ruiz", admin: true }, now, env, f.fetcher);
    await staffPass(webinar, { userId: "u-2", name: "Itzel", admin: false }, now, env, f.fetcher);
    const [host, cohost] = f.calls.filter((c) => c.url.endsWith("/meeting-tokens")).map((c) => c.body!.properties as Record<string, unknown>);
    expect(host).toMatchObject({ user_name: "Carmen R.", is_owner: true, start_video_off: false, permissions: { canAdmin: ["participants"] } });
    expect(cohost).toMatchObject({ user_name: "Itzel", is_owner: false, permissions: { canSend: ["video", "audio", "screenVideo", "screenAudio"], canAdmin: ["participants"] } });
  });

  it("a viewer the team brought on stage joins as a guest (camera and mic)", async () => {
    const f = d();
    const db = { from: () => ({ select: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { state: "on_stage" } }) }) }) }) }) };
    const r = await viewerPass(db as never, webinar, { entryId: "entry-2", firstName: "Marco" }, now, env, f.fetcher);
    expect(r.ok && r.value.role).toBe("guest");
    expect((f.calls.at(-1)!.body!.properties as { permissions: unknown }).permissions).toMatchObject({ canSend: ["video", "audio"], canAdmin: false });
  });
});

describe("recording", () => {
  it("starts and stops on the room; 'already' and 'nobody in the room' are not failures", async () => {
    const d = fakeDaily({
      [`POST /rooms/${room}/recordings/start`]: () => ({ status: 200, body: { recordingId: "r1" } }),
      [`POST /rooms/${room}/recordings/stop`]: () => ({ status: 400, body: { error: "invalid-request-error", info: "No active recording" } }),
    });
    expect(await setRecording(webinar.id, true, env, d.fetcher)).toEqual({ ok: true, value: "started" });
    expect(await setRecording(webinar.id, false, env, d.fetcher)).toEqual({ ok: true, value: "already" });
    const empty = fakeDaily({ [`POST /rooms/${room}/recordings/start`]: () => ({ status: 400, body: { error: "invalid-request-error", info: "no active session in room" } }) });
    expect(await setRecording(webinar.id, true, env, empty.fetcher)).toEqual({ ok: true, value: "nobody_in_room" });
  });

  it("lists this class's recordings and gives a download link only for one of them", async () => {
    const d = fakeDaily({
      "GET /recordings": () => ({ status: 200, body: { data: [{ id: "rec-aaaaaaaa", start_ts: 1800000000, duration: 3600, status: "finished" }] } }),
      "GET /recordings/rec-aaaaaaaa/access-link": () => ({ status: 200, body: { download_link: "https://download.example/rec" } }),
    });
    expect(await listRecordings(webinar.id, env, d.fetcher)).toEqual({ ok: true, value: [{ id: "rec-aaaaaaaa", startedAt: new Date(1800000000 * 1000).toISOString(), minutes: 60, status: "finished" }] });
    expect(d.calls[0]!.url).toContain(`room_name=${room}`);
    expect(await recordingLink(webinar.id, "rec-aaaaaaaa", env, d.fetcher)).toEqual({ ok: true, value: "https://download.example/rec" });
    expect(await recordingLink(webinar.id, "rec-bbbbbbbb", env, d.fetcher)).toEqual({ ok: false, code: "not_found" });
    expect(await recordingLink(webinar.id, "../rooms", env, d.fetcher)).toEqual({ ok: false, code: "not_found" });
  });
});

describe("what the screens draw", () => {
  const track = (id: string) => ({ id }) as unknown as MediaStreamTrack;
  const p = (over: Partial<DailyParticipant> & { session_id: string }): DailyParticipant =>
    ({
      user_id: over.session_id,
      user_name: "X",
      local: false,
      owner: false,
      permissions: { canSend: false, canAdmin: false, hasPresence: true, canReceive: { base: true } },
      tracks: { video: { state: "off", subscribed: true }, audio: { state: "off", subscribed: true }, screenVideo: { state: "off", subscribed: true }, screenAudio: { state: "off", subscribed: true } },
      ...over,
    }) as unknown as DailyParticipant;
  const on = (t: MediaStreamTrack) => ({ state: "playable" as const, subscribed: true, persistentTrack: t });

  it("a shared screen goes first, else the team's camera; never an attendee's", () => {
    const itzel = toPerson(p({ session_id: "s1", user_name: "Itzel", permissions: { canSend: true, canAdmin: new Set(["participants"]), hasPresence: true } as never, tracks: { video: on(track("cam")), audio: on(track("mic")), screenVideo: { state: "off", subscribed: true }, screenAudio: { state: "off", subscribed: true } } as never }));
    const viewer = toPerson(p({ session_id: "s2", tracks: { video: on(track("v2")), audio: { state: "off", subscribed: true }, screenVideo: { state: "off", subscribed: true }, screenAudio: { state: "off", subscribed: true } } as never }));
    expect(itzel.team).toBe(true);
    expect(viewer.team).toBe(false);
    expect(mainPicture([viewer, itzel])).toMatchObject({ kind: "camera", person: { name: "Itzel" } });
    const sharing = { ...itzel, screen: track("scr") };
    expect(mainPicture([viewer, sharing])).toMatchObject({ kind: "screen" });
    expect(mainPicture([viewer])).toBeNull();
  });

  it("the stage: the person brought up may send camera and mic; when taken back, nothing", () => {
    const marco = toPerson(p({ session_id: "s3", user_id: "entry-marco" }));
    const lupe = { ...toPerson(p({ session_id: "s4", user_id: "entry-lupe" })), canSend: ["video" as const, "audio" as const] };
    const team = { ...toPerson(p({ session_id: "s5", user_id: "u-1" })), team: true };
    expect(stageChanges([marco, lupe, team], new Set(["entry-marco"]))).toEqual([
      { sessionId: "s3", kinds: ["video", "audio"] },
      { sessionId: "s4", kinds: false },
    ]);
    expect(stageChanges([{ ...marco, canSend: ["video", "audio"] }], new Set(["entry-marco"]))).toEqual([]);
  });
});

describe("the demo's live room (no database)", () => {
  const demoEnv = { DAILY_API_KEY: KEY, DEMO_VIDEO_CODE: "made-up-host-code" };
  const demoRoom = roomNameFor(DEMO_ROOM_ID);
  const tokens = () => ({ status: 200, body: { token: "t.e.st" } });

  it("needs both the key and a host code of 8+ characters, and only the exact code opens it", () => {
    expect(demoVideoReady({ DAILY_API_KEY: KEY })).toBe(false);
    expect(demoVideoReady({ DAILY_API_KEY: KEY, DEMO_VIDEO_CODE: "short" })).toBe(false);
    expect(demoVideoReady(demoEnv)).toBe(true);
    expect(hostCodeMatches("made-up-host-code", demoEnv)).toBe(true);
    expect(hostCodeMatches(" made-up-host-code ", demoEnv)).toBe(true);
    expect(hostCodeMatches("made-up-host-cod", demoEnv)).toBe(false);
    expect(hostCodeMatches("", { DAILY_API_KEY: KEY })).toBe(false);
    expect(hostCodeMatches(undefined, demoEnv)).toBe(false);
  });

  it("gives viewers nothing while no host is in the room, then a watch-only pass", async () => {
    let inRoom: Array<{ userId: string }> = [{ userId: "viewer-aaaa" }];
    const d = fakeDaily({
      [`GET /rooms/${demoRoom}/presence`]: () => ({ status: 200, body: { total_count: inRoom.length, data: inRoom } }),
      [`GET /rooms/${demoRoom}`]: () => ({ status: 200, body: { name: demoRoom, url: `https://credalti.daily.co/${demoRoom}`, config: { exp: 9999999999 } } }),
      "POST /meeting-tokens": tokens,
    });
    expect(await demoViewerPass("Lucía", now, demoEnv, d.fetcher)).toEqual({ ok: true, value: "waiting" });
    expect(d.calls.some((c) => c.url.includes("meeting-tokens"))).toBe(false);
    inRoom = [{ userId: DEMO_HOST_ID }];
    const pass = await demoViewerPass("Lucía", now, demoEnv, d.fetcher);
    expect(pass.ok && pass.value !== "waiting" && pass.value.role).toBe("attendee");
    const props = d.calls.find((c) => c.url.includes("meeting-tokens"))!.body!.properties as { is_owner: boolean; user_name: string; permissions: { canSend: unknown } };
    expect(props.is_owner).toBe(false);
    expect(props.permissions.canSend).toBe(false);
    expect(props.user_name).toBe("Lucía");
  });

  it("gives the host a host pass on the rolling demo room", async () => {
    const d = fakeDaily({
      [`GET /rooms/${demoRoom}`]: () => ({ status: 404, body: {} }),
      "POST /rooms": (b) => ({ status: 200, body: { name: b!.name, url: `https://credalti.daily.co/${String(b!.name)}` } }),
      "POST /meeting-tokens": tokens,
    });
    const pass = await demoHostPass("Carmen Ruiz", now, demoEnv, d.fetcher);
    expect(pass.ok && pass.value.role).toBe("host");
    const props = d.calls.find((c) => c.url.includes("meeting-tokens"))!.body!.properties as { is_owner: boolean; user_id: string };
    expect(props).toMatchObject({ is_owner: true, user_id: DEMO_HOST_ID });
    expect(demoRoomClass(now).startsAt).toBe("2027-01-15T00:00:00.000Z");
  });

  it("a room Daily doesn't know yet has nobody in it", async () => {
    const d = fakeDaily({});
    expect(await roomPresence(DEMO_ROOM_ID, demoEnv, d.fetcher)).toEqual({ ok: true, value: { count: 0, ids: [] } });
  });
});
