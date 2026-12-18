import type { SupabaseClient } from "@supabase/supabase-js";
import type { sanitizeAttribution } from "../ads/capture";
import { consentHash, FOLLOWUP_CONSENT, type PassKind } from "./room/door";
import type { Webinar } from "./types";

// The door of a live class on the server (migration 0045, room/door.ts).
// Public and written with the service role, after the route's checks: one
// row per phone per class in webinar_room_entries. A phone that matches the
// class's registration links the two. Attendance requires observed video
// time in an active class. Any other phone is a walk-in.

type Row = Record<string, unknown>;

export interface DoorEntry {
  firstName: string;
  phone: string;
  locale: "en" | "es";
  followupConsent: boolean;
  attribution: ReturnType<typeof sanitizeAttribution>;
}

export interface EnterResult {
  entryId: string;
  /** The phone matched this class's registration. */
  registered: boolean;
  /** This phone had already come through the door for this class. */
  returning: boolean;
  firstName: string;
}

/** The person a pass names, for "Continue as Rosa (•••• 0142)". Never leaves the server with the full phone. */
export async function personForPass(db: SupabaseClient, webinarId: string, pass: { kind: PassKind; id: string }): Promise<{ firstName: string; phone: string; locale: "en" | "es" } | null> {
  const table = pass.kind === "reg" ? "webinar_registrations" : "webinar_room_entries";
  const { data, error } = await db.from(table).select("first_name, phone_e164, locale").eq("id", pass.id).eq("webinar_id", webinarId).maybeSingle();
  if (error) throw new Error(`${table}: ${error.message}`);
  if (!data) return null;
  const r = data as Row;
  return { firstName: String(r.first_name ?? "").split(/\s+/)[0] ?? "", phone: String(r.phone_e164), locale: r.locale === "en" ? "en" : "es" };
}

export async function enterRoom(db: SupabaseClient, webinar: Pick<Webinar, "id">, entry: DoorEntry, meta: { ip: string | null; userAgent: string | null }, now: Date = new Date()): Promise<EnterResult> {
  const { data, error } = await db.rpc("webinar_enter", {
    p_input: JSON.stringify({
      webinar_id: webinar.id, first_name: entry.firstName, phone_e164: entry.phone,
      locale: entry.locale, attribution: entry.attribution ?? {}, at: now.toISOString(),
      followup_consent: entry.followupConsent,
      ...(entry.followupConsent ? {
        consent_version: FOLLOWUP_CONSENT.version,
        consent_text_hash: consentHash(FOLLOWUP_CONSENT, entry.locale),
        consent_ip: meta.ip?.slice(0, 64) ?? null,
        consent_user_agent: meta.userAgent?.slice(0, 300) ?? null,
      } : {}),
    }),
  });
  if (error) throw new Error("Could not save the room entry");
  if (!data) throw new RoomClosed();
  return data as EnterResult;
}

export class RoomClosed extends Error {}

export async function recordVideoPresence(db: SupabaseClient, webinarId: string, entryId: string, playing: boolean, now = new Date()): Promise<boolean> {
  const { data, error } = await db.rpc("webinar_presence", { p_webinar: webinarId, p_entry: entryId, p_at: now.toISOString(), p_playing: playing });
  if (error) throw new Error("Could not record class presence");
  return data === true;
}
