import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { ALERT_PAGE, deliverAlerts, loadAlertMembers, pendingAlerts, sweepAlerts, type AlertTarget } from "../../control/alertsServer";
import { generateVapidKeys } from "../../push/webPush";
import { startHarness, type Harness } from "./pg";
import { addStaff } from "./seed";

const session = vi.hoisted(() => ({ reader: null as SupabaseClient | null, admin: null as SupabaseClient | null }));
vi.mock("@/lib/supabase/server", () => ({ getServerSupabase: async () => session.reader }));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: () => session.admin }));

let h: Harness;
const config = { ...generateVapidKeys(), subject: "mailto:demo@example.com" };
beforeAll(async () => {
  h = await startHarness();
  session.admin = h.service;
}, 90_000);
afterAll(async () => { await h?.pg.close(); });

async function setup(handle: string) {
  const admin = await addStaff(h, "admin", handle);
  await h.sql("insert into public.staff_alert_topics(user_id, topic, enabled) values ($1,'escalation',true)", [admin.userId]);
  const member = (await loadAlertMembers(h.service)).find((m) => m.userId === admin.userId)!;
  const targets = (n: number): AlertTarget[] => Array.from({ length: n }, (_, i) => ({
    member, topic: "escalation", key: "escalation:" + i, text: { title: "Escalation " + i, body: "Review in Control" }, url: "/equipo/control",
  }));
  return { admin, targets };
}

describe("staff alerts from sweep through display", () => {
  it("recovers failed one-off pushes on the next sweep, even across database pages, and throttles accepted pushes", async () => {
    const { admin, targets } = await setup("owner-retry");
    await h.sql("insert into public.staff_push_subscriptions(user_id, endpoint) values ($1, 'https://fcm.googleapis.com/fcm/send/retry')", [admin.userId]);
    const now = new Date();
    const fetcher = vi.fn(async () => new Response(null, { status: 503 }));
    const push = { config, fetcher };
    expect(await deliverAlerts(h.service, targets(405), now, push)).toEqual({ created: 405, pushed: 0 });
    fetcher.mockImplementation(async () => new Response(null, { status: 201 }));
    expect(await sweepAlerts(h.service, now, push)).toEqual({ candidates: 0, created: 0, pushed: 1 });
    expect(await h.sql("select count(*)::int as count from staff_alerts where user_id=$1 and pushed_at is not null and seen_at is null", [admin.userId])).toEqual([{ count: 405 }]);
    expect(await deliverAlerts(h.service, targets(405), now, push)).toEqual({ created: 0, pushed: 0 });
    expect(fetcher).toHaveBeenCalledTimes(2);
    expect((await sweepAlerts(h.service, new Date(+now + 6 * 60_000), push)).pushed).toBe(1);
    expect((await sweepAlerts(h.service, new Date(+now + 31 * 60_000), push)).pushed).toBe(0);
  });

  it("does not mistake a write failure for a duplicate alert", async () => {
    const { targets } = await setup("owner-error");
    const [broken] = targets(1);
    await expect(deliverAlerts(h.service, [{ ...broken, url: "/invalid" }], new Date(), { config: null })).rejects.toThrow(/staff_alerts/);
  });

  it("pages past a failed display, acknowledges only successes, and isolates the member's own alerts", async () => {
    const { admin, targets } = await setup("owner-worker");
    const other = await setup("other-worker");
    const now = new Date();
    await deliverAlerts(h.service, [...targets(ALERT_PAGE + 5), ...other.targets(1)], now, { config: null });
    const reader = h.as(admin.userId);
    session.reader = reader;
    const route = await import("@/app/api/staff/alerts/route");
    const send = (path: string, init?: RequestInit) => {
      const request = new Request("https://app.test" + path, init);
      return init?.method === "POST" ? route.POST(request) : route.GET(request);
    };
    const first = await pendingAlerts(reader, admin, now, null);
    expect(first.alerts).toHaveLength(ALERT_PAGE);
    expect((await pendingAlerts(reader, admin, now, null)).alerts).toEqual(first.alerts);
    const failed = first.alerts[0]!.id;
    const shown = new Set<string>();
    let wake!: (event: { waitUntil: (work: Promise<void>) => void }) => void;
    runInNewContext(readFileSync("public/staff-sw.js", "utf8"), {
      fetch: send,
      self: {
        addEventListener: (name: string, handler: typeof wake) => { if (name === "push") wake = handler; },
        registration: { showNotification: async (_title: string, options: { tag: string }) => {
          if (options.tag === failed) throw new Error("phone unavailable");
          shown.add(options.tag);
        } },
      },
    });
    let task!: Promise<void>;
    wake({ waitUntil: (work) => { task = work; } });
    await task;
    expect(shown.size).toBe(ALERT_PAGE + 4);
    expect((await pendingAlerts(reader, admin, now, null)).alerts.map((a) => a.id)).toEqual([failed]);
    const otherPage = () => pendingAlerts(h.as(other.admin.userId), other.admin, now, null);
    const foreign = (await otherPage()).alerts[0]!.id;
    const post = (ids: unknown[]) => send("/api/staff/alerts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "shown", ids }) });
    expect((await post([foreign])).status).toBe(200);
    expect((await otherPage()).alerts).toHaveLength(1);
    expect((await post(Array(ALERT_PAGE + 1).fill(failed))).status).toBe(400);
    await h.sql("update public.staff_alert_topics set enabled=false where user_id=$1", [admin.userId]);
    expect((await pendingAlerts(reader, admin, now, null)).alerts).toHaveLength(0);
  });
});
