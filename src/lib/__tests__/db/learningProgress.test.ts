import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { startHarness, type Harness } from "./pg";
import { addStaff } from "./seed";

// Level A: migration 0047 (the learning center's progress) against the real
// migrations, with row level security, through the two routes. Made-up
// teammates only; nothing about clients is stored.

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
let owner: Awaited<ReturnType<typeof addStaff>>;
let leslie: Awaited<ReturnType<typeof addStaff>>;
let rosa: Awaited<ReturnType<typeof addStaff>>;

const as = (who: { userId: string } | null) => {
  session.reader = who ? h.as(who.userId) : null;
  session.admin = h.service;
};
const req = (path: string, body?: unknown) =>
  new NextRequest(`https://app.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.47.${Math.floor(++ip / 250)}.${ip % 250}`, "user-agent": "vitest" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const progressRoute = async () => await import("@/app/api/staff/training/progress/route");
const boardRoute = async () => await import("@/app/api/staff/training/board/route");

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  h = await startHarness();
  owner = await addStaff(h, "admin", "dueno", "Dueño Ejemplo");
  leslie = await addStaff(h, "sales", "ventas1", "Vendedora Ejemplo");
  rosa = await addStaff(h, "specialist", "rosa", "Rosa Ejemplo");
}, 60_000);

const passedSimple = { v: 1, modules: { simple: { passedAt: "2026-12-07T15:00:00.000Z", misses: { "simple-1": 1 }, runs: 1 } }, practice: { info: { best: 4, tries: 1 } } };

describe("a teammate's own progress", () => {
  it("starts empty, saves for the signed-in teammate only, and keeps only known ids", async () => {
    as(leslie);
    const r = await progressRoute();
    expect(await (await r.GET()).json()).toEqual({ progress: { v: 1, modules: {}, practice: {} } });
    const saved = await r.POST(req("/api/staff/training/progress", { progress: { ...passedSimple, modules: { ...passedSimple.modules, fake: { passedAt: null, misses: {}, runs: 1 } } }, userId: rosa.userId }));
    expect(saved.status).toBe(200);
    expect(((await saved.json()) as { progress: unknown }).progress).toEqual(passedSimple);
    const rows = await h.sql<{ user_id: string }>("select user_id from public.staff_learning_progress");
    expect(rows.map((x) => x.user_id)).toEqual([leslie.userId]);
  });

  it("merges a second device's copy instead of overwriting it", async () => {
    as(leslie);
    const r = await progressRoute();
    const other = { v: 1, modules: { simple: { passedAt: null, misses: { "simple-2": 2 }, runs: 0 } }, practice: {} };
    const body = (await (await r.POST(req("/api/staff/training/progress", { progress: other }))).json()) as { progress: typeof passedSimple };
    expect(body.progress.modules.simple).toEqual({ passedAt: "2026-12-07T15:00:00.000Z", misses: { "simple-1": 1, "simple-2": 2 }, runs: 1 });
    expect(body.progress.practice).toEqual({ info: { best: 4, tries: 1 } });
  });

  it("row level security: a teammate reads their own row, not anyone else's; an administrator reads all; nobody writes directly", async () => {
    expect((await h.as(leslie.userId).from("staff_learning_progress").select("user_id")).data).toHaveLength(1);
    expect((await h.as(rosa.userId).from("staff_learning_progress").select("user_id")).data).toHaveLength(0);
    expect((await h.as(owner.userId).from("staff_learning_progress").select("user_id")).data).toHaveLength(1);
    const write = await h.as(rosa.userId).from("staff_learning_progress").insert({ user_id: rosa.userId, progress: passedSimple });
    expect(write.error).not.toBeNull();
  });

  it("refuses anyone signed out", async () => {
    as(null);
    expect((await (await progressRoute()).GET()).status).toBe(503);
  });
});

describe("the owner's board", () => {
  it("is for administrators only, and lists every active teammate with their progress", async () => {
    as(leslie);
    expect((await (await boardRoute()).GET()).status).toBe(403);
    as(rosa);
    expect((await (await boardRoute()).GET()).status).toBe(403);
    as(owner);
    const res = await (await boardRoute()).GET();
    expect(res.status).toBe(200);
    const { members } = (await res.json()) as { members: { handle: string; name: string; progress: { modules: Record<string, unknown> } }[] };
    expect(members.map((m) => m.handle).sort()).toEqual(["dueno", "rosa", "ventas1"]);
    expect(members.find((m) => m.handle === "ventas1")?.progress.modules.simple).toBeTruthy();
    expect(members.find((m) => m.handle === "rosa")?.progress).toEqual({ v: 1, modules: {}, practice: {} });
  });
});
