import type { SupabaseClient } from "@supabase/supabase-js";
import { confirmMail } from "./completion";
import { POSTED_EVENTS } from "./evidence";
import { recordResolution } from "../autopilot/resolutions";
import { queueStatus } from "../autopilot/store";
import type { FurnisherChange, FurnisherEntry, FurnisherField } from "./furnishers";
import { eventRecord, mailState, type LobWebhookEvent } from "./tracking";
import type { MailClass, MailEventKind, MailEventRecord, MailStatus } from "./types";

// Mail on the server: reading the address book from the database, and
// recording what Lob reports about a letter (POST /api/webhooks/lob).
//
// Recording an event is written against a small store interface, so the rules
// (each event once, a status computed from all of them, a returned letter
// announced once) are tested without a database; supabaseMailStore is the
// real store, over the tables of migration 0013.

type Row = Record<string, unknown>;
const text = (v: unknown): string => (typeof v === "string" ? v : v == null ? "" : String(v));
const textOrNull = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v : null);
const lines = (v: unknown): string[] => (Array.isArray(v) ? v.map(text).filter(Boolean) : []);

/** A furnishers row as an address book entry. The history is loaded separately (furnisher_changes). */
export function furnisherFromRow(row: Row): FurnisherEntry {
  return {
    id: text(row.id),
    name: text(row.name),
    aliases: lines(row.aliases),
    addressLines: lines(row.address_lines),
    phone: textOrNull(row.phone),
    notes: textOrNull(row.notes),
    source: textOrNull(row.source),
    verifiedOn: textOrNull(row.verified_on)?.slice(0, 10) ?? null,
    updatedAt: text(row.updated_at),
    updatedBy: text(row.updated_by_name) || "equipo",
    history: [],
  };
}

const HISTORY_FIELD: Record<string, FurnisherField> = {
  name: "name",
  aliases: "aliases",
  address_lines: "addressLines",
  phone: "phone",
  notes: "notes",
  source: "source",
  verified_on: "verifiedOn",
};
const shown = (value: unknown): string => (Array.isArray(value) ? value.map(text).join(" · ") : value == null ? "" : String(value));

/**
 * A furnisher_changes row (written by the furnishers_history trigger,
 * migration 0013) as a history line: {"address_lines": {"from": …, "to": …}}
 * becomes the same field-by-field list the demo keeps (furnishers.ts).
 */
export function furnisherChangeFromRow(row: Row): FurnisherChange {
  const diff = (row.changes as Record<string, { from?: unknown; to?: unknown } | null> | null) ?? {};
  return {
    at: new Date(text(row.changed_at)).toISOString(),
    by: text(row.changed_by_name) || "equipo",
    changes: Object.entries(diff).flatMap(([column, value]) => {
      const field = HISTORY_FIELD[column];
      if (!field) return [];
      const from = shown(value?.from);
      const to = shown(value?.to);
      return from === to ? [] : [{ field, from, to }];
    }),
  };
}

// ── Recording events ────────────────────────────────────────────────────

export interface TrackedLetter {
  id: string;
  userId: string;
  mailClass: MailClass;
  mailStatus: MailStatus;
  mailedAt: string | null;
}

export interface MailEventRow {
  provider: "lob";
  providerEventId: string;
  letterId: string;
  userId: string;
  eventType: string;
  kind: MailEventKind;
  mailStatus: MailStatus | null;
  occurredAt: string;
  trackingNumber: string | null;
  location: string | null;
  detail: string | null;
}

export interface LetterMailUpdate {
  postedAt?: string;
  mailStatus: MailStatus;
  trackingNumber: string | null;
  deliveredAt: string | null;
  returnedAt: string | null;
  returnReason: string | null;
}

export interface MailStore {
  /** The letter Lob calls `lobId`, or null when it is not one of ours. */
  findLetter(lobId: string): Promise<TrackedLetter | null>;
  /** Inserts the event; "duplicate" when that provider event id is already on record. */
  insertEvent(row: MailEventRow): Promise<"inserted" | "duplicate">;
  /** Every event on record for the letter. */
  listEvents(letterId: string): Promise<MailEventRecord[]>;
  updateLetter(letterId: string, update: LetterMailUpdate): Promise<void>;
  /** Writes the "letter returned" record staff are alerted from. Called once per letter. */
  recordReturned(letter: TrackedLetter, update: LetterMailUpdate): Promise<void>;
  /** A certified letter was delivered: tell the client (the autopilot's status message, once per letter). */
  recordDelivered?(letter: TrackedLetter, update: LetterMailUpdate): Promise<void>;
}

export type RecordOutcome =
  | { outcome: "not_a_letter_event" }
  | { outcome: "unknown_letter" }
  | { outcome: "recorded" | "duplicate"; status: MailStatus; returnedNow: boolean };

/**
 * Records one Lob event. Safe to repeat: the event is stored once (the
 * database's unique provider event id), and the letter's status is always
 * recomputed from every stored event, so a retried delivery that failed half
 * way finishes the job, and events arriving out of order end in the right
 * status.
 */
export async function recordLobEvent(store: MailStore, event: LobWebhookEvent): Promise<RecordOutcome> {
  const record = eventRecord(event);
  if (!record) return { outcome: "not_a_letter_event" };
  const letter = await store.findLetter(event.letterId);
  if (!letter) return { outcome: "unknown_letter" };

  const inserted = await store.insertEvent({
    provider: "lob",
    providerEventId: event.eventId,
    letterId: letter.id,
    userId: letter.userId,
    eventType: event.eventType,
    kind: record.kind,
    mailStatus: record.status,
    occurredAt: record.at,
    trackingNumber: event.trackingNumber,
    location: record.location ?? null,
    detail: record.detail ?? null,
  });

  const events = await store.listEvents(letter.id);
  const posting = events.filter((e) => POSTED_EVENTS.has(e.kind) && Date.parse(e.at) <= Date.now()).sort((a, b) => a.at.localeCompare(b.at))[0];
  const state = mailState(events, !!posting || !!letter.mailedAt);
  const update: LetterMailUpdate = {
    ...(posting ? { postedAt: posting.at } : {}),
    mailStatus: state.status,
    trackingNumber: event.trackingNumber,
    deliveredAt: state.deliveredAt,
    returnedAt: state.returnedAt,
    returnReason: state.returnReason,
  };
  await store.updateLetter(letter.id, update);

  const back = (s: MailStatus) => s === "returned" || s === "undeliverable";
  const returnedNow = back(state.status) && !back(letter.mailStatus);
  if (returnedNow) await store.recordReturned(letter, update);
  if (state.status === "delivered" && letter.mailClass !== "first_class" && store.recordDelivered) await store.recordDelivered(letter, update);
  return { outcome: inserted === "inserted" ? "recorded" : "duplicate", status: state.status, returnedNow };
}

// ── The database store ──────────────────────────────────────────────────

const STATUSES: readonly MailStatus[] = ["not_sent", "in_transit", "delivered", "returned", "undeliverable"];
const asStatus = (v: unknown): MailStatus | null => STATUSES.find((s) => s === v) ?? null;

/** The store over letters, mail_events and events (service role). Throws on any database error. */
export function supabaseMailStore(db: SupabaseClient): MailStore {
  return {
    async findLetter(lobId) {
      const { data, error } = await db
        .from("letters")
        .select("id, user_id, mail_class, mail_status, mailed_at")
        .eq("lob_id", lobId)
        .eq("mail_provider", "lob")
        .eq("mail_live", true)
        .maybeSingle();
      if (error) throw new Error(`letters: ${error.message}`);
      if (!data) return null;
      const row = data as Row;
      return {
        id: text(row.id),
        userId: text(row.user_id),
        mailClass: (textOrNull(row.mail_class) as MailClass | null) ?? "first_class",
        mailStatus: asStatus(row.mail_status) ?? "not_sent",
        mailedAt: textOrNull(row.mailed_at),
      };
    },
    async insertEvent(row) {
      const { error } = await db.from("mail_events").insert({
        provider: row.provider,
        provider_event_id: row.providerEventId,
        letter_id: row.letterId,
        user_id: row.userId,
        event_type: row.eventType,
        kind: row.kind,
        mail_status: row.mailStatus,
        occurred_at: row.occurredAt,
        tracking_number: row.trackingNumber,
        location: row.location,
        detail: row.detail,
      });
      if (!error) return "inserted";
      // unique_violation: this event is already on record.
      if (error.code === "23505") return "duplicate";
      throw new Error(`mail_events: ${error.message}`);
    },
    async listEvents(letterId) {
      const { data, error } = await db
        .from("mail_events")
        .select("provider_event_id, occurred_at, kind, mail_status, location, detail")
        .eq("letter_id", letterId);
      if (error) throw new Error(`mail_events: ${error.message}`);
      return ((data as Row[] | null) ?? []).map((row) => ({
        id: text(row.provider_event_id),
        at: new Date(text(row.occurred_at)).toISOString(),
        kind: text(row.kind) as MailEventKind,
        status: asStatus(row.mail_status),
        location: textOrNull(row.location),
        detail: textOrNull(row.detail),
      }));
    },
    async updateLetter(letterId, update) {
      const { data, error } = await db
        .from("letters")
        .update({
          mail_status: update.mailStatus,
          ...(update.trackingNumber ? { tracking_number: update.trackingNumber } : {}),
          delivered_at: update.deliveredAt,
          returned_at: update.returnedAt,
          return_reason: update.returnReason,
          mail_updated_at: new Date().toISOString(),
          ...(update.postedAt ? { status: update.mailStatus === "delivered" ? "delivered" : "mailed", mailed_at: update.postedAt } : {}),
        })
        .eq("id", letterId).eq("mail_live", true)
        .select("round_id, user_id, remail_of, target_name").maybeSingle();
      if (error) throw new Error(`letters: ${error.message}`);
      if (!data || !update.postedAt) return;
      if (data.remail_of) {
        const { data: round, error: roundError } = await db.from("attack_rounds").select("round_number").eq("id", data.round_id).single();
        if (roundError) throw new Error(roundError.message);
        const original = String(data.remail_of);
        await recordResolution(db, { userId: data.user_id, kind: "letter_remailed", detail: { letterId: original, remailId: letterId, recipient: data.target_name }, dedupeKey: `letter_remailed:${original}`, at: new Date() });
        await queueStatus(db, data.user_id, { kind: "letter_remailed", letterId: original, recipient: data.target_name, roundNumber: round.round_number });
      } else {
        await confirmMail(db, data.round_id);
      }
    },
    async recordReturned(letter, update) {
      const { error } = await db.from("events").insert({
        user_id: letter.userId,
        kind: "letter_returned",
        payload: { letterId: letter.id, status: update.mailStatus, reason: update.returnReason, at: update.returnedAt },
      });
      if (error) throw new Error(`events: ${error.message}`);
    },
    async recordDelivered(letter, update) {
      const { data } = await db.from("letters").select("target_name").eq("id", letter.id).maybeSingle();
      const recipient = text((data as Row | null)?.target_name) || "el destinatario";
      // Queued once per letter (its dedupe key), whatever Lob repeats.
      await queueStatus(db, letter.userId, { kind: "certified_delivered", letterId: letter.id, recipient, deliveredAt: update.deliveredAt ?? new Date().toISOString() });
    },
  };
}
