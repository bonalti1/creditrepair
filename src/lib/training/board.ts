import { COMING, MODULES, type Locale, type Module } from "./modules";
import { SCENARIOS, type Scenario } from "./practice";
import { nextModule, passedCount, type Progress } from "./progress";

// The owner's board in the learning center (docs/LEARNING-CENTER.md):
// one line per teammate (how far they are, their practice, where they slip)
// and the questions the whole team misses most. Administrators only
// (team.manage). Pure: the route reads the rows, this shapes them.

export interface BoardMember {
  name: string;
  handle: string;
  role: string;
  progress: Progress;
  updatedAt: string | null;
}

export interface BoardRow {
  name: string;
  handle: string;
  role: string;
  passed: number;
  /** Every module on the path, the coming ones included (8). */
  total: number;
  /** The module they're on, or null when every open module has passed. */
  onModule: number | null;
  /** Practice scenarios tried, and the average of their best scores (0–100). */
  practiced: number;
  practiceAvg: number | null;
  /** The question they've missed most, if any. */
  slip: { prompt: string; misses: number } | null;
  updatedAt: string | null;
}

export interface TeamMiss {
  moduleN: number;
  prompt: string;
  /** Of the people who reached the module, the share who missed it at least once (0–100). */
  pct: number;
  missed: number;
  people: number;
}

export const PATH_TOTAL = MODULES.length + COMING.length;

export function boardRow(member: BoardMember, locale: Locale, modules: Module[] = MODULES, scenarios: Scenario[] = SCENARIOS): BoardRow {
  const p = member.progress;
  const tried = scenarios.filter((s) => (p.practice[s.id]?.tries ?? 0) > 0);
  const practiceAvg = tried.length ? Math.round((tried.reduce((sum, s) => sum + Math.min(1, (p.practice[s.id]?.best ?? 0) / Math.max(1, s.checks.length)), 0) / tried.length) * 100) : null;
  let slip: BoardRow["slip"] = null;
  for (const m of modules) {
    for (const q of m.questions) {
      const n = p.modules[m.id]?.misses[q.id] ?? 0;
      if (n > 0 && (!slip || n > slip.misses)) slip = { prompt: q.prompt[locale], misses: n };
    }
  }
  return {
    name: member.name,
    handle: member.handle,
    role: member.role,
    passed: passedCount(p, modules),
    total: modules.length + COMING.length,
    onModule: nextModule(p, modules)?.n ?? null,
    practiced: tried.length,
    practiceAvg,
    slip,
    updatedAt: member.updatedAt,
  };
}

/** The questions the team misses most: only people who reached the module count. */
export function teamMisses(members: BoardMember[], locale: Locale, limit = 3, modules: Module[] = MODULES): TeamMiss[] {
  const out: TeamMiss[] = [];
  for (const m of modules) {
    const reached = members.filter((x) => x.progress.modules[m.id]);
    if (!reached.length) continue;
    for (const q of m.questions) {
      const missed = reached.filter((x) => (x.progress.modules[m.id]?.misses[q.id] ?? 0) > 0).length;
      if (missed) out.push({ moduleN: m.n, prompt: q.prompt[locale], pct: Math.round((missed / reached.length) * 100), missed, people: reached.length });
    }
  }
  return out.sort((a, b) => b.pct - a.pct || a.moduleN - b.moduleN).slice(0, limit);
}

/** Who's furthest behind first, so the owner sees who needs help. */
export function sortRows(rows: BoardRow[]): BoardRow[] {
  return [...rows].sort((a, b) => a.passed - b.passed || a.name.localeCompare(b.name));
}

// ── The demo site's board: made-up teammates, plus whoever is looking ────

const passedOn = (day: string) => `${day}T15:00:00.000Z`;

export function demoMembers(): BoardMember[] {
  return [
    {
      name: "Ana (ejemplo)",
      handle: "demo-ana",
      role: "sales",
      updatedAt: passedOn("2026-12-04"),
      progress: {
        v: 1,
        modules: {
          simple: { passedAt: passedOn("2026-12-01"), misses: {}, runs: 1 },
          "first-message": { passedAt: passedOn("2026-12-02"), misses: { "first-4": 1 }, runs: 1 },
          situation: { passedAt: passedOn("2026-12-03"), misses: { "sit-2": 1 }, runs: 1 },
          report: { passedAt: passedOn("2026-12-04"), misses: { "rep-2": 1 }, runs: 1 },
        },
        practice: { info: { best: 4, tries: 2 }, "knows-price": { best: 5, tries: 3 }, guarantee: { best: 4, tries: 1 } },
      },
    },
    {
      name: "Jorge (ejemplo)",
      handle: "demo-jorge",
      role: "sales",
      updatedAt: passedOn("2026-12-03"),
      progress: {
        v: 1,
        modules: {
          simple: { passedAt: passedOn("2026-12-02"), misses: { "simple-3": 1 }, runs: 1 },
          "first-message": { passedAt: null, misses: { "first-1": 2 }, runs: 0 },
        },
        practice: {},
      },
    },
    {
      name: "Rosa (ejemplo)",
      handle: "demo-rosa",
      role: "specialist",
      updatedAt: passedOn("2026-12-05"),
      progress: {
        v: 1,
        modules: {
          simple: { passedAt: passedOn("2026-12-03"), misses: {}, runs: 1 },
          "first-message": { passedAt: passedOn("2026-12-04"), misses: {}, runs: 1 },
          situation: { passedAt: null, misses: { "sit-2": 3, "sit-4": 1 }, runs: 0 },
        },
        practice: { info: { best: 3, tries: 1 } },
      },
    },
  ];
}
