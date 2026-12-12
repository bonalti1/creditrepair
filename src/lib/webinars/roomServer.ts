import type { SupabaseClient } from "@supabase/supabase-js";
import type { sanitizeAttribution } from "../ads/capture";
import { consentHash, FOLLOWUP_CONSENT, type PassKind } from "./room/door";
import type { Webinar } from "./types";

// The door of a live class on the server (migration 0045, room/door.ts).
// Public and written with the service role, after the route's checks: one
// row per phone per class in webinar_room_entries. A phone that matches the
// class's registration links the two and marks the registration as attended
// (source "room"); any other phone is a walk-in.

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
  const at = now.toISOString();
  const { data: reg, error: regError } = await db.from("webinar_registrations").select("id, attended, attendance_source").eq("webinar_id", webinar.id).eq("phone_e164", entry.phone).maybeSingle();
  if (regError) throw new Error(`webinar_registrations: ${regError.message}`);
  const registrationId = reg ? String((reg as Row).id) : null;
  const consent = entry.followupConsent
    ? { followup_consent: true, consent_version: FOLLOWUP_CONSENT.version, consent_text_hash: consentHash(FOLLOWUP_CONSENT, entry.locale), consent_ip: meta.ip?.slice(0, 64) ?? null, consent_user_agent: meta.userAgent?.slice(0, 300) ?? null }
    : {};

  let result: EnterResult;
  const { data: inserted, error } = await db
    .from("webinar_room_entries")
    .insert({ webinar_id: webinar.id, registration_id: registrationId, first_name: entry.firstName, phone_e164: entry.phone, locale: entry.locale, attribution: entry.attribution ?? {}, first_entered_at: at, last_entered_at: at, ...consent })
    .select("id")
    .single();
  if (!error) {
    result = { entryId: String((inserted as Row).id), registered: registrationId !== null, returning: false, firstName: entry.firstName };
  } else if (error.code === "23505") {
    // The same phone again (a rejoin, another device): count it; a consent given now is added, one given before stays.
    const { data: prior, error: priorError } = await db.from("webinar_room_entries").select("id, entries, followup_consent, registration_id, first_name").eq("webinar_id", webinar.id).eq("phone_e164", entry.phone).single();
    if (priorError) throw new Error(`webinar_room_entries: ${priorError.message}`);
    const p = prior as Row;
    const patch: Row = { entries: Math.min(1000, Number(p.entries ?? 1) + 1), last_entered_at: at };
    if (!p.registration_id && registrationId) patch.registration_id = registrationId;
    if (!p.followup_consent && entry.followupConsent) Object.assign(patch, consent);
    const { error: updateError } = await db.from("webinar_room_entries").update(patch).eq("id", String(p.id));
    if (updateError) throw new Error(`webinar_room_entries: ${updateError.message}`);
    result = { entryId: String(p.id), registered: registrationId !== null, returning: true, firstName: String(p.first_name ?? entry.firstName) };
  } else {
    throw new Error(`webinar_room_entries: ${error.message}`);
  }

  // Registered and came. Minutes come later from the room's own join and leave events (room/presence.ts).
  if (reg && !(reg as Row).attended) {
    const source = (reg as Row).attendance_source ?? "room";
    const { error: attendError } = await db.from("webinar_registrations").update({ attended: true, attendance_source: source }).eq("id", registrationId!);
    if (attendError) throw new Error(`webinar_registrations: ${attendError.message}`);
  }
  return result;
}
