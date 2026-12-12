// Score history across the three bureaus (migration 0047, docs/BRAND.md
// «Score history», decided by the owner on 2026-12-11).
//
// Two kinds of dated points make one history:
//
//   - "report": the scores a stored report carried (report_pulls.raw, the
//     monitoring service's VantageScore 3.0). Read-only: they are the report.
//   - "manual": an entry a teammate typed (score_entries), with a date, up to
//     three scores 300–850 and an optional note. Editable and removable by the
//     team, never by the client. Who added or changed it, and when, is kept.
//
// One row per date. A manual entry on the same date as a report overrides that
// report's numbers bureau by bureau (a bureau the entry leaves blank keeps the
// report's number), and the row is the manual entry (editable) marked as
// covering a report too.
//
// The summary per bureau is three plain facts: the first number on file, the
// newest, and the signed difference. No projection, no goal, no adjective:
// the screens show the difference as a neutral "+12" / "−5". The words that
// go with it (the source note and the disclaimer) are the screens'.
//
// Pure functions, no React, safe in the browser and on the server.

export type ScoreBureau = "equifax" | "experian" | "transunion";

export const SCORE_BUREAUS: readonly ScoreBureau[] = ["equifax", "experian", "transunion"];

export const BUREAU_NAME: Record<ScoreBureau, string> = { equifax: "Equifax", experian: "Experian", transunion: "TransUnion" };

/** The score range every model the bureaus use shares. */
export const SCORE_FLOOR = 300;
export const SCORE_CEILING = 850;

export type BureauScores = Partial<Record<ScoreBureau, number>>;

/** A dated set of scores as a report gives it (the shape GET /api/report has always carried). */
export interface ReportScorePoint {
  /** YYYY-MM-DD. */
  date: string;
  scores: BureauScores;
}

/** A teammate's entry (score_entries). */
export interface ManualScoreEntry {
  id: string;
  /** YYYY-MM-DD. */
  date: string;
  scores: BureauScores;
  note: string | null;
  source: "manual";
  createdBy: string;
  createdAt: string;
  updatedBy: string | null;
  updatedAt: string | null;
}

/** One row of the history: a date and its scores. */
export interface ScoreHistoryPoint {
  /** YYYY-MM-DD. */
  date: string;
  scores: BureauScores;
  /** "report": from a stored report (read-only). "manual": typed by the team. */
  source: "report" | "manual";
  /** A manual entry that also covers a report of the same date. */
  overridesReport?: boolean;
  /** The manual entry behind this row (absent for a report row). */
  entry?: ManualScoreEntry;
}

export interface BureauSummary {
  bureau: ScoreBureau;
  /** The first number on file, with its date; null when the bureau has none. */
  start: { date: string; score: number } | null;
  /** The newest number on file, with its date; null when the bureau has none. */
  current: { date: string; score: number } | null;
  /** current minus start; null with fewer than two dated numbers for this bureau. */
  change: number | null;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A valid score: a whole number from 300 to 850. */
export function isScore(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= SCORE_FLOOR && value <= SCORE_CEILING;
}

/** A valid calendar date, YYYY-MM-DD. */
export function isScoreDate(value: unknown): value is string {
  if (typeof value !== "string" || !DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Only the bureaus with a valid score. */
export function cleanScores(scores: Partial<Record<string, unknown>> | null | undefined): BureauScores {
  const out: BureauScores = {};
  for (const bureau of SCORE_BUREAUS) {
    const value = scores?.[bureau];
    if (isScore(value)) out[bureau] = value;
  }
  return out;
}

const hasAny = (scores: BureauScores) => SCORE_BUREAUS.some((b) => scores[b] !== undefined);

/**
 * The history: report points and manual entries, one row per date, oldest
 * first. Points with a bad date or no valid score are left out. Two reports
 * on one date: the later one in the list wins (the newer pull).
 */
export function mergeScoreHistory(reports: readonly ReportScorePoint[], entries: readonly ManualScoreEntry[] = []): ScoreHistoryPoint[] {
  const byDate = new Map<string, ScoreHistoryPoint>();
  for (const point of reports) {
    const date = typeof point.date === "string" ? point.date.slice(0, 10) : "";
    const scores = cleanScores(point.scores);
    if (!isScoreDate(date) || !hasAny(scores)) continue;
    byDate.set(date, { date, scores, source: "report" });
  }
  for (const entry of entries) {
    const scores = cleanScores(entry.scores);
    if (!isScoreDate(entry.date) || !hasAny(scores)) continue;
    const report = byDate.get(entry.date);
    const base = report?.source === "report" ? report.scores : {};
    byDate.set(entry.date, {
      date: entry.date,
      scores: { ...base, ...scores },
      source: "manual",
      ...(report?.source === "report" ? { overridesReport: true } : {}),
      entry: { ...entry, scores },
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** Starting score, current score and change for each bureau, in the bureaus' order. */
export function summarizeScores(points: readonly ScoreHistoryPoint[]): BureauSummary[] {
  const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
  return SCORE_BUREAUS.map((bureau) => {
    const dated = sorted.flatMap((p) => (p.scores[bureau] === undefined ? [] : [{ date: p.date, score: p.scores[bureau]! }]));
    const start = dated[0] ?? null;
    const current = dated[dated.length - 1] ?? null;
    const change = start && current && dated.length >= 2 ? current.score - start.score : null;
    return { bureau, start, current, change };
  });
}

/** A signed difference in plain text: "+12", "−5" (a true minus sign), "0"; "—" when there is none. */
export function formatScoreChange(change: number | null): string {
  if (change === null) return "—";
  if (change > 0) return "+" + String(change);
  if (change < 0) return "−" + String(Math.abs(change));
  return "0";
}

/** The y-axis domain: the numbers on file padded to round 50s, inside 300–850, at least 150 points tall. */
export function scoreDomain(points: readonly ScoreHistoryPoint[]): [number, number] {
  const values = points.flatMap((p) => SCORE_BUREAUS.flatMap((b) => (p.scores[b] === undefined ? [] : [p.scores[b]!])));
  if (values.length === 0) return [SCORE_FLOOR, SCORE_CEILING];
  let lo = Math.max(SCORE_FLOOR, Math.floor((Math.min(...values) - 20) / 50) * 50);
  let hi = Math.min(SCORE_CEILING, Math.ceil((Math.max(...values) + 20) / 50) * 50);
  while (hi - lo < 150) {
    if (lo > SCORE_FLOOR) lo = Math.max(SCORE_FLOOR, lo - 50);
    if (hi - lo < 150 && hi < SCORE_CEILING) hi = Math.min(SCORE_CEILING, hi + 50);
  }
  return [lo, hi];
}

// ── The demo ─────────────────────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * The same history moved in time so that its newest point falls on `end`
 * (the demo's report reads as imported today: its history ends today too).
 * The gaps between points are kept.
 */
export function shiftScoreHistory<T extends { date: string }>(points: readonly T[], end: Date): T[] {
  if (points.length === 0) return [];
  const last = Date.parse(`${points[points.length - 1]!.date}T12:00:00Z`);
  const target = Date.parse(`${end.toISOString().slice(0, 10)}T12:00:00Z`);
  const offset = target - last;
  return points.map((p) => ({ ...p, date: isoDay(Date.parse(`${p.date}T12:00:00Z`) + offset) }));
}

/** A small, stable hash of a string (FNV-1a), for the demo's invented variation. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

// Days before the newest pull, and the offset of each bureau from its newest
// score, for an invented history: uneven gaps, a dip or two, not a straight line.
const DEMO_SHAPES: ReadonlyArray<{ days: readonly number[]; offsets: Record<ScoreBureau, readonly number[]> }> = [
  {
    days: [243, 208, 171, 133, 98, 61, 27, 0],
    offsets: { equifax: [-38, -31, -34, -22, -25, -12, -6, 0], experian: [-29, -33, -21, -18, -9, -14, -4, 0], transunion: [-41, -36, -30, -33, -20, -11, -8, 0] },
  },
  {
    days: [231, 190, 149, 117, 72, 35, 0],
    offsets: { equifax: [-17, -21, -9, -13, -4, 3, 0], experian: [-24, -15, -18, -8, -11, -2, 0], transunion: [-12, -16, -6, -10, 2, -3, 0] },
  },
  {
    days: [248, 214, 176, 139, 104, 66, 30, 0],
    offsets: { equifax: [-26, -19, -23, -27, -15, -8, -11, 0], experian: [-33, -30, -24, -20, -22, -12, -5, 0], transunion: [-21, -25, -14, -17, -9, -13, -2, 0] },
  },
  {
    days: [226, 182, 146, 103, 58, 24, 0],
    offsets: { equifax: [5, -3, -8, 1, -6, -2, 0], experian: [-10, -4, -12, -7, 2, -3, 0], transunion: [-6, 2, -9, -11, -4, 1, 0] },
  },
];

/**
 * An invented history for one of the demo's made-up clients, ending at their
 * report's date with their report's scores: 7 or 8 pulls over about eight
 * months, chosen by the client's id so it is the same every time. Nobody in
 * it exists; nothing here is ever used with a database.
 */
export function demoScoreHistory(seed: string, end: string, current: BureauScores): ReportScorePoint[] {
  const endMs = Date.parse(end.length === 10 ? `${end}T12:00:00Z` : end);
  if (Number.isNaN(endMs) || !hasAny(cleanScores(current))) return [];
  const shape = DEMO_SHAPES[hash(seed) % DEMO_SHAPES.length]!;
  return shape.days.map((days, i) => {
    const scores: BureauScores = {};
    for (const bureau of SCORE_BUREAUS) {
      const now = current[bureau];
      if (!isScore(now)) continue;
      scores[bureau] = Math.min(SCORE_CEILING, Math.max(SCORE_FLOOR, now + shape.offsets[bureau][i]!));
    }
    return { date: isoDay(endMs - days * DAY_MS), scores };
  });
}
