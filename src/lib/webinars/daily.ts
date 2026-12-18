import { endsAt } from "./time";
import type { Webinar } from "./types";
import { meetingTokenProperties, roomNameFor, type RoomRole } from "./room/roles";

// The class's video room on Daily (docs/WEBINAR-STEP3.md), server only: the
// API key (DAILY_API_KEY) never reaches a browser. One private room per class,
// named from the class id only; every person joins with their own short-lived
// pass (meeting token) that says what they may send (room/roles.ts):
// attendees nothing, a guest on stage camera and mic, the team everything.
// Recording is started and stopped here, by the server, when the class starts
// and ends and when the team flips "Record the class".
//
// Field names follow Daily's REST API (rooms, meeting-tokens, recordings).
// LEVEL B: the requests below are checked against a real Daily account on
// staging (docs.daily.co could not be read from the build machine); every call
// fails soft with a code, never with a thrown error, so the class never breaks
// because the video provider said no.

export const DAILY_API = "https://api.daily.co/v1";

/** The most people in one room. Daily's default room size; above it needs Daily's large-call setup. */
export const ROOM_MAX_PARTICIPANTS = 200;
/** The room stays open this long after the scheduled end, for a class that runs over. */
export const ROOM_GRACE_HOURS = 3;

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface DailyEnv {
  DAILY_API_KEY?: string;
}

export function dailyConfigured(env: DailyEnv = process.env as DailyEnv): boolean {
  return Boolean(env.DAILY_API_KEY && env.DAILY_API_KEY.trim().length >= 10);
}

export type DailyResult<T> = { ok: true; value: T } | { ok: false; code: "not_configured" | "not_found" | "refused" | "unreachable"; status?: number; detail?: string };

async function call<T>(path: string, init: { method?: string; body?: unknown }, env: DailyEnv, fetcher: Fetch): Promise<DailyResult<T>> {
  if (!dailyConfigured(env)) return { ok: false, code: "not_configured" };
  let res: Response;
  try {
    res = await fetcher(`${DAILY_API}${path}`, {
      method: init.method ?? "GET",
      headers: { Authorization: `Bearer ${env.DAILY_API_KEY!.trim()}`, "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    return { ok: false, code: "unreachable" };
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string; info?: string }) | null;
  if (res.status === 404) return { ok: false, code: "not_found", status: 404 };
  if (!res.ok || !data) return { ok: false, code: "refused", status: res.status, detail: String(data?.info ?? data?.error ?? "").slice(0, 200) };
  return { ok: true, value: data as T };
}

// ── The room ─────────────────────────────────────────────────────────────

export interface RoomProperties {
  exp: number;
  eject_at_room_exp: boolean;
  enable_recording: "cloud";
  enable_chat: boolean;
  enable_prejoin_ui: boolean;
  enable_knocking: boolean;
  enable_screenshare: boolean;
  start_video_off: boolean;
  start_audio_off: boolean;
  max_participants: number;
}

/** The class room's settings: private, cameras and mics off at the door, our own chat (not Daily's), cloud recording allowed. */
export function roomProperties(webinar: Pick<Webinar, "startsAt" | "durationMinutes">, now: Date): RoomProperties {
  const end = Math.floor(Date.parse(endsAt(webinar)) / 1000) + ROOM_GRACE_HOURS * 3600;
  return {
    exp: Math.max(end, Math.floor(now.getTime() / 1000) + 3600),
    eject_at_room_exp: true,
    enable_recording: "cloud",
    enable_chat: false,
    enable_prejoin_ui: false,
    enable_knocking: false,
    enable_screenshare: true,
    start_video_off: true,
    start_audio_off: true,
    max_participants: ROOM_MAX_PARTICIPANTS,
  };
}

interface DailyRoom {
  name: string;
  url: string;
  config?: { exp?: number };
}

// Rooms this server already made sure of (name → expiry), so 200 people joining don't make 200 room checks.
const ensured = new Map<string, { url: string; exp: number }>();

export function forgetRooms(): void {
  ensured.clear();
  preparing.clear();
}

type RoomResult = DailyResult<{ name: string; url: string }>;
const preparing = new Map<string, Promise<RoomResult>>();

/** All concurrent arrivals share the same provider room lookup and creation. Tokens stay per person. */
export async function ensureRoom(webinar: Pick<Webinar, "id" | "startsAt" | "durationMinutes">, now = new Date(), env: DailyEnv = process.env as DailyEnv, fetcher: Fetch = fetch): Promise<DailyResult<{ name: string; url: string }>> {
  if (!dailyConfigured(env)) return { ok: false, code: "not_configured" };
  const key = roomNameFor(webinar.id) + ":" + endsAt(webinar);
  const pending = preparing.get(key);
  if (pending) return pending;
  const task = prepareRoom(webinar, now, env, fetcher).finally(() => preparing.delete(key));
  preparing.set(key, task);
  return task;
}

async function prepareRoom(webinar: Pick<Webinar, "id" | "startsAt" | "durationMinutes">, now: Date, env: DailyEnv, fetcher: Fetch): Promise<RoomResult> {
  const name = roomNameFor(webinar.id);
  const properties = roomProperties(webinar, now);
  const known = ensured.get(name);
  if (known && known.exp >= properties.exp) return { ok: true, value: { name, url: known.url } };

  const found = await call<DailyRoom>(`/rooms/${name}`, {}, env, fetcher);
  if (found.ok) {
    const exp = found.value.config?.exp ?? 0;
    if (exp < properties.exp) {
      const updated = await call<DailyRoom>(`/rooms/${name}`, { method: "POST", body: { properties } }, env, fetcher);
      if (!updated.ok) return updated;
    }
    ensured.set(name, { url: found.value.url, exp: properties.exp });
    return { ok: true, value: { name, url: found.value.url } };
  }
  if (found.code !== "not_found") return found;
  const made = await call<DailyRoom>("/rooms", { method: "POST", body: { name, privacy: "private", properties } }, env, fetcher);
  if (!made.ok) return made;
  ensured.set(name, { url: made.value.url, exp: properties.exp });
  return { ok: true, value: { name, url: made.value.url } };
}

// ── A person's pass ──────────────────────────────────────────────────────

export interface JoinPass {
  url: string;
  token: string;
  role: RoomRole;
  /** The id the room knows them by (a room entry or a teammate's id): never a phone or email. */
  personId: string;
}

/**
 * A short-lived pass into the class's room. The properties come from
 * room/roles.ts (tested there): who may send what, who may move people.
 */
export async function joinPass(
  webinar: Pick<Webinar, "id" | "startsAt" | "durationMinutes">,
  person: { role: RoomRole; personId: string; firstName: string; lastName: string | null },
  now = new Date(),
  env: DailyEnv = process.env as DailyEnv,
  fetcher: Fetch = fetch,
): Promise<DailyResult<JoinPass>> {
  const room = await ensureRoom(webinar, now, env, fetcher);
  if (!room.ok) return room;
  const properties = meetingTokenProperties({ ...person, roomName: room.value.name, classEndsAt: endsAt(webinar), now });
  const made = await call<{ token: string }>("/meeting-tokens", { method: "POST", body: { properties } }, env, fetcher);
  if (!made.ok) return made;
  if (!made.value.token || !room.value.url) return { ok: false, code: "refused" };
  return { ok: true, value: { url: room.value.url, token: made.value.token, role: person.role, personId: person.personId } };
}

// ── Recording ────────────────────────────────────────────────────────────

/** "already" means Daily was already recording (or already stopped): fine either way. */
export type RecordingOutcome = "started" | "stopped" | "already" | "nobody_in_room";

/**
 * Starts or stops the room's cloud recording. Daily records only while
 * someone is in the room; when nobody is, the studio asks again as soon as a
 * teammate joins (ClassStudio's video panel).
 */
export async function setRecording(webinarId: string, on: boolean, env: DailyEnv = process.env as DailyEnv, fetcher: Fetch = fetch): Promise<DailyResult<RecordingOutcome>> {
  const name = roomNameFor(webinarId);
  const body = on ? { layout: { preset: "default" } } : {};
  const res = await call<Record<string, unknown>>(`/rooms/${name}/recordings/${on ? "start" : "stop"}`, { method: "POST", body }, env, fetcher);
  if (res.ok) return { ok: true, value: on ? "started" : "stopped" };
  if (res.code === "refused" || res.code === "not_found") {
    const d = (res.detail ?? "").toLowerCase();
    if (/already|in progress|not recording|no active recording|no recording/.test(d)) return { ok: true, value: "already" };
    if (/no one|nobody|no participants|not active|no active session|meeting.*not.*(found|active)/.test(d) || res.code === "not_found") return { ok: true, value: "nobody_in_room" };
  }
  return res;
}

export interface RecordingItem {
  id: string;
  startedAt: string | null;
  minutes: number | null;
  status: string;
}

/** The class's saved recordings, newest first. */
export async function listRecordings(webinarId: string, env: DailyEnv = process.env as DailyEnv, fetcher: Fetch = fetch): Promise<DailyResult<RecordingItem[]>> {
  const res = await call<{ data?: Array<{ id: string; start_ts?: number; duration?: number; status?: string }> }>(`/recordings?room_name=${encodeURIComponent(roomNameFor(webinarId))}&limit=20`, {}, env, fetcher);
  if (!res.ok) return res.code === "not_found" ? { ok: true, value: [] } : res;
  const items = (res.value.data ?? []).map((r) => ({
    id: String(r.id),
    startedAt: typeof r.start_ts === "number" ? new Date(r.start_ts * 1000).toISOString() : null,
    minutes: typeof r.duration === "number" ? Math.round(r.duration / 60) : null,
    status: String(r.status ?? "unknown"),
  }));
  return { ok: true, value: items.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))) };
}

/** A download link for one recording (Daily makes it short-lived). Only for a recording of this class's room. */
export async function recordingLink(webinarId: string, recordingId: string, env: DailyEnv = process.env as DailyEnv, fetcher: Fetch = fetch): Promise<DailyResult<string>> {
  if (!/^[a-zA-Z0-9-]{8,64}$/.test(recordingId)) return { ok: false, code: "not_found" };
  const mine = await listRecordings(webinarId, env, fetcher);
  if (!mine.ok) return mine;
  if (!mine.value.some((r) => r.id === recordingId)) return { ok: false, code: "not_found" };
  const res = await call<{ download_link?: string }>(`/recordings/${recordingId}/access-link`, {}, env, fetcher);
  if (!res.ok) return res;
  return res.value.download_link ? { ok: true, value: res.value.download_link } : { ok: false, code: "refused" };
}

// ── Who is in the room ───────────────────────────────────────────────────

/** How many people are in the room now, and their pass ids (Daily's user_id: a room entry or a teammate's id). */
export async function roomPresence(webinarId: string, env: DailyEnv = process.env as DailyEnv, fetcher: Fetch = fetch): Promise<DailyResult<{ count: number; ids: string[] }>> {
  const res = await call<{ total_count?: number; data?: Array<{ userId?: string | null; user_id?: string | null }> }>(`/rooms/${roomNameFor(webinarId)}/presence`, {}, env, fetcher);
  if (!res.ok) return res.code === "not_found" ? { ok: true, value: { count: 0, ids: [] } } : res;
  const data = res.value.data ?? [];
  return { ok: true, value: { count: res.value.total_count ?? data.length, ids: data.map((p) => p.userId ?? p.user_id ?? "").filter(Boolean) } };
}
