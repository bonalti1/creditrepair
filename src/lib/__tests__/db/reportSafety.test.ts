import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { POST as checkRounds } from "@/app/api/cron/rounds/route";
import { POST as pull } from "@/app/api/reports/pull/route";
import { POST as importJson } from "@/app/api/reports/import/route";
import { importReportForUser, validateReport } from "../../domain/importReport";
import { DEMO_RAW_REPORT } from "../../demo";
import * as monitoring from "../../monitoring";
import { identityIqAdapter } from "../../monitoring/identityiq";
import { fetchClientReport } from "../../monitoring/refresh";
import { loadMonitoringState, monitoringState, recordReportAsProof } from "../../monitoring/subscription";
import { importStaffReport } from "../../staff/actions";
import { recordPosting } from "./mailFixture";
import { startHarness, type Harness } from "./pg";
import { addClient, addStaff, ago, sampleReport, signAgreement } from "./seed";

const session = vi.hoisted(() => ({ admin: null as unknown, client: "" }));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: () => session.admin }));
vi.mock("@/lib/supabase/server", () => ({
  resolveActingUser: async () => ({ userId: session.client, via: "session" }),
}));

let h: Harness;
const request = (body: unknown = {}) => new Request("https://app.test", {
  method: "POST", headers: { "x-webhook-secret": "test-clock" }, body: JSON.stringify(body),
});
beforeAll(async () => {
  h = await startHarness();
  session.admin = h.service;
  session.client = await addClient(h);
  await signAgreement(h, session.client, { signedDaysAgo: 90 });
  const previous = sampleReport(70, (raw) => {
    raw.bureaus.equifax!.tradelines.push({ ...raw.bureaus.equifax!.tradelines[1]!, creditor: "Prior collection" });
  });
  await importReportForUser(h.service, session.client, previous);
  const { error } = await h.service.from("attack_rounds").insert({
    user_id: session.client, round_number: 1, status: "mailed", mailed_at: ago(60),
  });
  if (error) throw error;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
afterAll(async () => { await h?.pg.close(); });

async function assertUnchanged() {
  const user = [session.client];
  expect(await h.sql("select status from public.attack_rounds where user_id = $1", user)).toEqual([{ status: "mailed" }]);
  expect(await h.sql("select source from public.report_pulls where user_id = $1", user)).toEqual([{ source: "upload" }]);
  expect(await h.sql("select 1 from public.report_items where user_id = $1 and status = 'deleted'", user)).toEqual([]);
  expect(await h.sql("select 1 from public.item_results where user_id = $1", user)).toEqual([]);
  expect(await h.sql("select 1 from public.monitoring_subscriptions where user_id = $1", user)).toEqual([]);
}

describe("live report boundaries", () => {
  it("does not infer a working partner from a name or filled settings", () => {
    for (const key of ["", "demo", "array", "identityiq", "smartcredit", "other", "constructor", "__proto__"]) {
      const settings = {
        MONITORING_PROVIDER: key,
        MONITORING_API_KEY: "test", MONITORING_API_BASE_URL: "https://partner.test",
        SMARTCREDIT_API_KEY: "test", SMARTCREDIT_API_BASE_URL: "https://partner.test",
      };
      expect(monitoring.reportSource(settings).mode).toBe("unavailable");
      expect(monitoring.getMonitoringAdapter(settings)).toBeNull();
    }
    expect(monitoring.reportSource({ MONITORING_PROVIDER: "manual" }).mode).toBe("manual");
  });

  it("fails the heartbeat with no live source, and allows an explicit manual handoff", async () => {
    vi.stubEnv("N8N_WEBHOOK_SECRET", "test-clock");
    for (const source of ["", "demo", "identityiq", "smartcredit", "array"]) {
      vi.stubEnv("MONITORING_PROVIDER", source);
      const response = await checkRounds(request());
      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ due: 1, done: 0, pendingManual: 1, error: "provider_unavailable" });
      expect((await pull(request())).status).toBe(503);
    }
    expect(await h.sql("select last_error from public.cron_heartbeats where job = 'rounds'")).toEqual([{ last_error: "provider_unavailable" }]);
    vi.stubEnv("MONITORING_PROVIDER", "manual");
    const response = await checkRounds(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ due: 1, done: 0, pendingManual: 1, failed: 0, error: null });
    expect(await h.sql("select last_error from public.cron_heartbeats where job = 'rounds'")).toEqual([{ last_error: null }]);
    expect((await importJson(request({ report: sampleReport(1) }))).status).toBe(403);
    await assertUnchanged();
  });

  it("rejects sample, missing, stale, incomplete and replayed data before any writes", async () => {
    for (const source of ["demo", "demo-identityiq", "Demo-SmartCredit", "plantilla", "sample", " "]) {
      await expect(importReportForUser(h.service, session.client, { ...DEMO_RAW_REPORT, source, pulledAt: ago(1) })).rejects.toThrow("sample_report");
    }
    const missing = sampleReport(1);
    delete missing.bureaus.experian;
    const incomplete = sampleReport(1);
    Reflect.deleteProperty(incomplete.bureaus.equifax!, "tradelines");
    const empty = sampleReport(1);
    empty.bureaus.transunion!.inquiries = [];
    for (const raw of [missing, incomplete, empty]) {
      await expect(importReportForUser(h.service, session.client, raw)).rejects.toThrow("incomplete_report");
    }
    const admin = await addStaff(h, "admin", "safety");
    const reviewed = await importStaffReport(h.service, h.as(admin.userId), admin, {
      clientId: session.client, readerKey: "credalti_json", source: JSON.stringify(incomplete),
    });
    expect(reviewed).toMatchObject({ ok: false, status: 409, code: "import_blocked" });
    await expect(importReportForUser(h.service, session.client, sampleReport(90))).rejects.toThrow("not_newer");
    await expect(importReportForUser(h.service, session.client, sampleReport(-1))).rejects.toThrow("invalid_report_date");
    const expected = { provider: "identityiq", dueAt: ago(10) };
    expect(() => validateReport(sampleReport(1), expected)).toThrow("provider_mismatch");
    expect(() => validateReport({ ...sampleReport(15), source: "identityiq" }, expected)).toThrow("stale_report");
    expect(() => validateReport({ ...missing, source: "identityiq" }, expected)).toThrow("incomplete_report");
    expect(() => validateReport({ ...sampleReport(1), source: "identityiq" }, expected)).not.toThrow();
    await assertUnchanged();
  });

  it("does not call a partner with a local user id, a suspended account, or unknown status", async () => {
    const client = await addClient(h);
    await signAgreement(h, client);
    const adapter = { ...identityIqAdapter, importReady: true, getSubscriptionStatus: vi.fn(identityIqAdapter.getSubscriptionStatus), fetchReport: vi.fn(identityIqAdapter.fetchReport) };
    await expect(fetchClientReport(h.service, client, adapter)).rejects.toThrow("provider_account_required");
    await h.sql("insert into public.monitoring_subscriptions (user_id, provider, external_id, status) values ($1, 'identityiq', 'linked', 'active')", [client]);
    await expect(fetchClientReport(h.service, client, adapter)).rejects.toThrow("subscription_unverified");
    adapter.getSubscriptionStatus.mockResolvedValueOnce("past_due");
    await expect(fetchClientReport(h.service, client, adapter)).rejects.toThrow("subscription_inactive");
    await expect(fetchClientReport(h.service, client, adapter)).rejects.toThrow("subscription_inactive");
    expect(adapter.getSubscriptionStatus).toHaveBeenCalledTimes(2);
    expect(adapter.fetchReport).not.toHaveBeenCalled();
  });

  it("keeps uptime public and reports pilot blockers only on the protected health check", async () => {
    const { GET } = await import("@/app/api/health/route");
    vi.stubEnv("N8N_WEBHOOK_SECRET", "test-clock");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://db.test");
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "example-anon");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "example-service-key");
    vi.stubEnv("MONITORING_PROVIDER", "manual");
    vi.stubEnv("LOB_API_KEY", "test_sandbox");
    const open = await GET(new Request("https://app.test/api/health"));
    expect(await open.json()).toEqual({ ok: true });
    const protectedResponse = await GET(new Request("https://app.test/api/health", { headers: { "x-webhook-secret": "test-clock" } }));
    const body = await protectedResponse.json();
    expect(body.readyForCustomers).toBe(false);
    expect(body.blocking).toContain("Launch checklist");
    expect(body.blocking).toContain("Mail (Lob)");
    expect(body.blocking).not.toContain("Report source");
    expect(JSON.stringify(body)).toContain("pilot_approval");
    expect(JSON.stringify(body)).not.toMatch(/example-service-key|test_sandbox|test-clock/);
  });

  it("preserves explicit holds and ignores invalid subscription proof", async () => {
    for (const status of ["past_due", "canceled"]) {
      const client = await addClient(h);
      await h.sql("insert into public.monitoring_subscriptions (user_id, provider, status) values ($1, 'identityiq', $2)", [client, status]);
      await importReportForUser(h.service, client, sampleReport(1));
      expect(await loadMonitoringState(h.service, client)).toMatchObject({ active: false, reason: status });
    }
    for (const pulledAt of ["invalid", ago(-1), ago(60)]) {
      expect(monitoringState({ subscriptionStatus: "active", lastPulledAt: pulledAt }).active).toBe(false);
      await recordReportAsProof(h.service, session.client, "identityiq", pulledAt);
    }
    await recordReportAsProof(h.service, session.client, "demo", ago(1));
    await assertUnchanged();
    const legacy = await addClient(h);
    await h.sql("insert into public.report_pulls (user_id, source, pulled_at, raw) values ($1, 'demo', now(), '{}'::jsonb)", [legacy]);
    expect((await loadMonitoringState(h.service, legacy)).active).toBe(false);
    await expect(importReportForUser(h.service, legacy, sampleReport(1))).rejects.toThrow("unverified_baseline");
  });

  it("fails a live heartbeat on an incomplete response and leaves the due round open", async () => {
    vi.stubEnv("N8N_WEBHOOK_SECRET", "test-clock");
    const client = await addClient(h);
    await signAgreement(h, client, { signedDaysAgo: 90 });
    await importReportForUser(h.service, client, sampleReport(70));
    const [round] = await h.sql<{ id: string }>(
      "insert into public.attack_rounds(user_id, round_number, status, mailed_at) values ($1, 1, 'mailed', $2) returning id",
      [client, ago(60)],
    );
    await h.sql(`insert into public.letters(user_id, round_id, target_type, target_key, target_name, template_key, escalation_stage, body, status, mailed_at)
      values ($1, $2, 'bureau', 'equifax', 'Equifax', 'dispute_611_accounts', 'initial', 'Test', 'mailed', $3)`, [client, round.id, ago(60)]);
    await recordPosting(h, round.id);
    await h.sql("insert into public.monitoring_subscriptions (user_id, provider, external_id, status) values ($1, 'identityiq', 'linked', 'active')", [client]);
    const partial = sampleReport(1);
    partial.source = "identityiq";
    delete partial.bureaus.experian;
    const fetchReport = vi.fn(async () => partial);
    vi.spyOn(monitoring, "reportSource").mockReturnValue({
      mode: "live",
      adapter: { ...identityIqAdapter, importReady: true, getSubscriptionStatus: async () => "active", fetchReport },
    });
    const response = await checkRounds(request());
    expect(response.status).toBe(503);
    const payload = await response.json();
    expect(payload.processed).toContainEqual({ userId: client, round: 1, ok: false, error: "incomplete_report" });
    expect(fetchReport).toHaveBeenCalledWith("linked");
    expect(await h.sql("select last_error from public.cron_heartbeats where job = 'rounds'")).toEqual([{ last_error: "report_refresh_failed" }]);
    expect(await h.sql("select status from public.attack_rounds where id = $1", [round.id])).toEqual([{ status: "mailed" }]);
    expect(await h.sql("select source from public.report_pulls where user_id = $1", [client])).toEqual([{ source: "upload" }]);
    expect(await h.sql("select 1 from public.item_results where user_id = $1", [client])).toEqual([]);
  });
});
