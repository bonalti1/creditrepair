import type { SupabaseClient } from "@supabase/supabase-js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { auditForToken, trackAuditOpened } from "../../audits/server";
import { leadUnsubscribeToken } from "../../audits/unsubscribe";
import { importReportForUser } from "../../domain/importReport";
import { purgeReview } from "../../live/server";
import { resetRateLimits } from "../../security/rateLimit";
import { startHarness, type Harness } from "./pg";
import { addClient, addStaff, assign, sampleReport, signAgreement, uid } from "./seed";

// Migration 0051 («Import Credit Report» and the Lead Audit, docs/FULFILLMENT.md
// and docs/LIVE-FUNNEL.md "The Lead Audit") against the real migrations, with
// row level security: provider imports wait for partner access (nothing
// called), an upload's run is recorded from the pull's own summary with its
// audit, the history and the audits are read only by who sees the case (a
// lead's audit: administrators and specialists), the timeline facts by who
// sees the lead, the records' guards, the private link, the email only with
// consent (and its unsubscribe), WhatsApp as a copied message, never SMS, and
// the audit going with the review.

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
const as = (who: SupabaseClient | null) => {
  session.reader = who;
  session.admin = h.service;
};
const request = (path: string, body?: unknown, form?: Record<string, string>) =>
  new Request(`https://app.test${path}`, {
    method: body === undefined && !form ? "GET" : "POST",
    headers: { ...(form ? { "content-type": "application/x-www-form-urlencoded" } : { "content-type": "application/json" }), "x-forwarded-for": `10.48.${Math.floor(++ip / 250)}.${ip % 250}` },
    ...(form ? { body: new URLSearchParams(form).toString() } : body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => ({ status: res.status, body: (await res.json()) as Record<string, unknown> });

const sent: Array<{ url: string; body: string }> = [];
const fetchMock = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
  sent.push({ url: String(url instanceof Request ? url.url : url), body: typeof init?.body === "string" ? init.body : "" });
  return new Response(JSON.stringify({ id: "email-1" }), { status: 200 });
});

let carmen: Awaited<ReturnType<typeof addStaff>>;
let marta: Awaited<ReturnType<typeof addStaff>>;
let jorge: Awaited<ReturnType<typeof addStaff>>;
let ana: Awaited<ReturnType<typeof addStaff>>;
let client: string;
let leadId: string;
let reviewId: string;
const LEAD_PHONE = "+17135550481";

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  process.env.NEXT_PUBLIC_APP_URL = "https://credalti.test";
  vi.stubGlobal("fetch", fetchMock);
  h = await startHarness();
  session.admin = h.service;
  carmen = await addStaff(h, "admin", "carmen", "Carmen Ruiz");
  marta = await addStaff(h, "specialist", "marta", "Marta Leal");
  jorge = await addStaff(h, "specialist", "jorge", "Jorge Paz");
  ana = await addStaff(h, "sales", "ana", "Ana Prieto");
  client = await addClient(h, { name: "Fidel Carranza", referredBy: "ana" });
  await signAgreement(h, client);
  await assign(h, client, marta.userId);
  await importReportForUser(h.service, client, sampleReport(10));

  // A lead from /live with a ready review (its reading keeps no score; the scores are kept apart).
  leadId = uid();
  reviewId = uid();
  await h.sql(`insert into public.leads (id, phone_e164, source, display_name, locale, salesperson) values ($1, $2, 'live', 'Rosa', 'es', 'ana')`, [leadId, LEAD_PHONE]);
  await h.sql(
    `insert into public.live_leads (lead_id, tag, first_name, email, state, goal, locale, consent_messages_at, consent_messages_text, consent_report_at, consent_report_text, form_at)
     values ($1, 'webinar', 'Rosa', 'rosa@example.com', 'TX', 'mortgage', 'es', now(), $2, now(), $2, now())`,
    [leadId, "I agree that Credalti may contact me on WhatsApp, and by email if I gave one."],
  );
  const raw = sampleReport(3);
  for (const section of Object.values(raw.bureaus)) if (section) delete section.score;
  await h.sql(`insert into public.live_reviews (id, lead_id, status, raw, scores, created_at, ready_at, delete_after) values ($1, $2, 'ready', $3::jsonb, $4::jsonb, now(), now(), now() + interval '30 days')`, [
    reviewId,
    leadId,
    JSON.stringify(raw),
    JSON.stringify({ equifax: 561, experian: 574, transunion: 558 }),
  ]);
}, 90_000);

beforeEach(() => {
  resetRateLimits();
  sent.length = 0;
});

afterAll(async () => {
  for (const k of ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "NEXT_PUBLIC_APP_URL", "EMAIL_API_KEY", "EMAIL_FROM", "UNSUBSCRIBE_SECRET", "NEXT_PUBLIC_COMPANY_ADDRESS"]) delete process.env[k];
  vi.unstubAllGlobals();
  await h?.pg.close();
});

describe("«Import Credit Report»: provider import", () => {
  it("IdentityIQ and SmartCredit wait for partner access: nothing is called, the run says so with the settings it needs", async () => {
    const route = await import("@/app/api/staff/report-imports/route");
    as(h.as(carmen.userId));
    const pulls = (await h.sql(`select 1 from public.report_pulls where user_id = $1`, [client])).length;
    for (const provider of ["identityiq", "smartcredit"] as const) {
      const res = await json(await route.POST(request("/api/staff/report-imports", { action: "provider", clientId: client, provider, autoAudit: true, locale: "en" })));
      expect(res.status).toBe(200);
      expect(res.body.run).toMatchObject({ provider, status: "waiting_partner", auditId: null, itemCount: null });
      expect(String(res.body.message)).toMatch(/waiting for partner API access/);
    }
    expect(String((await h.sql<{ reason: string }>(`select reason from public.report_imports where provider = 'smartcredit'`))[0]!.reason)).toMatch(/SMARTCREDIT_API_KEY, SMARTCREDIT_API_BASE_URL/);
    expect((await h.sql(`select 1 from public.report_pulls where user_id = $1`, [client])).length).toBe(pulls);
    expect(sent).toHaveLength(0);
  });

  it("only who imports reports, for a client whose case they see", async () => {
    const route = await import("@/app/api/staff/report-imports/route");
    as(h.as(ana.userId));
    expect((await route.POST(request("/api/staff/report-imports", { action: "provider", clientId: client, provider: "identityiq", autoAudit: false, locale: "en" }))).status).toBe(403);
    as(h.as(jorge.userId));
    expect((await route.POST(request("/api/staff/report-imports", { action: "provider", clientId: client, provider: "identityiq", autoAudit: false, locale: "en" }))).status).toBe(404);
    expect((await route.GET(request(`/api/staff/report-imports?clientId=${client}`))).status).toBe(404);
  });
});

describe("«Import Credit Report»: an upload, the run and its audit", () => {
  let auditId = "";

  it("records the run from the pull's own summary and makes the client's audit when asked", async () => {
    const reports = await import("@/app/api/staff/reports/route");
    const route = await import("@/app/api/staff/report-imports/route");
    as(h.as(marta.userId));
    const newer = sampleReport(1, (raw) => {
      raw.bureaus.equifax!.inquiries.push({ inquirer: "SAMPLE AUTO FINANCE", date: new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10), type: "hard" });
    });
    const imported = await json(await reports.POST(request("/api/staff/reports", { action: "import", clientId: client, readerKey: "credalti_json", source: JSON.stringify(newer) })));
    expect(imported.status).toBe(200);
    // The browser's numbers are not sent: the server reads the pull's summary.
    const res = await json(await route.POST(request("/api/staff/report-imports", { action: "upload", clientId: client, ok: true, autoAudit: true, locale: "es" })));
    expect(res.status).toBe(200);
    const run = res.body.run as Record<string, unknown>;
    expect(run).toMatchObject({ provider: "upload", status: "succeeded", reason: null, added: 1, removed: 0, autoAudit: true });
    expect(Number(run.itemCount)).toBeGreaterThan(5);
    auditId = String(run.auditId);
    const [audit] = await h.sql<{ user_id: string; locale: string; snapshot: { kind: string; bureaus: Array<{ score: number | null }>; review: unknown[] } }>(`select user_id, locale, snapshot from public.lead_audits where id = $1`, [auditId]);
    expect(audit).toMatchObject({ user_id: client, locale: "es", snapshot: { kind: "client" } });
    expect(audit!.snapshot.bureaus.every((b) => typeof b.score === "number")).toBe(true);
    expect(await h.sql(`select kind, by_name from public.lead_audit_events where audit_id = $1`, [auditId])).toEqual([{ kind: "generated", by_name: "Marta" }]);
    // A failed upload is recorded with its reason.
    const failed = await json(await route.POST(request("/api/staff/report-imports", { action: "upload", clientId: client, ok: false, reason: "This report is older than the one on file.", autoAudit: true, locale: "en" })));
    expect(failed.body.run).toMatchObject({ status: "failed", reason: "This report is older than the one on file.", auditId: null });
  });

  it("the history is read by who sees the case, never sales, another specialist or the client", async () => {
    const route = await import("@/app/api/staff/report-imports/route");
    as(h.as(marta.userId));
    const history = await json(await route.GET(request(`/api/staff/report-imports?clientId=${client}`)));
    expect(history.status).toBe(200);
    expect((history.body.runs as unknown[]).length).toBe(4);
    expect(history.body.monitoring).toMatchObject({ linked: false });
    for (const who of [ana.userId, jorge.userId, client]) {
      expect((await h.as(who).from("report_imports").select("id")).data, who).toEqual([]);
      expect((await h.as(who).from("lead_audits").select("id")).data, who).toEqual([]);
    }
    expect(((await h.as(carmen.userId).from("report_imports").select("id")).data ?? []).length).toBe(4);
    expect(((await h.as(marta.userId).from("lead_audits").select("id")).data ?? []).length).toBe(1);
    // The timeline facts carry no credit data: whoever sees the client (sales, theirs) reads them.
    expect(((await h.as(ana.userId).from("lead_audit_events").select("kind")).data ?? []).length).toBe(1);
  });

  it("a run and an audit are kept as they were", async () => {
    await expect(h.sql(`update public.report_imports set provider = 'demo' where status = 'succeeded'`)).rejects.toThrow(/kept as it was/);
    await expect(h.sql(`update public.report_imports set audit_id = null where status = 'succeeded'`)).resolves.toBeDefined();
    await h.sql(`update public.report_imports set audit_id = $1 where status = 'succeeded'`, [auditId]);
    const other = (await h.sql<{ id: string }>(`insert into public.lead_audits (user_id, locale, snapshot, created_by_name) values ($1, 'en', '{}'::jsonb, 'Carmen') returning id`, [client]))[0]!.id;
    await expect(h.sql(`update public.report_imports set audit_id = $1 where status = 'succeeded'`, [other])).rejects.toThrow(/set once/);
    await expect(h.sql(`delete from public.report_imports where status = 'succeeded'`)).rejects.toThrow(/kept/);
    await expect(h.sql(`update public.lead_audits set snapshot = '{"x":1}'::jsonb where id = $1`, [auditId])).rejects.toThrow(/as it was generated/);
    await expect(h.sql(`update public.lead_audits set locale = 'en' where id = $1`, [auditId])).rejects.toThrow(/never change/);
    await expect(h.sql(`delete from public.lead_audits where id = $1`, [auditId])).rejects.toThrow(/never removed/);
    await expect(h.sql(`insert into public.lead_audits (lead_id, user_id, locale, created_by_name) values ($1, $2, 'en', 'x')`, [leadId, client])).rejects.toThrow();
    await expect(h.sql(`update public.lead_audit_events set kind = 'opened' where audit_id = $1`, [auditId])).rejects.toThrow(/append-only/);
  });

  it("WhatsApp: the message and a wa.me link the teammate opens; a new private link each time; opened once", async () => {
    const route = await import("@/app/api/staff/audits/route");
    as(h.as(marta.userId));
    const res = await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "client", auditId, channel: "whatsapp" })));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ ok: true, channel: "whatsapp", sent: false, subject: null });
    const link = String(res.body.link);
    expect(link).toMatch(/^https:\/\/credalti\.test\/auditoria\/[A-Za-z0-9_-]{20,64}$/);
    expect(String(res.body.body)).toContain(link);
    expect(String(res.body.waHref)).toMatch(/^https:\/\/wa\.me\/\d+\?text=/);
    // Nothing was sent by the app (no provider call at all).
    expect(sent).toHaveLength(0);
    const token = link.split("/auditoria/")[1]!;
    const page = await auditForToken(h.service, token, new Date());
    expect(page).toMatchObject({ state: "ok", startHref: null, view: { kind: "client", locale: "es" } });
    expect(await trackAuditOpened(h.service, token, new Date())).toBe(true);
    expect(await trackAuditOpened(h.service, token, new Date())).toBe(true);
    expect((await h.sql(`select kind from public.lead_audit_events where audit_id = $1 order by at`, [auditId])).map((r) => (r as { kind: string }).kind)).toEqual(["generated", "whatsapp_copied", "opened"]);
    // Sending again replaces the link: the earlier one stops working.
    const again = await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "client", auditId, channel: "whatsapp" })));
    expect((await auditForToken(h.service, token, new Date())).state).toBe("gone");
    expect((await auditForToken(h.service, String(again.body.link).split("/auditoria/")[1]!, new Date())).state).toBe("ok");
    // The client left no email: email is refused. Never SMS: the route takes email or WhatsApp only.
    expect((await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "client", auditId, channel: "email" })))).body.code).toBe("no_email");
    expect((await route.POST(request("/api/staff/audits", { action: "send", kind: "client", auditId, channel: "sms" }))).status).toBe(400);
    // A lead's audit route cannot send a client's audit.
    expect((await route.POST(request("/api/staff/audits", { action: "send", kind: "lead", auditId, channel: "whatsapp" }))).status).toBe(404);
  });
});

describe("the Lead Audit for a /live lead", () => {
  let auditId = "";

  it("reviewers generate it from the review, with the scores kept apart; sales cannot", async () => {
    const route = await import("@/app/api/staff/audits/route");
    as(h.as(ana.userId));
    expect((await route.POST(request("/api/staff/audits", { action: "generate", kind: "lead", reviewId, locale: "es" }))).status).toBe(403);
    as(h.as(marta.userId));
    const res = await json(await route.POST(request("/api/staff/audits", { action: "generate", kind: "lead", reviewId, locale: "es" })));
    expect(res.status).toBe(200);
    const audit = res.body.audit as { id: string; snapshot: { kind: string; firstName: string; bureaus: Array<{ bureau: string; score: number | null }> } };
    auditId = audit.id;
    expect(audit.snapshot).toMatchObject({ kind: "lead", firstName: "Rosa" });
    expect(audit.snapshot.bureaus.map((b) => b.score)).toEqual([561, 574, 558]);
    // Sales sees the timeline fact on their lead, never the audit.
    expect(((await h.as(ana.userId).from("lead_audit_events").select("kind").eq("lead_id", leadId)).data ?? []).length).toBe(1);
    expect((await h.as(ana.userId).from("lead_audits").select("id").eq("lead_id", leadId)).data).toEqual([]);
    const list = await json(await route.GET(request(`/api/staff/audits?leadId=${leadId}`)));
    expect((list.body.audits as unknown[]).length).toBe(1);
  });

  it("email goes from the server only with consent and email set up, with the unsubscribe link; the unsubscribe stops it", async () => {
    const route = await import("@/app/api/staff/audits/route");
    as(h.as(marta.userId));
    // Email not set up: refused, nothing called.
    const off = await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "lead", auditId, channel: "email" })));
    expect(off.body.code).toBe("not_configured");
    expect(sent).toHaveLength(0);
    Object.assign(process.env, { EMAIL_API_KEY: "re_test", EMAIL_FROM: "Credalti <hola@credalti.test>", UNSUBSCRIBE_SECRET: "unsub-secret", NEXT_PUBLIC_COMPANY_ADDRESS: "100 Main St, Houston, TX 77002" });
    const options = await json(await route.GET(request(`/api/staff/audits?options=${auditId}&kind=lead`)));
    expect(options.body.options).toMatchObject({ email: "ready", whatsapp: "ready", emailMasked: "r•••@example.com" });
    const res = await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "lead", auditId, channel: "email" })));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ channel: "email", sent: true, subject: "Tu auditoría de crédito de Credalti" });
    expect(sent).toHaveLength(1);
    const email = JSON.parse(sent[0]!.body) as { to: string[]; text: string; headers: Record<string, string> };
    expect(email.to).toEqual(["rosa@example.com"]);
    expect(email.text).toContain(String(res.body.link));
    const unsubscribe = `https://credalti.test/auditoria/baja?l=${leadId}&t=${leadUnsubscribeToken(leadId, "unsub-secret")}&lang=es`;
    expect(email.text).toContain(unsubscribe);
    expect(email.headers["List-Unsubscribe"]).toBe(`<${unsubscribe}>`);
    expect(await auditForToken(h.service, String(res.body.link).split("/auditoria/")[1]!, new Date())).toMatchObject({ state: "ok", startHref: expect.stringMatching(/option=complete/) });

    // One tap on the unsubscribe page: an opt-out of their number; email and WhatsApp stop.
    const publicRoute = await import("@/app/api/audit/route");
    expect((await publicRoute.POST(request("/api/audit", undefined, { l: leadId, t: "wrong-token-wrong-token-xx" }))).status).toBe(400);
    expect((await publicRoute.POST(request("/api/audit", undefined, { l: leadId, t: leadUnsubscribeToken(leadId, "unsub-secret") }))).status).toBe(303);
    expect(await h.sql(`select kind, channel from public.message_opt_outs where phone_e164 = $1`, [LEAD_PHONE])).toEqual([{ kind: "opt_out", channel: "email" }]);
    expect((await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "lead", auditId, channel: "email" })))).body.code).toBe("opted_out");
    expect((await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "lead", auditId, channel: "whatsapp" })))).body.code).toBe("opted_out");
  });

  it("without messages consent there is no email or WhatsApp handoff", async () => {
    const route = await import("@/app/api/staff/audits/route");
    const other = uid();
    const otherReview = uid();
    await h.sql(`insert into public.leads (id, phone_e164, source) values ($1, '+17135550482', 'live')`, [other]);
    await h.sql(`insert into public.live_leads (lead_id, tag, email, first_name) values ($1, 'ad', 'luis@example.com', 'Luis')`, [other]);
    await h.sql(`insert into public.live_reviews (id, lead_id, status, raw, delete_after) values ($1, $2, 'ready', $3::jsonb, now() + interval '30 days')`, [otherReview, other, JSON.stringify(sampleReport(2))]);
    as(h.as(carmen.userId));
    const made = await json(await route.POST(request("/api/staff/audits", { action: "generate", kind: "lead", reviewId: otherReview, locale: "en" })));
    const id = String((made.body.audit as { id: string }).id);
    expect((await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "lead", auditId: id, channel: "email" })))).body.code).toBe("no_consent");
    expect((await json(await route.POST(request("/api/staff/audits", { action: "send", kind: "lead", auditId: id, channel: "whatsapp" })))).body.code).toBe("no_consent");
  });

  it("goes with the review: content and link deleted, the bare record kept", async () => {
    await purgeReview(h.service, reviewId, new Date());
    const [row] = await h.sql<{ snapshot: unknown; token_hash: string | null; deleted_at: Date | null }>(`select snapshot, token_hash, deleted_at from public.lead_audits where id = $1`, [auditId]);
    expect(row).toMatchObject({ snapshot: null, token_hash: null });
    expect(row!.deleted_at).not.toBeNull();
    expect((await h.sql<{ scores: unknown }>(`select scores from public.live_reviews where id = $1`, [reviewId]))[0]!.scores).toBeNull();
  });
});
