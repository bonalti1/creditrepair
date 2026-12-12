import { MODULES, type Module } from "./modules";

// A teammate's progress in the learning center, and the quiz's rules:
//   - questions go in order; a wrong one goes to the back of the line and
//     comes back after the others;
//   - a module passes when every question has been answered right;
//   - module n opens once module n-1 has passed.
// Pure: the screen keeps the progress on the device (localStorage, per
// teammate), the same in the demo and with the database for now
// (docs/LEARNING-CENTER.md).

export interface ModuleProgress {
  passedAt: string | null;
  /** How many times each question was answered wrong, ever. */
  misses: Record<string, number>;
  /** Times the module was finished. */
  runs: number;
}

export interface PracticeProgress {
  best: number;
  tries: number;
}

export interface Progress {
  v: 1;
  modules: Record<string, ModuleProgress>;
  practice: Record<string, PracticeProgress>;
}

export const PROGRESS_KEY = "credalti-learn";

export function emptyProgress(): Progress {
  return { v: 1, modules: {}, practice: {} };
}

/** Reads what was saved, or starts fresh when it's missing or isn't ours. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return emptyProgress();
  try {
    const p = JSON.parse(raw) as Partial<Progress>;
    if (p.v !== 1 || typeof p.modules !== "object" || !p.modules || typeof p.practice !== "object" || !p.practice) return emptyProgress();
    return { v: 1, modules: p.modules, practice: p.practice };
  } catch {
    return emptyProgress();
  }
}

export function isPassed(progress: Progress, moduleId: string): boolean {
  return Boolean(progress.modules[moduleId]?.passedAt);
}

/** Open when it's the first, or the one before it has passed. */
export function isOpen(progress: Progress, module: Module, modules: Module[] = MODULES): boolean {
  const before = modules.find((m) => m.n === module.n - 1);
  return !before || isPassed(progress, before.id);
}

export function passedCount(progress: Progress, modules: Module[] = MODULES): number {
  return modules.filter((m) => isPassed(progress, m.id)).length;
}

/** The module to continue: the first open one not passed yet, or null when all have passed. */
export function nextModule(progress: Progress, modules: Module[] = MODULES): Module | null {
  return modules.find((m) => !isPassed(progress, m.id) && isOpen(progress, m, modules)) ?? null;
}

// ── One run through a module's questions ─────────────────────────────────

export interface QuizRun {
  /** Question ids still to answer right, the current one first. */
  queue: string[];
  right: number;
  wrong: number;
}

export function startRun(module: Module): QuizRun {
  return { queue: module.questions.map((q) => q.id), right: 0, wrong: 0 };
}

/** Answers the current question: right takes it off the line; wrong sends it to the back. */
export function answer(run: QuizRun, correct: boolean): QuizRun {
  const [current, ...rest] = run.queue;
  if (current === undefined) return run;
  return correct ? { queue: rest, right: run.right + 1, wrong: run.wrong } : { queue: [...rest, current], right: run.right, wrong: run.wrong + 1 };
}

export const runDone = (run: QuizRun): boolean => run.queue.length === 0;

/** Saves a wrong answer to the teammate's record. */
export function recordMiss(progress: Progress, moduleId: string, questionId: string): Progress {
  const m = progress.modules[moduleId] ?? { passedAt: null, misses: {}, runs: 0 };
  return { ...progress, modules: { ...progress.modules, [moduleId]: { ...m, misses: { ...m.misses, [questionId]: (m.misses[questionId] ?? 0) + 1 } } } };
}

/** Saves a finished run: the module passes (the first pass date stays). */
export function recordPass(progress: Progress, moduleId: string, now: Date): Progress {
  const m = progress.modules[moduleId] ?? { passedAt: null, misses: {}, runs: 0 };
  return { ...progress, modules: { ...progress.modules, [moduleId]: { ...m, passedAt: m.passedAt ?? now.toISOString(), runs: m.runs + 1 } } };
}

export function recordPractice(progress: Progress, scenarioId: string, score: number): Progress {
  const p = progress.practice[scenarioId] ?? { best: 0, tries: 0 };
  return { ...progress, practice: { ...progress.practice, [scenarioId]: { best: Math.max(p.best, score), tries: p.tries + 1 } } };
}

/** The questions this teammate has missed most, for "where you slip". */
export function mostMissed(progress: Progress, limit = 3, modules: Module[] = MODULES): { moduleId: string; questionId: string; misses: number }[] {
  const all: { moduleId: string; questionId: string; misses: number }[] = [];
  for (const m of modules) for (const [questionId, misses] of Object.entries(progress.modules[m.id]?.misses ?? {})) if (misses > 0) all.push({ moduleId: m.id, questionId, misses });
  return all.sort((a, b) => b.misses - a.misses).slice(0, limit);
}

// ── Saving to the database (migration 0047) ──────────────────────────────
// The browser sends its progress; the server keeps only what it knows (module,
// question and practice ids from this file's content, small whole numbers, a
// real date), merges it with what it already has, and stores the result. The
// same merge runs in the browser when it reads the saved copy, so two devices
// end up with the same record.

const MAX_COUNT = 10_000;
const count = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? Math.min(MAX_COUNT, Math.max(0, Math.floor(v))) : 0);
const isoDate = (v: unknown): string | null => {
  if (typeof v !== "string" || v.length > 40) return null;
  const t = Date.parse(v);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};
const record = (v: unknown): Record<string, unknown> => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Keeps only known ids and sane values; anything else is dropped. */
export function sanitizeProgress(raw: unknown, modules: Module[] = MODULES, scenarioIds: readonly string[] = []): Progress {
  const p = record(raw);
  const out = emptyProgress();
  if (p.v !== 1) return out;
  const mods = record(p.modules);
  for (const m of modules) {
    const mp = record(mods[m.id]);
    if (!mods[m.id]) continue;
    const misses: Record<string, number> = {};
    const rawMisses = record(mp.misses);
    for (const q of m.questions) {
      const n = count(rawMisses[q.id]);
      if (n > 0) misses[q.id] = n;
    }
    out.modules[m.id] = { passedAt: isoDate(mp.passedAt), misses, runs: count(mp.runs) };
  }
  const prac = record(p.practice);
  for (const id of scenarioIds) {
    if (!prac[id]) continue;
    const pp = record(prac[id]);
    out.practice[id] = { best: Math.min(count(pp.best), 20), tries: count(pp.tries) };
  }
  return out;
}

/** Two copies of the same person's progress: nothing done is lost. */
export function mergeProgress(a: Progress, b: Progress): Progress {
  const out = emptyProgress();
  for (const id of new Set([...Object.keys(a.modules), ...Object.keys(b.modules)])) {
    const x = a.modules[id];
    const y = b.modules[id];
    if (!x || !y) {
      out.modules[id] = (x ?? y)!;
      continue;
    }
    const misses: Record<string, number> = { ...x.misses };
    for (const [q, n] of Object.entries(y.misses)) misses[q] = Math.max(misses[q] ?? 0, n);
    const passedAt = x.passedAt && y.passedAt ? (x.passedAt < y.passedAt ? x.passedAt : y.passedAt) : (x.passedAt ?? y.passedAt);
    out.modules[id] = { passedAt, misses, runs: Math.max(x.runs, y.runs) };
  }
  for (const id of new Set([...Object.keys(a.practice), ...Object.keys(b.practice)])) {
    const x = a.practice[id];
    const y = b.practice[id];
    out.practice[id] = x && y ? { best: Math.max(x.best, y.best), tries: Math.max(x.tries, y.tries) } : (x ?? y)!;
  }
  return out;
}

export const sameProgress = (a: Progress, b: Progress): boolean => JSON.stringify(a) === JSON.stringify(b);
