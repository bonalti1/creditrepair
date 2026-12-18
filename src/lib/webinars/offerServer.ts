import type { SupabaseClient } from "@supabase/supabase-js";
import { allPages, inBatches } from "../live/paging";
import { sha256Hex } from "../agreement/sha256";
import { shortName } from "./register";
import { liveGoalOf, offerState, phoneLast4, type KnownRegistrant, type OfferState, type OfferTap } from "./offer";
import { registrationFromRow, type Actor } from "./server";
import { readDemoRegistrantToken, registrantSecret, verifyRegistrantToken } from "./offerToken";
import type { Served, WebinarPlatform } from "./types";

// The «Fix my credit» button on the server (migration 0048, docs/WEBINARS.md):
// the host's switch, the taps, and the registrant /live already knows. Every
// write uses the service role: the switch after the route checked
// webinars.view, a tap from the public short link.

type Row = Record<string, unknown>;

async function rows(query: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<Row[]> {
  const { data, error } = await query;
  if (error) throw new Error(`${what}: ${error.message}`);
  return (data as Row[] | null) ?? [];
}

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

// ── The switch ───────────────────────────────────────────────────────────

export async function loadOfferState(db: SupabaseClient, webinarId: string): Promise<OfferState> {
  const list = await rows(db.from("webinar_offer_switches").select("shown, at, by_name").eq("webinar_id", webinarId).order("at", { ascending: false }).limit(20), "webinar_offer_switches");
  return offerState(list.map((r) => ({ shown: r.shown === true, at: iso(r.at), by: shortName(String(r.by_name ?? ""), null) || "—" })));
}

/** Turns the offer on or off (a new record each time: the history is kept). Returns the state after. */
export async function setOfferShown(db: SupabaseClient, webinarId: string, shown: boolean, actor: Actor, now: Date = new Date()): Promise<OfferState> {
  const { error } = await db.from("webinar_offer_switches").insert({ webinar_id: webinarId, shown, by_user: actor.userId, by_name: actor.name.slice(0, 80) || "Equipo", at: now.toISOString() });
  if (error) throw new Error(`webinar_offer_switches: ${error.message}`);
  return loadOfferState(db, webinarId);
}

// ── Taps ─────────────────────────────────────────────────────────────────

/** The SHA-256 of the browser's random id with the webinar's: the same browser counts once per webinar, and the id itself is never stored. */
export function visitorHash(webinarId: string, visitorId: string): string {
  return sha256Hex(`credalti-offer-tap:v1:${webinarId}:${visitorId}`);
}

/** Records a tap; a second tap from the same browser on the same webinar is not counted again. */
export async function recordOfferTap(db: SupabaseClient, tap: { webinarId: string; visitorId: string; phase: OfferTap["phase"]; platform: WebinarPlatform | null; offerShown: boolean; registered: boolean; now: Date }): Promise<"counted" | "already"> {
  const { error } = await db.from("webinar_offer_taps").insert({
    webinar_id: tap.webinarId,
    visitor_hash: visitorHash(tap.webinarId, tap.visitorId),
    phase: tap.phase,
    platform: tap.platform,
    offer_shown: tap.offerShown,
    registered: tap.registered,
    at: tap.now.toISOString(),
  });
  if (error) {
    if (error.code === "23505" || /duplicate|unique/i.test(error.message)) return "already";
    throw new Error(`webinar_offer_taps: ${error.message}`);
  }
  return "counted";
}

/** The taps of these webinars (only the facts: when, the phase, the platform). */
export async function loadOfferTaps(reader: SupabaseClient, webinarIds: readonly string[]): Promise<OfferTap[]> {
  if (webinarIds.length === 0) return [];
  const list = await inBatches(webinarIds, (ids) => allPages("id", (after, limit) => {
    let q = reader.from("webinar_offer_taps").select("id, webinar_id, at, phase, platform, offer_shown, registered").in("webinar_id", ids);
    if (after) q = q.gt("id", after);
    return rows(q.order("id").limit(limit), "webinar_offer_taps");
  }));
  return list.map((r) => ({
    webinarId: String(r.webinar_id),
    at: iso(r.at),
    phase: r.phase === "live" || r.phase === "replay" ? r.phase : "before",
    platform: (typeof r.platform === "string" ? r.platform : null) as WebinarPlatform | null,
    offerShown: r.offer_shown === true,
    registered: r.registered === true,
  }));
}

// ── The registrant /live knows ───────────────────────────────────────────

export interface RegistrantOnFile {
  known: KnownRegistrant;
  served: Served;
  /** Server only: used for the /live lead instead of a typed number. */
  phone: string;
  email: string | null;
  webinarId: string;
}

export async function loadRegistrantOnFile(db: SupabaseClient, registrationId: string): Promise<RegistrantOnFile | null> {
  const [row] = await rows(db.from("webinar_registrations").select("*").eq("id", registrationId).limit(1), "webinar_registrations");
  if (!row) return null;
  const r = registrationFromRow(row);
  return {
    known: { firstName: r.firstName.split(/\s+/)[0] ?? r.firstName, phoneLast4: phoneLast4(r.phone), hasEmail: Boolean(r.email), state: r.state, locale: r.locale, goal: liveGoalOf(r.goal) },
    served: r.served,
    phone: r.phone,
    email: r.email,
    webinarId: r.webinarId,
  };
}

/** Who a token stands for: with a database, the registration it signs; in the demo, the sample it carries. Null when it is not ours. */
export async function resolveRegistrant(db: SupabaseClient | null, token: string | null | undefined, env: Record<string, string | undefined> = process.env): Promise<{ known: KnownRegistrant; served: Served; onFile: RegistrantOnFile | null } | null> {
  if (!token) return null;
  if (!db) {
    const demo = readDemoRegistrantToken(token);
    return demo ? { known: { firstName: demo.firstName, phoneLast4: demo.phoneLast4, hasEmail: demo.hasEmail, state: demo.state, locale: demo.locale, goal: demo.goal }, served: demo.served, onFile: null } : null;
  }
  const id = verifyRegistrantToken(token, registrantSecret(env));
  if (!id) return null;
  const onFile = await loadRegistrantOnFile(db, id);
  return onFile ? { known: onFile.known, served: onFile.served, onFile } : null;
}
