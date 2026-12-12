import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadClientReport } from "../../clientCase/server";
import type { ScoreHistoryPoint } from "../../scores/history";
import { loadScoreHistorySetting, saveScoreEntry, setScoreHistorySetting } from "../../scores/server";
import { startHarness, type Harness } from "./pg";
import { addClient, addStaff, assign, sampleReport } from "./seed";

// Migration 0050 (score history, docs/BRAND.md «Score history») against the
// real migrations, with row level security: the client reads their own dated
// entries and never writes; the team members who see the case add and change
// them as themselves, with every earlier version kept; an entry is marked
// removed, never deleted; one standing entry per date; and «Show score history
// to clients» is on with no record, switched by an administrator only.

const session = vi.hoisted(() => ({ reader: null as unknown, admin: null as unknown }));
vi.mock("@/lib/supabase/server", () => {
  const user = async () => {
    const reader = session.reader as SupabaseClient | null;
    return reader ? (await reader.auth.getUser()).data.user : null;
  };
  return {
    getServerSupabase: async () => session.reader,
    getSessionUser: user,
    resolveActingUser: async () => {
      const u = await user();
      return u ? { userId: u.id, via: "session" as const } : null;
    },
  };
});
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: () => session.admin }));

let h: Harness;
let ip = 0;
let admin: Awaited<ReturnType<typeof addStaff>>;
let specialist: Awaited<ReturnType<typeof addStaff>>;
let other: Awaited<ReturnType<typeof addStaff>>;
let sales: Awaited<ReturnType<typeof addStaff>>;
let rosa: string;
let luis: string;
const as = (who: SupabaseClient | null) => {
  session.reader = who;
  session.admin = h.service;
};
const request = (path: string, body?: unknown) =>
  new Request(`https://app.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.47.${Math.floor(++ip / 250)}.${ip % 250}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const entryRow = (user: string, by: string, fields: Record<string, unknown> = {}) => ({
  user_id: user,
  entry_date: "2026-06-02",
  equifax: 556,
  created_by: by,
  created_by_name: "Someone",
  ...fields,
});

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  h = await startHarness();
  admin = await addStaff(h, "admin", "carmen", "Carmen Ruiz");
  specialist = await addStaff(h, "specialist", "ana", "Ana López");
  other = await addStaff(h, "specialist", "beto", "Beto Salas");
  sales = await addStaff(h, "sales", "luis-v", "Luis Paz");
  rosa = await addClient(h, { phone: "+17135559947", referredBy: "luis-v" });
  luis = await addClient(h, { name: "Luis Martínez", phone: "+17135559948" });
  await assign(h, rosa, specialist.userId);
  // Two stored reports for Rosa, months apart.
  for (const [days, eq] of [
    [200, 540],
    [20, 561],
  ] as const) {
    const raw = sampleReport(days, (r) => {
      r.bureaus.equifax!.score = eq;
    });
    const { error } = await h.service.from("report_pulls").insert({ user_id: rosa, source: raw.source, pulled_at: raw.pulledAt, raw });
    if (error) throw new Error(error.message);
  }
  session.admin = h.service;
});

afterAll(async () => {
  await h?.pg.close();
});

describe("score_entries: who reads and who writes", () => {
  it("the assigned specialist and an administrator add entries as themselves; nobody else", async () => {
    expect((await h.as(specialist.userId).from("score_entries").insert(entryRow(rosa, specialist.userId, { created_by_name: "Ana López" }))).error).toBeNull();
    expect((await h.as(admin.userId).from("score_entries").insert(entryRow(rosa, admin.userId, { entry_date: "2026-03-01", experian: 560, created_by_name: "Carmen Ruiz" }))).error).toBeNull();
    // As someone else, a specialist who does not work the client, sales, the client, signed out: refused.
    expect((await h.as(specialist.userId).from("score_entries").insert(entryRow(rosa, admin.userId, { entry_date: "2026-04-01" }))).error).not.toBeNull();
    expect((await h.as(other.userId).from("score_entries").insert(entryRow(rosa, other.userId, { entry_date: "2026-04-01" }))).error).not.toBeNull();
    expect((await h.as(sales.userId).from("score_entries").insert(entryRow(rosa, sales.userId, { entry_date: "2026-04-01" }))).error).not.toBeNull();
    expect((await h.as(rosa).from("score_entries").insert(entryRow(rosa, rosa, { entry_date: "2026-04-01" }))).error).not.toBeNull();
    expect((await h.anon.from("score_entries").insert(entryRow(rosa, rosa, { entry_date: "2026-04-01" }))).error).not.toBeNull();
  });

  it("the client reads their own entries only, and cannot change them", async () => {
    await h.service.from("score_entries").insert(entryRow(luis, admin.userId, { entry_date: "2026-05-05", created_by_name: "Carmen Ruiz" }));
    const own = await h.as(rosa).from("score_entries").select("user_id, entry_date");
    expect(own.error).toBeNull();
    expect((own.data ?? []).map((r) => r.user_id)).toEqual([rosa, rosa]);
    const changed = await h.as(rosa).from("score_entries").update({ equifax: 700, updated_by: rosa, updated_by_name: "Rosa" }).eq("user_id", rosa).select("id");
    expect(changed.data ?? []).toEqual([]);
    const [row] = await h.sql<{ n: number }>(`select count(*)::int as n from public.score_entries where equifax = 700`);
    expect(row!.n).toBe(0);
    // Staff scope: the other specialist and sales see none of Rosa's.
    for (const who of [other.userId, sales.userId]) {
      const { data } = await h.as(who).from("score_entries").select("id").eq("user_id", rosa);
      expect(data ?? []).toEqual([]);
    }
    expect(((await h.as(admin.userId).from("score_entries").select("id")).data ?? []).length).toBe(3);
  });

  it("a change is dated and named, keeps the earlier version, and never moves the entry to someone else", async () => {
    const ana = h.as(specialist.userId);
    const { data: before } = await ana.from("score_entries").select("id").eq("user_id", rosa).eq("entry_date", "2026-06-02").single();
    const id = (before as { id: string }).id;
    const edit = await ana.from("score_entries").update({ equifax: 558, note: "From the monitoring app", updated_by: specialist.userId, updated_by_name: "Ana López" }).eq("id", id).select("*").single();
    expect(edit.error).toBeNull();
    const row = edit.data as Record<string, unknown>;
    expect(row.equifax).toBe(558);
    expect(row.updated_by_name).toBe("Ana López");
    expect(row.updated_at).not.toBeNull();
    expect(row.history).toEqual([expect.objectContaining({ equifax: 556, by: "Ana López", note: null })]);
    // Writing as someone else, or moving it to another client or author: refused.
    expect((await ana.from("score_entries").update({ equifax: 559, updated_by: admin.userId, updated_by_name: "Carmen" }).eq("id", id).select("id")).data ?? []).toEqual([]);
    await expect(h.sql(`update public.score_entries set user_id = $1 where id = $2`, [luis, id])).rejects.toThrow(/never change/);
    await expect(h.sql(`update public.score_entries set created_by_name = 'X' where id = $1`, [id])).rejects.toThrow(/never change/);
  });

  it("one standing entry per date; a removed one stays, marked, and frees the date", async () => {
    const ana = h.as(specialist.userId);
    expect((await ana.from("score_entries").insert(entryRow(rosa, specialist.userId, { created_by_name: "Ana López" }))).error).not.toBeNull();
    const { data } = await ana.from("score_entries").select("id").eq("user_id", rosa).eq("entry_date", "2026-06-02").single();
    const id = (data as { id: string }).id;
    // No delete policy: nothing is deleted.
    await ana.from("score_entries").delete().eq("id", id);
    expect((await h.sql(`select id from public.score_entries where id = $1`, [id])).length).toBe(1);
    // Removing marks it (who and when); a removed entry stays removed.
    const removed = await ana.from("score_entries").update({ removed_by: specialist.userId, removed_by_name: "Ana López", removed_at: new Date().toISOString() }).eq("id", id).select("removed_at, equifax").single();
    expect(removed.error).toBeNull();
    expect((removed.data as { removed_at: string | null }).removed_at).not.toBeNull();
    await expect(h.sql(`update public.score_entries set equifax = 600, updated_by_name = 'X' where id = $1`, [id])).rejects.toThrow(/stays removed/);
    expect((await ana.from("score_entries").insert(entryRow(rosa, specialist.userId, { equifax: 557, created_by_name: "Ana López" }))).error).toBeNull();
  });

  it("checks the numbers and the date", async () => {
    const carmen = h.as(admin.userId);
    expect((await carmen.from("score_entries").insert(entryRow(rosa, admin.userId, { entry_date: "2026-02-01", equifax: 299 }))).error).not.toBeNull();
    expect((await carmen.from("score_entries").insert(entryRow(rosa, admin.userId, { entry_date: "2026-02-01", equifax: null }))).error).not.toBeNull();
    const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
    expect((await carmen.from("score_entries").insert(entryRow(rosa, admin.userId, { entry_date: future }))).error).not.toBeNull();
  });
});

describe("the client's Home and the team's route", () => {
  it("GET /api/report merges the entries into the reports' scores, and says the switch is on", async () => {
    const payload = await loadClientReport(h.as(rosa), rosa);
    expect(payload.scoreHistoryShown).toBe(true);
    const manual = payload.scoreHistory.filter((p) => p.source === "manual").map((p) => p.date);
    expect(manual).toEqual(["2026-03-01", "2026-06-02"]);
    expect(payload.scoreHistory.filter((p) => p.source === "report").length).toBe(2);
    const dates = payload.scoreHistory.map((p) => p.date);
    expect([...dates].sort()).toEqual(dates);
  });

  it("the route: the assigned specialist adds, edits and removes; sales and another specialist are refused", async () => {
    const route = await import("@/app/api/staff/scores/route");
    const save = { op: "save", clientId: rosa, date: "2026-08-14", equifax: 549, experian: 566, transunion: null, note: "Client's monitoring app" };
    as(h.as(sales.userId));
    expect((await route.POST(request("/api/staff/scores", save))).status).toBe(403);
    expect((await route.GET(request(`/api/staff/scores?clientId=${rosa}`))).status).toBe(403);
    as(h.as(other.userId));
    expect((await route.POST(request("/api/staff/scores", save))).status).toBe(403);
    as(h.as(specialist.userId));
    const added = await route.POST(request("/api/staff/scores", save));
    expect(added.status).toBe(200);
    const points = ((await added.json()) as { points: ScoreHistoryPoint[] }).points;
    const point = points.find((p) => p.date === "2026-08-14")!;
    expect(point).toMatchObject({ source: "manual", scores: { equifax: 549, experian: 566 }, entry: { createdBy: "Ana López", note: "Client's monitoring app" } });
    // The same date again changes that entry.
    const edited = await route.POST(request("/api/staff/scores", { ...save, equifax: 551 }));
    const after = ((await edited.json()) as { points: ScoreHistoryPoint[] }).points.find((p) => p.date === "2026-08-14")!;
    expect(after.scores.equifax).toBe(551);
    expect(after.entry?.updatedBy).toBe("Ana López");
    // A promise in the note, a future date, no score: refused before anything is written.
    expect((await route.POST(request("/api/staff/scores", { ...save, note: "We guarantee removal of collections" }))).status).toBe(422);
    expect((await route.POST(request("/api/staff/scores", { ...save, date: "2099-01-01" }))).status).toBe(400);
    expect((await route.POST(request("/api/staff/scores", { ...save, equifax: null, experian: null }))).status).toBe(400);
    const removed = await route.POST(request("/api/staff/scores", { op: "remove", clientId: rosa, id: after.entry!.id }));
    expect(removed.status).toBe(200);
    expect(((await removed.json()) as { points: ScoreHistoryPoint[] }).points.some((p) => p.date === "2026-08-14")).toBe(false);
    const read = await route.GET(request(`/api/staff/scores?clientId=${rosa}`));
    expect(read.status).toBe(200);
  });

  it("a report's own numbers are never changed: saving on a report's date adds an entry over it", async () => {
    const [pull] = await h.sql<{ pulled_at: Date }>(`select pulled_at from public.report_pulls where user_id = $1 order by pulled_at desc limit 1`, [rosa]);
    const date = new Date(pull!.pulled_at).toISOString().slice(0, 10);
    const saved = await saveScoreEntry(h.service, { userId: admin.userId, name: "Carmen Ruiz" }, { clientId: rosa, date, scores: { transunion: 560 }, note: null });
    expect(saved.ok).toBe(true);
    const payload = await loadClientReport(h.as(rosa), rosa);
    const point = payload.scoreHistory.find((p) => p.date === date)!;
    expect(point.source).toBe("manual");
    expect(point.scores).toMatchObject({ equifax: 561, transunion: 560 });
    const [raw] = await h.sql<{ score: number }>(`select (raw->'bureaus'->'equifax'->>'score')::int as score from public.report_pulls where user_id = $1 order by pulled_at desc limit 1`, [rosa]);
    expect(raw!.score).toBe(561);
  });
});

describe("«Show score history to clients»", () => {
  it("is on with no record; only an administrator switches it, as themselves; the client's Home follows", async () => {
    const [row] = await h.sql<{ on: boolean }>(`select public.score_history_shown() as on`);
    expect(row!.on).toBe(true);
    expect((await loadScoreHistorySetting(h.service)).shown).toBe(true);
    const route = await import("@/app/api/staff/score-history-setting/route");
    for (const who of [specialist.userId, sales.userId]) {
      as(h.as(who));
      expect((await route.POST(request("/api/staff/score-history-setting", { shown: false }))).status).toBe(403);
    }
    as(h.as(admin.userId));
    const off = await route.POST(request("/api/staff/score-history-setting", { shown: false }));
    expect(off.status).toBe(200);
    expect(((await off.json()) as { shown: boolean; last: { by: string } }).last.by).toBe("Carmen Ruiz");
    expect((await loadClientReport(h.as(rosa), rosa)).scoreHistoryShown).toBe(false);
    // Row level security: nobody but an administrator reads or writes the record; it is never edited.
    for (const who of [h.as(specialist.userId), h.as(rosa), h.anon]) {
      expect((await who.from("score_history_setting_changes").select("shown")).data ?? []).toEqual([]);
      expect((await who.from("score_history_setting_changes").insert({ shown: true, changed_by: specialist.userId, changed_by_name: "Ana" })).error).not.toBeNull();
    }
    expect((await h.as(admin.userId).from("score_history_setting_changes").insert({ shown: true, changed_by: specialist.userId, changed_by_name: "Ana" })).error).not.toBeNull();
    await expect(h.sql(`update public.score_history_setting_changes set shown = true`)).rejects.toThrow();
    const on = await setScoreHistorySetting(h.service, true, { userId: admin.userId, name: "Carmen Ruiz" });
    expect(on.history.map((c) => c.shown)).toEqual([true, false]);
    expect((await loadClientReport(h.as(rosa), rosa)).scoreHistoryShown).toBe(true);
  });
});
