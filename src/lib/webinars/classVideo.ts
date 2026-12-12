import type { SupabaseClient } from "@supabase/supabase-js";
import { dailyConfigured, joinPass, setRecording, type DailyEnv, type DailyResult, type Fetch, type JoinPass, type RecordingOutcome } from "./daily";
import type { RoomRole } from "./room/roles";
import type { Webinar } from "./types";

// The class's video, joined to the class's state (docs/WEBINAR-STEP3.md): who
// gets which pass, and the recording following "Record the class".

type Db = SupabaseClient;
type Row = Record<string, unknown>;

/** A viewer's pass: an attendee (watch only), or a guest while the team has them on stage. */
export async function viewerPass(
  db: Db,
  webinar: Pick<Webinar, "id" | "startsAt" | "durationMinutes">,
  person: { entryId: string; firstName: string },
  now = new Date(),
  env?: DailyEnv,
  fetcher?: Fetch,
): Promise<DailyResult<JoinPass>> {
  const { data: hand } = await db.from("webinar_class_hands").select("state").eq("webinar_id", webinar.id).eq("entry_id", person.entryId).maybeSingle();
  const role: RoomRole = (hand as Row | null)?.state === "on_stage" ? "guest" : "attendee";
  return joinPass(webinar, { role, personId: person.entryId, firstName: person.firstName || "Guest", lastName: null }, now, env, fetcher);
}

/** A teammate's pass: the host (administrators) or a cohost (everyone else on the webinar team). */
export function staffPass(
  webinar: Pick<Webinar, "id" | "startsAt" | "durationMinutes">,
  member: { userId: string; name: string; admin: boolean },
  now = new Date(),
  env?: DailyEnv,
  fetcher?: Fetch,
): Promise<DailyResult<JoinPass>> {
  const [first, ...rest] = (member.name || "Credalti").trim().split(/\s+/);
  return joinPass(webinar, { role: member.admin ? "host" : "cohost", personId: member.userId, firstName: first || "Credalti", lastName: rest.join(" ") || null }, now, env, fetcher);
}

/** What the recording should be now: on while the class runs with "Record the class" on. */
export async function wantedRecording(db: Db, webinarId: string): Promise<boolean> {
  const { data } = await db.from("webinar_class_state").select("recording, started_at, ended_at").eq("webinar_id", webinarId).maybeSingle();
  const s = data as Row | null;
  return Boolean(s && s.recording && s.started_at && !s.ended_at);
}

/** Makes Daily's recording match the class: called after start, end, the switch, and when a teammate joins the room. */
export async function syncRecording(db: Db, webinarId: string, env: DailyEnv = process.env as DailyEnv, fetcher?: Fetch): Promise<DailyResult<RecordingOutcome> | null> {
  if (!dailyConfigured(env)) return null;
  return setRecording(webinarId, await wantedRecording(db, webinarId), env, fetcher);
}
