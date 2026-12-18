import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { contactOptedOut, emailConsentAt, whatsappConsentAt } from "../../autopilot/consent";
import { isOptedOut, queueStatus, recordOptChange } from "../../autopilot/store";
import { loadFunnelRows, loadReviews, optedOut, purgeReview, reviewAvailable, runRetention, sendOptions } from "../../live/server";
import { signMetaPayload } from "../../security/signatures";
import { twilioSignature } from "../../live/sms";
import { startHarness, type Harness } from "./pg";
import { addClient, uid } from "./seed";

const session = vi.hoisted(() => ({ admin: null as unknown }));
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: () => session.admin }));

let h: Harness;
const secret = "consent-fixture";
const base = "https://example.test";
const mockedFetch = vi.fn(async () => new Response(JSON.stringify({ messages: [{ id: "test-answer" }] }), { status: 200 }));
const request = (path: string, fields: object) => new Request(base + path, {
  method: "POST", headers: { "content-type": "application/json", "x-credalti-secret": secret, "x-webhook-secret": secret },
  body: JSON.stringify(fields),
});

beforeAll(async () => {
  vi.stubGlobal("fetch", mockedFetch);
  for (const name of ["N8N_WEBHOOK_SECRET", "WHATSAPP_APP_SECRET", "WHATSAPP_ACCESS_TOKEN", "WHATSAPP_PHONE_NUMBER_ID", "LIVE_FUNNEL_WEBHOOK_SECRET", "TWILIO_AUTH_TOKEN", "HIGHLEVEL_WEBHOOK_SECRET"]) vi.stubEnv(name, secret);
  vi.stubEnv("NEXT_PUBLIC_APP_URL", base);
  vi.stubEnv("SMS_FUNNEL_ENABLED", "on");
  h = await startHarness();
  session.admin = h.service;
}, 60_000);
afterAll(async () => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await h?.pg.close();
});

describe("one suppression decision across signup, callbacks and the outbound queue", () => {
  it("keeps a lead's STOP through signup, cancels queued messages on a new phone stop, and honors an account stop by phone", async () => {
    const phone = "+17135550601";
    await recordOptChange(h.service, { phone, userId: null, kind: "opt_out", channel: "whatsapp", occurredAt: "2025-01-01T12:00:00Z" });
    const userId = await addClient(h, { phone });
    expect(await isOptedOut(h.service, userId)).toBe(true);
    expect(await queueStatus(h.service, userId, { kind: "report_changes", pullId: "opted", goneCount: 1 })).toBe("skipped");
    await recordOptChange(h.service, { userId, kind: "opt_in", channel: "app", occurredAt: "2025-01-01T13:00:00Z" });
    expect(await optedOut(h.service, phone, "whatsapp")).toBe(false);
    expect(await queueStatus(h.service, userId, { kind: "report_changes", pullId: "before-stop", goneCount: 1 })).toBe("queued");
    await recordOptChange(h.service, { phone, userId: null, kind: "opt_out", channel: "email", occurredAt: "2025-01-01T14:00:00Z" });
    expect(await h.sql("select status, note from public.outbound_messages where user_id = $1", [userId])).toEqual([{ status: "cancelled", note: "opted_out" }]);
    await recordOptChange(h.service, { userId, kind: "opt_in", channel: "app", occurredAt: "2025-01-01T14:00:00Z" });
    expect(await isOptedOut(h.service, userId)).toBe(true);
    await recordOptChange(h.service, { userId, kind: "opt_out", channel: "app" });
    expect(await contactOptedOut(h.service, { phone })).toBe(true);
    const alternate = "+17135550610";
    await recordOptChange(h.service, { userId: null, phone: alternate, kind: "opt_in", channel: "whatsapp" });
    expect(await contactOptedOut(h.service, { userId, phone: alternate })).toBe(true);
    await expect(contactOptedOut(h.as(userId), { phone })).rejects.toThrow(/verify/);
  });

  it("orders Meta preferences by provider event time, suppresses old START and deduplicates even after chat insertion failed", async () => {
    const { POST } = await import("@/app/api/webhooks/whatsapp/route");
    const phone = "+17135550602";
    const send = (id: string, text: string, age: number) => {
      const msg = { id, from: phone.slice(1), type: "text", text: { body: text }, timestamp: String(Math.floor(Date.now() / 1000) - age) };
      const body = JSON.stringify({ entry: [{ changes: [{ value: { messages: [msg] } }] }] });
      return POST(new Request(base + "/api/webhooks/whatsapp", { method: "POST", headers: { "x-hub-signature-256": signMetaPayload(body, secret) }, body }));
    };
    await h.sql("alter table public.chat_messages add constraint fail_chat_once check (external_id <> 'consent-retry')");
    expect((await send("consent-retry", "STOP", 60)).status).toBe(503);
    await h.sql("alter table public.chat_messages drop constraint fail_chat_once");
    expect((await send("consent-retry", "STOP", 60)).status).toBe(200);
    expect((await send("consent-older", "START", 90)).status).toBe(200);
    expect(await optedOut(h.service, phone, "whatsapp")).toBe(true);
    expect(await h.sql("select kind from public.message_opt_outs where phone_e164 = $1 order by at", [phone])).toEqual([{ kind: "opt_in" }, { kind: "opt_out" }]);
    await send("consent-new", "START", 10);
    await send("consent-retry", "STOP", 1);
    expect(await optedOut(h.service, phone, "whatsapp")).toBe(false);
  });

  it("cannot replay START through HighLevel or SMS", async () => {
    const { POST } = await import("@/app/api/webhooks/highlevel/optout/route");
    const phone = "+17135550603";
    const fields = { phone, message: "START", messageId: "first", sentAt: new Date(Date.now() - 25000).toISOString() };
    const send = (body: object) => POST(request("/api/webhooks/highlevel/optout", body));
    await send(fields);
    await send({ phone, message: "STOP" });
    await send(fields);
    await send({ phone, message: "START" });
    expect(await optedOut(h.service, phone, "whatsapp")).toBe(true);
    const sms = await import("@/app/api/webhooks/sms/route");
    const text = (Body: string, MessageSid: string) => {
      const data = { From: "+17135550604", Body, MessageSid };
      const url = base + "/api/webhooks/sms";
      return sms.POST(new Request(url, { method: "POST", headers: { "x-twilio-signature": twilioSignature(url, data, secret) }, body: new URLSearchParams(data) }));
    };
    await text("START", "SM601");
    await text("STOP", "SM602");
    await text("START", "SM601");
    expect(await optedOut(h.service, "+17135550604", "sms")).toBe(true);
    expect(await h.sql("select kind from public.live_sms_opt_outs where phone_e164 = '+17135550604'")).toHaveLength(2);
  });

  it("guards direct WhatsApp text and templates at provider dispatch", async () => {
    const { sendWhatsAppText, sendWhatsAppTemplate } = await import("../../integrations/whatsapp");
    const phone = "+17135550609";
    const userId = await addClient(h, { phone });
    await recordOptChange(h.service, { userId, kind: "opt_out", channel: "app" });
    mockedFetch.mockClear();
    expect((await sendWhatsAppText(phone.slice(1), "Hello")).sent).toBe(false);
    expect((await sendWhatsAppTemplate(phone, { name: "notice", locale: "en", rendered: "Hello", params: [] })).sent).toBe(false);
    expect(mockedFetch).not.toHaveBeenCalled();
  });

  it("sends nothing through the retired direct n8n relay, including on retries", async () => {
    const { POST } = await import("@/app/api/webhooks/n8n/route");
    mockedFetch.mockClear();
    const userId = await addClient(h, { phone: "+17135550605" });
    for (const action of ["attack_ready", "day40_reengage", "day40_reengage"]) {
      expect((await POST(request("/api/webhooks/n8n", { userId, action }))).status).toBe(410);
    }
    expect(mockedFetch).not.toHaveBeenCalled();
  });
});

describe("live class handoffs and cleanup", () => {
  it("keeps contact permission specific to the channel and explicit action", async () => {
    const now = new Date();
    const yes = "Acepto que Credalti me contacte por WhatsApp.";
    expect(whatsappConsentAt(yes, now)).toBe(now.toISOString());
    expect(emailConsentAt(yes, now)).toBeNull();
    for (const wording of ["I do not agree to WhatsApp messages.", "I agree to email contact. WhatsApp is available.", "I agree to messages but never on WhatsApp.", "WhatsApp number provided", "No autorizo mensajes de WhatsApp."]) {
      expect(whatsappConsentAt(wording, now)).toBeNull();
    }
    const settings = await sendOptions(h.service, { phone_e164: "+17135550606" }, { consent_messages_at: now.toISOString(), consent_messages_text: "No autorizo WhatsApp." }, now);
    expect(settings.whatsapp).toBe("no_consent");
  });

  it("only acknowledges a persisted social handoff, deduplicates the retry and saves no grant for a generic disclaimer", async () => {
    const { POST } = await import("@/app/api/webhooks/live/route");
    const body = { phone: "7135550607", eventId: "ig-123", platform: "instagram", keyword: "INFO", consentText: "I agree to email messages. WhatsApp is also available." };
    await h.sql("alter table public.live_leads add constraint reject_comment_once check (comment_received_at is null)");
    const submit = (fields: typeof body & { consentAt?: string } = body) => POST(request("/api/webhooks/live", fields));
    expect((await submit()).status).toBe(500);
    expect(await h.sql("select * from public.live_comment_receipts")).toHaveLength(0);
    await h.sql("alter table public.live_leads drop constraint reject_comment_once");
    expect((await submit()).status).toBe(200);
    expect(await (await submit()).json()).toMatchObject({ ok: true, outcome: "duplicate" });
    expect(await h.sql("select consent_messages_at from public.live_leads where comment_received_at is not null")).toEqual([{ consent_messages_at: null }]);
    const grant = { ...body, consentText: "I agree to receive WhatsApp messages from Credalti." };
    await submit({ ...grant, eventId: "no-time" });
    await submit({ ...grant, eventId: "future-time", consentAt: new Date(Date.now() + 86400000).toISOString() });
    expect(await h.sql("select 1 from public.live_leads where consent_messages_at is not null")).toHaveLength(0);
    await submit({ ...grant, eventId: "ig-124", consentAt: "2025-08-01T16:23:01Z" });
    expect(await h.sql("select 1 from public.live_leads where consent_messages_at = '2025-08-01T16:23:01Z'")).toHaveLength(1);
    expect(await h.sql("select 1 from public.live_leads where consent_messages_at is not null")).toHaveLength(1);
    expect(await h.sql("select 1 from public.live_comment_receipts")).toHaveLength(4);
    const { submitForm } = await import("../../live/server");
    const form = await submitForm(h.service, { firstName: "April", phone: "+17135550607", email: "april@example.test", state: "TX", goal: "general", locale: "en", consentMessages: true, consentReport: true, consentSms: false, origin: { tag: "comment", platform: "instagram", src: "ig-comment", campaign: null, keyword: "INFO" }, utm: null, ad: null, now: new Date() });
    expect(form.ok).toBe(true);
    expect(await h.sql("select 1 from public.live_leads where consent_messages_text like '%by email%' and form_at is not null")).toHaveLength(1);
  });

  it("rolls back a partial database purge and retries even a manual deletion before its due date", async () => {
    const id = uid();
    const reviewId = uid();
    await h.sql("insert into public.leads(id, phone_e164, source) values ($1, '+17135550608','live')", [id]);
    await h.sql("insert into public.live_reviews(id, lead_id, status, raw, delete_after) values ($1, $2, 'ready', '{}', now() + interval '30 days')", [reviewId, id]);
    await h.sql("insert into public.live_report_files(review_id, storage_path, file_kind, file_bytes, envelope) values ($1, $2, 'text', 32, '{}')", [reviewId, `${reviewId}/${uid()}.txt`]);
    await h.sql("alter table public.live_reviews add constraint purge_once check (deleted_at is null)");
    await expect(purgeReview(h.service, reviewId, new Date())).rejects.toThrow(/retry/);
    expect(await h.sql("select 1 from public.live_report_files where review_id = $1 and envelope is not null", [reviewId])).toHaveLength(1);
    expect(await reviewAvailable(h.service, reviewId)).toBe(false);
    await h.sql("alter table public.live_reviews drop constraint purge_once");
    expect((await runRetention(h.service, new Date())).deleted).toBe(1);
    expect(await h.sql("select 1 from public.live_report_files where review_id = $1 and envelope is not null", [reviewId])).toHaveLength(0);
    expect((await runRetention(h.service, new Date())).deleted).toBe(0);
  });

  it("keeps all open reviews visible across multiple pages and batches of joins", async () => {
    await h.sql("insert into public.leads(phone_e164, source) select '+1832555' || (1000 + n)::text,'live' from generate_series(1,351) n");
    await h.sql("insert into public.live_leads(lead_id, tag) select id, 'comment' from public.leads where phone_e164 like '+1832555%'");
    await h.sql("insert into public.live_reviews(lead_id, status, delete_after) select id,'ready',now() + interval '30 days' from public.leads where phone_e164 like '+1832555%'");
    expect((await loadReviews(h.service)).length).toBe(351);
    expect((await loadFunnelRows(h.service)).length).toBeGreaterThanOrEqual(351);
  });
});
