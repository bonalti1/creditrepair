import { cleanScores, type BureauScores, type ManualScoreEntry } from "./history";

// The demo's dated score entries (the team's "Add scores" on a client's page),
// kept in this browser like the rest of the demo's records. Nothing here
// reaches a database. Removing one in the demo forgets it.

const KEY = "credalti.demo.scoreEntries.v1";

type Store = Record<string, ManualScoreEntry[]>;

function read(): Store {
  if (typeof window === "undefined") return {};
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Store) : {};
  } catch {
    return {};
  }
}

function write(store: Store): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    // Storage full or blocked: the demo carries on without saving.
  }
}

export function demoScoreEntries(clientId: string): ManualScoreEntry[] {
  const list = read()[clientId];
  return Array.isArray(list) ? list.map((e) => ({ ...e, scores: cleanScores(e.scores) })) : [];
}

/** Adds an entry, or changes one (by id, or the one on the same date). */
export function saveDemoScoreEntry(
  clientId: string,
  input: { id?: string | null; date: string; scores: BureauScores; note: string | null },
  by: string,
  now: Date = new Date(),
): ManualScoreEntry {
  const store = read();
  const list = Array.isArray(store[clientId]) ? store[clientId]! : [];
  const at = now.toISOString();
  const existing = list.find((e) => (input.id ? e.id === input.id : e.date === input.date));
  const clash = list.find((e) => e.date === input.date && e.id !== existing?.id);
  const base = existing ?? clash;
  const entry: ManualScoreEntry = base
    ? { ...base, date: input.date, scores: cleanScores(input.scores), note: input.note, updatedBy: by, updatedAt: at }
    : {
        id: `demo-${now.getTime().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        date: input.date,
        scores: cleanScores(input.scores),
        note: input.note,
        source: "manual",
        createdBy: by,
        createdAt: at,
        updatedBy: null,
        updatedAt: null,
      };
  store[clientId] = [...list.filter((e) => e.id !== entry.id && !(e.date === entry.date)), entry].sort((a, b) => a.date.localeCompare(b.date));
  write(store);
  return entry;
}

export function removeDemoScoreEntry(clientId: string, id: string): void {
  const store = read();
  store[clientId] = (store[clientId] ?? []).filter((e) => e.id !== id);
  write(store);
}
