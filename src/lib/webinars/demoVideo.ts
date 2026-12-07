import { randomUUID, timingSafeEqual } from "node:crypto";
import { dailyConfigured, joinPass, listRecordings, recordingLink, roomPresence, setRecording, type DailyEnv, type DailyResult, type Fetch, type JoinPass } from "./daily";

// The demo's live room (docs/WEBINAR-STEP3.md, "The demo's live room"): real
// Daily video on a site that has no database yet. The demo has no login, so:
//   - only someone who knows DEMO_VIDEO_CODE can join as the host (camera,
//     mic, screen, recording);
//   - anyone on the demo class page gets a watch-only pass, and only while a
//     host is in the room, so an open tab never spends minutes on an empty room;
//   - without DAILY_API_KEY and DEMO_VIDEO_CODE (8+ characters) the demo stays
//     the sample it was. On a site with the database this is all switched off.

export const DEMO_ROOM_ID = "demo-live";
/** The host's pass id: the viewers' screens look for it to know a host is in. */
export const DEMO_HOST_ID = "team-demo-host";
const ROOM_HOURS = 4;

export type DemoEnv = DailyEnv & { DEMO_VIDEO_CODE?: string };

export function demoVideoReady(env: DemoEnv = process.env as DemoEnv): boolean {
  return dailyConfigured(env) && (env.DEMO_VIDEO_CODE ?? "").trim().length >= 8;
}

export function hostCodeMatches(code: unknown, env: DemoEnv = process.env as DemoEnv): boolean {
  const want = (env.DEMO_VIDEO_CODE ?? "").trim();
  if (want.length < 8 || typeof code !== "string") return false;
  const a = Buffer.from(code.trim());
  const b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** The demo room as a class: started on the hour, running ROOM_HOURS, so the room and its passes keep rolling forward. */
export function demoRoomClass(now: Date): { id: string; startsAt: string; durationMinutes: number } {
  const start = new Date(now);
  start.setUTCMinutes(0, 0, 0);
  return { id: DEMO_ROOM_ID, startsAt: start.toISOString(), durationMinutes: ROOM_HOURS * 60 };
}

export function demoHostPass(name: string, now = new Date(), env: DemoEnv = process.env as DemoEnv, fetcher: Fetch = fetch): Promise<DailyResult<JoinPass>> {
  const [first, ...rest] = (name.trim() || "Host").slice(0, 40).split(/\s+/);
  return joinPass(demoRoomClass(now), { role: "host", personId: DEMO_HOST_ID, firstName: first!, lastName: rest.join(" ") || null }, now, env, fetcher);
}

/** A watch-only pass, or "waiting" while no host is in the room. */
export async function demoViewerPass(firstName: string, now = new Date(), env: DemoEnv = process.env as DemoEnv, fetcher: Fetch = fetch): Promise<DailyResult<JoinPass | "waiting">> {
  const here = await roomPresence(DEMO_ROOM_ID, env, fetcher);
  if (!here.ok) return here;
  if (!here.value.ids.includes(DEMO_HOST_ID)) return { ok: true, value: "waiting" };
  const name = firstName.trim().slice(0, 30) || "Guest";
  return joinPass(demoRoomClass(now), { role: "attendee", personId: `viewer-${randomUUID().slice(0, 12)}`, firstName: name, lastName: null }, now, env, fetcher);
}

export const demoRecording = (on: boolean, env: DemoEnv = process.env as DemoEnv, fetcher: Fetch = fetch) => setRecording(DEMO_ROOM_ID, on, env, fetcher);
export const demoRecordings = (env: DemoEnv = process.env as DemoEnv, fetcher: Fetch = fetch) => listRecordings(DEMO_ROOM_ID, env, fetcher);
export const demoRecordingLink = (id: string, env: DemoEnv = process.env as DemoEnv, fetcher: Fetch = fetch) => recordingLink(DEMO_ROOM_ID, id, env, fetcher);
