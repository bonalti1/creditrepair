import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { loadDiyLaunch, resetDiyLaunchMemo, diyOffered, setDiyLaunch } from "../../service/diyLaunchServer";
import { startHarness, type Harness } from "./pg";
import { addClient, addStaff } from "./seed";

// Migration 0049 («Offer Credalti DIY to the public», docs/SERVICE-OPTIONS.md)
// against the real migrations, with row level security: off with no record;
// administrators switch it (recorded with who and when, append-only); nobody
// else can; the server reads it per request; a client cannot choose DIY while
// it is off, and a client who signed DIY is not touched.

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
let sales: Awaited<ReturnType<typeof addStaff>>;
let clientId: string;
const as = (who: SupabaseClient | null) => {
  session.reader = who;
  session.admin = h.service;
};
const request = (path: string, body?: unknown) =>
  new Request(`https://app.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.46.${Math.floor(++ip / 250)}.${ip % 250}` },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  h = await startHarness();
  admin = await addStaff(h, "admin", "carmen", "Carmen Ruiz");
  sales = await addStaff(h, "sales", "luis", "Luis Paz");
  clientId = await addClient(h, { phone: "+17135559946" });
  session.admin = h.service;
});

afterAll(async () => {
  await h?.pg.close();
});

describe("«Offer Credalti DIY to the public»", () => {
  it("is off with no record, and the server says so", async () => {
    resetDiyLaunchMemo();
    expect((await loadDiyLaunch(h.service)).offered).toBe(false);
    expect(await diyOffered()).toBe(false);
    const [row] = await h.sql<{ on: boolean }>(`select public.diy_offered() as on`);
    expect(row!.on).toBe(false);
  });

  it("a client cannot choose DIY while it is off; Complete is fine", async () => {
    const route = await import("@/app/api/service-option/route");
    as(h.as(clientId));
    resetDiyLaunchMemo();
    expect((await route.POST(request("/api/service-option", { option: "diy", via: "app" }))).status).toBe(409);
    expect((await route.POST(request("/api/service-option", { option: "full_service", via: "app" }))).status).toBe(200);
  });

  it("locks new offers even for admins and keeps the previous switch history", async () => {
    const route = await import("@/app/api/staff/diy-launch/route");
    as(h.as(sales.userId));
    expect((await route.POST(request("/api/staff/diy-launch", { offered: true }))).status).toBe(403);
    as(h.as(clientId));
    expect([401, 403]).toContain((await route.POST(request("/api/staff/diy-launch", { offered: true }))).status);
    as(h.as(admin.userId));
    const on = await route.POST(request("/api/staff/diy-launch", { offered: true }));
    expect(on.status).toBe(409);
    expect(await on.json()).toMatchObject({ error: "complete_only" });
    await expect(setDiyLaunch(h.service, true, admin)).rejects.toThrow("Complete only");
    expect((await loadDiyLaunch(h.service)).history).toEqual([]);

    // Simulate a database where an administrator enabled DIY before the release.
    const saved = await h.as(admin.userId).from("diy_launch_changes").insert({ offered: true, changed_by: admin.userId, changed_by_name: admin.name });
    expect(saved.error).toBeNull();
    const body = await (await route.GET(request("/api/staff/diy-launch"))).json();
    expect(body).toMatchObject({ offered: false, locked: true, last: { by: "Carmen Ruiz", offered: true } });
    resetDiyLaunchMemo();
    expect(await diyOffered()).toBe(false);
    expect((await loadDiyLaunch(h.service)).offered).toBe(false);
    const client = await import("@/app/api/service-option/route");
    as(h.as(clientId));
    expect((await client.POST(request("/api/service-option", { option: "diy", via: "app" }))).status).toBe(409);
    const [row] = await h.sql<{ on: boolean }>(`select public.diy_offered() as on`);
    expect(row!.on).toBe(true);
    const state = await setDiyLaunch(h.service, false, { userId: admin.userId, name: "Carmen Ruiz" });
    expect(state.offered).toBe(false);
    expect(state.history.map((c) => c.offered)).toEqual([false, true]);
  });

  it("row level security: administrators read and insert as themselves; nobody else; never edited or deleted", async () => {
    const adminDb = h.as(admin.userId);
    const read = await adminDb.from("diy_launch_changes").select("offered");
    expect(read.error).toBeNull();
    expect((read.data ?? []).length).toBeGreaterThan(0);
    for (const who of [h.as(sales.userId), h.as(clientId), h.anon]) {
      const { data } = await who.from("diy_launch_changes").select("offered");
      expect(data ?? []).toEqual([]);
      const { error } = await who.from("diy_launch_changes").insert({ offered: true, changed_by: sales.userId, changed_by_name: "Luis" });
      expect(error).not.toBeNull();
    }
    // As someone else: refused.
    expect((await adminDb.from("diy_launch_changes").insert({ offered: true, changed_by: sales.userId, changed_by_name: "Luis" })).error).not.toBeNull();
    expect((await adminDb.from("diy_launch_changes").insert({ offered: false, changed_by: admin.userId, changed_by_name: "Carmen" })).error).toBeNull();
    await expect(h.sql(`update public.diy_launch_changes set offered = true`)).rejects.toThrow();
    await expect(h.sql(`delete from public.diy_launch_changes`)).rejects.toThrow();
  });
});
