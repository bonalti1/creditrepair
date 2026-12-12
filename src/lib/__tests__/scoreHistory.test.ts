import { describe, expect, it } from "vitest";
import { DEMO_REPORT, DEMO_SCORE_HISTORY } from "../demo";
import {
  SCORE_HISTORY_DEFAULT,
  encodeDemoScoreHistoryCookie,
  parseDemoScoreHistoryCookie,
  scoreHistorySetting,
} from "../scores/clientSetting";
import {
  cleanScores,
  demoScoreHistory,
  formatScoreChange,
  isScoreDate,
  mergeScoreHistory,
  scoreDomain,
  shiftScoreHistory,
  summarizeScores,
  type ManualScoreEntry,
} from "../scores/history";
import { scoreEntryFromRow, scoresOfRaw } from "../scores/server";
import { ROLE_PERMISSIONS, can } from "../staff/permissions";

// Score history (migration 0047, docs/BRAND.md «Score history»): merging the
// stored reports' scores with the team's dated entries, the per-bureau
// summary, the neutral change, the demo's history and the client switch.

const entry = (date: string, scores: ManualScoreEntry["scores"], extra: Partial<ManualScoreEntry> = {}): ManualScoreEntry => ({
  id: `e-${date}`,
  date,
  scores,
  note: null,
  source: "manual",
  createdBy: "Carmen",
  createdAt: "2026-12-01T15:00:00.000Z",
  updatedBy: null,
  updatedAt: null,
  ...extra,
});

describe("merging the history", () => {
  it("puts reports and entries in date order, one row per date", () => {
    const points = mergeScoreHistory(
      [
        { date: "2026-05-01", scores: { equifax: 560, experian: 570, transunion: 555 } },
        { date: "2026-01-10", scores: { equifax: 540, experian: 550, transunion: 530 } },
      ],
      [entry("2026-03-02", { equifax: 548 })],
    );
    expect(points.map((p) => [p.date, p.source])).toEqual([
      ["2026-01-10", "report"],
      ["2026-03-02", "manual"],
      ["2026-05-01", "report"],
    ]);
    expect(points[1]!.entry?.id).toBe("e-2026-03-02");
  });

  it("a manual entry on a report's date overrides it bureau by bureau and is the row kept", () => {
    const [point] = mergeScoreHistory([{ date: "2026-05-01", scores: { equifax: 560, experian: 570, transunion: 555 } }], [entry("2026-05-01", { experian: 581 })]);
    expect(point).toMatchObject({ date: "2026-05-01", source: "manual", overridesReport: true, scores: { equifax: 560, experian: 581, transunion: 555 } });
    expect(point!.entry?.scores).toEqual({ experian: 581 });
  });

  it("keeps the newer of two pulls on one date, accepts a full timestamp, and drops bad points", () => {
    const points = mergeScoreHistory([
      { date: "2026-05-01T08:00:00.000Z", scores: { equifax: 560 } },
      { date: "2026-05-01", scores: { equifax: 563 } },
      { date: "2026-02-30", scores: { equifax: 600 } },
      { date: "2026-03-01", scores: {} },
      { date: "2026-04-01", scores: { equifax: 900, experian: 299.5 } as never },
    ]);
    expect(points).toEqual([{ date: "2026-05-01", scores: { equifax: 563 }, source: "report" }]);
  });

  it("cleans scores: whole numbers from 300 to 850 only, known bureaus only", () => {
    expect(cleanScores({ equifax: 300, experian: 850, transunion: 851, other: 700 } as never)).toEqual({ equifax: 300, experian: 850 });
    expect(cleanScores({ equifax: "700" as never, experian: 640.2 })).toEqual({});
    expect(isScoreDate("2026-12-11")).toBe(true);
    expect(isScoreDate("2026-13-01")).toBe(false);
  });
});

describe("starting score, current score and change per bureau", () => {
  it("uses each bureau's own first and newest number", () => {
    const points = mergeScoreHistory(
      [
        { date: "2026-01-10", scores: { equifax: 540, experian: 550 } },
        { date: "2026-03-10", scores: { equifax: 535, experian: 562, transunion: 530 } },
        { date: "2026-05-10", scores: { equifax: 552, experian: 549 } },
      ],
      [],
    );
    expect(summarizeScores(points)).toEqual([
      { bureau: "equifax", start: { date: "2026-01-10", score: 540 }, current: { date: "2026-05-10", score: 552 }, change: 12 },
      { bureau: "experian", start: { date: "2026-01-10", score: 550 }, current: { date: "2026-05-10", score: 549 }, change: -1 },
      // Only one number on file: no change to show.
      { bureau: "transunion", start: { date: "2026-03-10", score: 530 }, current: { date: "2026-03-10", score: 530 }, change: null },
    ]);
  });

  it("a bureau with no number at all has no start, no current and no change", () => {
    const [eq, ex, tu] = summarizeScores(mergeScoreHistory([{ date: "2026-01-10", scores: { equifax: 540 } }, { date: "2026-02-10", scores: { equifax: 545 } }]));
    expect(eq!.change).toBe(5);
    expect(ex).toEqual({ bureau: "experian", start: null, current: null, change: null });
    expect(tu!.change).toBeNull();
    expect(summarizeScores([])).toHaveLength(3);
  });

  it("a manual override on the newest date becomes the current score", () => {
    const points = mergeScoreHistory(
      [
        { date: "2026-01-10", scores: { equifax: 540, experian: 550, transunion: 530 } },
        { date: "2026-05-10", scores: { equifax: 552, experian: 560, transunion: 541 } },
      ],
      [entry("2026-05-10", { transunion: 538 })],
    );
    const tu = summarizeScores(points).find((s) => s.bureau === "transunion")!;
    expect(tu.current).toEqual({ date: "2026-05-10", score: 538 });
    expect(tu.change).toBe(8);
  });

  it("shows the change as a plain signed number, with a true minus sign", () => {
    expect(formatScoreChange(12)).toBe("+12");
    expect(formatScoreChange(-5)).toBe("−5");
    expect(formatScoreChange(0)).toBe("0");
    expect(formatScoreChange(null)).toBe("—");
  });

  it("pads the y-axis to round fifties inside 300–850, at least 150 points tall", () => {
    const points = mergeScoreHistory([{ date: "2026-01-10", scores: { equifax: 561, experian: 574 } }]);
    const [lo, hi] = scoreDomain(points);
    expect(lo % 50).toBe(0);
    expect(hi % 50).toBe(0);
    expect(lo).toBeLessThanOrEqual(541);
    expect(hi).toBeGreaterThanOrEqual(594);
    expect(hi - lo).toBeGreaterThanOrEqual(150);
    expect(scoreDomain(mergeScoreHistory([{ date: "2026-01-10", scores: { equifax: 300 } }, { date: "2026-02-10", scores: { equifax: 850 } }]))).toEqual([300, 850]);
    expect(scoreDomain([])).toEqual([300, 850]);
  });
});

describe("the demo's history", () => {
  it("the client app's sample: several pulls over months, uneven, ending with today's scores", () => {
    const points = mergeScoreHistory(DEMO_SCORE_HISTORY);
    expect(points.length).toBeGreaterThanOrEqual(6);
    expect(points[points.length - 1]!.scores).toEqual(DEMO_REPORT.scores);
    const months = (Date.parse(points[points.length - 1]!.date) - Date.parse(points[0]!.date)) / (30 * 86_400_000);
    expect(months).toBeGreaterThan(6);
    // Not a straight climb: every bureau dips at least once.
    for (const bureau of ["equifax", "experian", "transunion"] as const) {
      const values = points.map((p) => p.scores[bureau]!);
      expect(values.some((v, i) => i > 0 && v < values[i - 1]!), bureau).toBe(true);
    }
  });

  it("moves to end on the day the demo is opened, keeping the gaps", () => {
    const moved = shiftScoreHistory(DEMO_SCORE_HISTORY, new Date("2026-12-11T18:00:00Z"));
    expect(moved[moved.length - 1]!.date).toBe("2026-12-11");
    const gap = (list: typeof moved, i: number) => Date.parse(list[i + 1]!.date) - Date.parse(list[i]!.date);
    for (let i = 0; i < moved.length - 1; i++) expect(gap(moved, i)).toBe(gap(DEMO_SCORE_HISTORY, i));
    expect(moved[0]!.scores).toEqual(DEMO_SCORE_HISTORY[0]!.scores);
  });

  it("the team's made-up clients: 7 or 8 pulls over about eight months, ending at their report, the same every time", () => {
    const a = demoScoreHistory("c12", "2026-11-30T00:00:00.000Z", { equifax: 600, experian: 612, transunion: 590 });
    expect(a.length).toBeGreaterThanOrEqual(7);
    expect(a[a.length - 1]).toEqual({ date: "2026-11-30", scores: { equifax: 600, experian: 612, transunion: 590 } });
    expect(Date.parse(a[a.length - 1]!.date) - Date.parse(a[0]!.date)).toBeGreaterThan(200 * 86_400_000);
    expect(demoScoreHistory("c12", "2026-11-30T00:00:00.000Z", { equifax: 600, experian: 612, transunion: 590 })).toEqual(a);
    // A bureau without a score stays without one.
    expect(demoScoreHistory("c03", "2026-11-30", { equifax: 600 }).every((p) => Object.keys(p.scores).join() === "equifax")).toBe(true);
    expect(demoScoreHistory("c03", "2026-11-30", {})).toEqual([]);
  });
});

describe("reading the stored rows", () => {
  it("takes a report's scores from its raw JSON and an entry from its row", () => {
    expect(scoresOfRaw({ bureaus: { equifax: { score: 561 }, experian: { score: null }, transunion: { score: 558 } } })).toEqual({ equifax: 561, transunion: 558 });
    expect(scoresOfRaw(null)).toEqual({});
    expect(
      scoreEntryFromRow({
        id: "x",
        entry_date: "2026-06-02",
        equifax: 556,
        experian: null,
        transunion: 551,
        note: " From the client's monitoring app ",
        created_by_name: "Carmen Ruiz",
        created_at: "2026-06-02T15:00:00Z",
        updated_by_name: null,
        updated_at: null,
      }),
    ).toEqual({
      id: "x",
      date: "2026-06-02",
      scores: { equifax: 556, transunion: 551 },
      note: "From the client's monitoring app",
      source: "manual",
      createdBy: "Carmen Ruiz",
      createdAt: "2026-06-02T15:00:00.000Z",
      updatedBy: null,
      updatedAt: null,
    });
  });
});

describe("«Show score history to clients»", () => {
  it("is on with no record, and follows the newest change", () => {
    expect(scoreHistorySetting([])).toEqual(SCORE_HISTORY_DEFAULT);
    expect(SCORE_HISTORY_DEFAULT.shown).toBe(true);
    const state = scoreHistorySetting([
      { shown: false, at: "2026-12-11T10:00:00Z", by: "Carmen" },
      { shown: true, at: "2026-12-12T10:00:00Z", by: "Carmen" },
    ]);
    expect(state.shown).toBe(true);
    expect(state.history.map((c) => c.shown)).toEqual([true, false]);
  });

  it("the demo cookie round-trips, and anything unreadable is the default (on)", () => {
    const off = parseDemoScoreHistoryCookie(encodeDemoScoreHistoryCookie({ shown: false, at: "2026-12-11T10:00:00.000Z", by: "Carmen Ruiz" }));
    expect(off).toMatchObject({ shown: false, last: { by: "Carmen Ruiz" } });
    expect(parseDemoScoreHistoryCookie(undefined).shown).toBe(true);
    expect(parseDemoScoreHistoryCookie("%7Bnot json").shown).toBe(true);
  });

  it("only an administrator switches it; administrators and specialists add scores; sales does neither", () => {
    expect(can("admin", "scores.share")).toBe(true);
    expect(can("specialist", "scores.share")).toBe(false);
    expect(can("sales", "scores.share")).toBe(false);
    expect(can("admin", "scores.edit")).toBe(true);
    expect(can("specialist", "scores.edit")).toBe(true);
    expect(can("sales", "scores.edit")).toBe(false);
    // The same people who see the case (staff_can_see_case in the migration).
    expect(ROLE_PERMISSIONS.specialist.can["case.view"]).toBe(true);
    expect(ROLE_PERMISSIONS.sales.can["case.view"]).toBe(false);
  });
});
