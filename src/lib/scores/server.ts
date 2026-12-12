import type { SupabaseClient } from "@supabase/supabase-js";
import { scoreHistorySetting, type ScoreHistorySetting } from "./clientSetting";
import { cleanScores, mergeScoreHistory, SCORE_BUREAUS, type BureauScores, type ManualScoreEntry, type ReportScorePoint, type ScoreHistoryPoint } from "./history";

// Score history on the server (migration 0047, src/lib/scores/history.ts):
// the stored reports' scores, the team's dated entries, and the switch
// «Show score history to clients».
//
// `db` is whichever connection the caller holds: the client's own (row level
// security shows them their rows) or the service role after the staff route
// checked the member's capability and scope.

type Row = Record<string, unknown>;

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());
const day = (v: unknown): string => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));
const text = (v: unknown): string | null => (typeof v === "string" && v.trim() ? v.trim() : null);

/** The three bureau scores a stored report carries (report_pulls.raw). */
export function scoresOfRaw(raw: unknown): BureauScores {
  const bureaus = (raw as { bureaus?: Record<string, { score?: unknown } | undefined> } | null)?.bureaus ?? {};
  return cleanScores(Object.fromEntries(SCORE_BUREAUS.map((b) => [b, bureaus[b]?.score])));
}

/** One score_entries row as an entry. */
export function scoreEntryFromRow(row: Row): ManualScoreEntry {
  return {
    id: String(row.id),
    date: day(row.entry_date),
    scores: cleanScores({ equifax: row.equifax, experian: row.experian, transunion: row.transunion }),
    note: text(row.note),
    source: "manual",
    createdBy: text(row.created_by_name) ?? "—",
    createdAt: iso(row.created_at),
    updatedBy: text(row.updated_by_name),
    updatedAt: row.updated_at ? iso(row.updated_at) : null,
  };
}

const ENTRY_COLUMNS = "id, entry_date, equifax, experian, transunion, note, created_by_name, created_at, updated_by_name, updated_at";

/** The client's standing entries (not removed), oldest first. */
export async function loadScoreEntries(db: SupabaseClient, userId: string): Promise<ManualScoreEntry[]> {
  const { data, error } = await db.from("score_entries").select(ENTRY_COLUMNS).eq("user_id", userId).is("removed_at", null).order("entry_date", { ascending: true }).limit(200);
  if (error) throw new Error(`score_entries: ${error.message}`);
  return ((data as Row[] | null) ?? []).map(scoreEntryFromRow);
}

/** The scores of the client's stored reports, oldest first (at most the newest `limit`). */
export async function loadReportScorePoints(db: SupabaseClient, userId: string, limit = 36): Promise<ReportScorePoint[]> {
  const { data, error } = await db.from("report_pulls").select("pulled_at, raw").eq("user_id", userId).order("pulled_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`report_pulls: ${error.message}`);
  return ((data as Row[] | null) ?? []).reverse().map((row) => ({ date: String(row.pulled_at).slice(0, 10), scores: scoresOfRaw(row.raw) }));
}

/** The whole history the team sees on a client's page. */
export async function loadStaffScoreHistory(db: SupabaseClient, clientId: string): Promise<ScoreHistoryPoint[]> {
  const [reports, entries] = await Promise.all([loadReportScorePoints(db, clientId), loadScoreEntries(db, clientId)]);
  return mergeScoreHistory(reports, entries);
}

export interface ScoreEntryInput {
  clientId: string;
  /** The entry to change; absent: a new one (or the standing entry of that date). */
  id?: string | null;
  date: string;
  scores: BureauScores;
  note: string | null;
}

export type SaveResult = { ok: true; entry: ManualScoreEntry } | { ok: false; code: "not_found" | "invalid"; message: string };

/**
 * Adds a dated entry, or changes one. A new entry on a date that already has
 * one changes that one (one entry per client per date). Who and when are kept
 * by the database (score_entries_guard).
 */
export async function saveScoreEntry(db: SupabaseClient, actor: { userId: string; name: string }, input: ScoreEntryInput): Promise<SaveResult> {
  const scores = cleanScores(input.scores);
  if (!SCORE_BUREAUS.some((b) => scores[b] !== undefined)) return { ok: false, code: "invalid", message: "At least one score from 300 to 850." };
  const name = actor.name.trim().slice(0, 80) || "Equipo";
  const values = {
    entry_date: input.date,
    equifax: scores.equifax ?? null,
    experian: scores.experian ?? null,
    transunion: scores.transunion ?? null,
    note: input.note?.trim() ? input.note.trim().slice(0, 280) : null,
  };
  let targetId = input.id ?? null;
  if (!targetId) {
    const { data } = await db.from("score_entries").select("id").eq("user_id", input.clientId).eq("entry_date", input.date).is("removed_at", null).maybeSingle();
    targetId = data ? String((data as Row).id) : null;
  }
  if (targetId) {
    const { data, error } = await db
      .from("score_entries")
      .update({ ...values, updated_by: actor.userId, updated_by_name: name })
      .eq("id", targetId)
      .eq("user_id", input.clientId)
      .is("removed_at", null)
      .select(ENTRY_COLUMNS)
      .maybeSingle();
    if (error) {
      if (/duplicate|unique/i.test(error.message)) return { ok: false, code: "invalid", message: "There is already an entry on that date." };
      throw new Error(`score_entries: ${error.message}`);
    }
    if (!data) return { ok: false, code: "not_found", message: "No such entry." };
    return { ok: true, entry: scoreEntryFromRow(data as Row) };
  }
  const { data, error } = await db
    .from("score_entries")
    .insert({ ...values, user_id: input.clientId, source: "manual", created_by: actor.userId, created_by_name: name })
    .select(ENTRY_COLUMNS)
    .single();
  if (error) throw new Error(`score_entries: ${error.message}`);
  return { ok: true, entry: scoreEntryFromRow(data as Row) };
}

/** Marks an entry removed (who and when). The row stays. */
export async function removeScoreEntry(db: SupabaseClient, actor: { userId: string; name: string }, clientId: string, id: string): Promise<boolean> {
  const { data, error } = await db
    .from("score_entries")
    .update({ removed_by: actor.userId, removed_by_name: actor.name.trim().slice(0, 80) || "Equipo", removed_at: new Date().toISOString() })
    .eq("id", id)
    .eq("user_id", clientId)
    .is("removed_at", null)
    .select("id")
    .maybeSingle();
  if (error) throw new Error(`score_entries: ${error.message}`);
  return Boolean(data);
}

// ── «Show score history to clients» ───────────────────────────────────────

export async function loadScoreHistorySetting(db: SupabaseClient): Promise<ScoreHistorySetting> {
  const { data, error } = await db.from("score_history_setting_changes").select("shown, changed_by_name, changed_at").order("seq", { ascending: false }).limit(20);
  if (error) throw new Error(`score_history_setting_changes: ${error.message}`);
  return scoreHistorySetting(((data as Row[] | null) ?? []).map((r) => ({ shown: r.shown === true, at: iso(r.changed_at), by: text(r.changed_by_name) ?? "—" })));
}

/** Turns it on or off (a new record each time: the history is kept). Returns the state after. */
export async function setScoreHistorySetting(db: SupabaseClient, shown: boolean, actor: { userId: string; name: string }, now: Date = new Date()): Promise<ScoreHistorySetting> {
  const { error } = await db
    .from("score_history_setting_changes")
    .insert({ shown, changed_by: actor.userId, changed_by_name: actor.name.trim().slice(0, 80) || "Equipo", changed_at: now.toISOString() });
  if (error) throw new Error(`score_history_setting_changes: ${error.message}`);
  return loadScoreHistorySetting(db);
}

/**
 * Whether the client's Home shows the history, read through the client's own
 * connection (public.score_history_shown()). Off when it cannot be read: the
 * plain current numbers are always safe to show.
 */
export async function scoreHistoryShownFor(db: SupabaseClient): Promise<boolean> {
  try {
    const { data, error } = await db.rpc("score_history_shown");
    return !error && data === true;
  } catch {
    return false;
  }
}
