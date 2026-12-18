import type { SupabaseClient } from "@supabase/supabase-js";
import { parseReport } from "../domain/parser";
import type { Bureau } from "../domain/types";
import { sendEmail, type EmailResult, type EmailMessage } from "../integrations/email";
import { contactOptOut, whatsappConsentAt, emailConsentAt } from "../autopilot/consent";
import { unsubscribeUrl } from "../autopilot/unsubscribe";
import { funnelWordsProblem } from "../live/replies";
import { hashToken, newToken, optedOut, reviewAvailable, startHref, TOKEN_PATTERN } from "../live/server";
import type { StaffMember } from "../staff/access";
import { loadStaffClients } from "../staff/load";
import type { StaffClient } from "../staff/types";
import {
  AUDIT_LINK_DAYS,
  auditEmailBody,
  auditEmailSubject,
  auditWhatsAppMessage,
  buildLeadAudit,
  whatsappShareHref,
  type AuditLocale,
  type LeadAuditView,
} from "./leadAudit";
import { auditEventFromRow, auditFromRow } from "./rows";
import { maskEmail, type AuditEvent, type AuditEventKind, type AuditRecord, type AuditSendChannel, type AuditSendOptions, type AuditSendResult } from "./types";
import { leadUnsubscribeUrl, verifyLeadUnsubscribe } from "./unsubscribe";

// The Lead Audit on the server (migration 0051, docs/LIVE-FUNNEL.md "The Lead
// Audit"). Reads that decide who may see an audit go through the member's own
// connection (the read policies: a lead's audit, administrators and
// specialists; a client's, whoever sees the case); every write goes through
// the service role after the route checked the member's capability. The
// person the audit is for reads it only through its private link.

type Row = Record<string, unknown>;
const DAY = 86_400_000;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const firstNameOf = (member: Pick<StaffMember, "name" | "handle">) => member.name.split(" ")[0] || member.handle;

export { auditEventFromRow, auditFromRow };

export type AuditOutcome<T> = ({ ok: true } & T) | { ok: false; status: number; code: string };

function scoresOf(value: unknown): Partial<Record<Bureau, number>> {
  const out: Partial<Record<Bureau, number>> = {};
  if (!value || typeof value !== "object") return out;
  for (const bureau of ["equifax", "experian", "transunion"] as const) {
    const v = (value as Record<string, unknown>)[bureau];
    if (typeof v === "number" && Number.isInteger(v) && v >= 300 && v <= 850) out[bureau] = v;
  }
  return out;
}

async function recordEvent(db: SupabaseClient, audit: Pick<AuditRecord, "id" | "leadId" | "clientId" | "locale">, kind: AuditEventKind, by: string | null, now: Date): Promise<void> {
  const { error } = await db.from("lead_audit_events").insert({ audit_id: audit.id, lead_id: audit.leadId, user_id: audit.clientId, kind, locale: audit.locale, by_name: by?.slice(0, 80) ?? null, at: now.toISOString() });
  if (error) throw new Error(`lead_audit_events: ${error.message}`);
}

// ── Generating ──────────────────────────────────────────────────────────

/** A lead's audit, from their /live review (read through the member's connection: reviewers only). */
export async function generateLeadAuditForReview(
  db: SupabaseClient,
  reader: SupabaseClient,
  member: Pick<StaffMember, "userId" | "name" | "handle">,
  input: { reviewId: string; locale: AuditLocale },
  now: Date,
): Promise<AuditOutcome<{ audit: AuditRecord }>> {
  const { data } = await reader.from("live_reviews").select("id, lead_id, raw, scores, simulated, deleted_at, status").eq("id", input.reviewId).is("purge_requested_at", null).is("imported_at", null).maybeSingle();
  const review = data as Row | null;
  if (!review || review.deleted_at) return { ok: false, status: 404, code: "not_found" };
  if (!review.raw) return { ok: false, status: 409, code: "not_ready" };
  const { data: live } = await db.from("live_leads").select("first_name").eq("lead_id", review.lead_id).maybeSingle();
  let report;
  try {
    report = parseReport(review.raw);
  } catch {
    return { ok: false, status: 422, code: "unreadable" };
  }
  const snapshot = buildLeadAudit({
    report,
    scores: scoresOf(review.scores),
    kind: "lead",
    locale: input.locale,
    firstName: str((live as Row | null)?.first_name),
    preparedBy: firstNameOf(member),
    sample: review.simulated === true,
    now,
  });
  return insertAudit(db, member, { leadId: String(review.lead_id), clientId: null, reviewId: String(review.id), snapshot }, now);
}

/** A client's audit, from their newest report (the member's own read of the client: the case's readers). */
export async function generateClientAudit(
  db: SupabaseClient,
  reader: SupabaseClient,
  member: Pick<StaffMember, "userId" | "name" | "handle">,
  input: { clientId: string; locale: AuditLocale },
  now: Date,
): Promise<AuditOutcome<{ audit: AuditRecord }>> {
  const [client] = await loadStaffClients(reader, { clientId: input.clientId });
  if (!client || !client.signedUpAt) return { ok: false, status: 404, code: "not_found" };
  if (!client.report) return { ok: false, status: 409, code: "no_report" };
  const snapshot = buildLeadAudit({ report: client.report, kind: "client", locale: input.locale, firstName: client.firstName, preparedBy: firstNameOf(member), now });
  return insertAudit(db, member, { leadId: null, clientId: client.id, reviewId: null, snapshot }, now);
}

async function insertAudit(
  db: SupabaseClient,
  member: Pick<StaffMember, "userId" | "name" | "handle">,
  input: { leadId: string | null; clientId: string | null; reviewId: string | null; snapshot: LeadAuditView },
  now: Date,
): Promise<AuditOutcome<{ audit: AuditRecord }>> {
  const { data, error } = await db
    .from("lead_audits")
    .insert({
      lead_id: input.leadId,
      user_id: input.clientId,
      review_id: input.reviewId,
      locale: input.snapshot.locale,
      snapshot: input.snapshot,
      created_by: member.userId,
      created_by_name: member.name.slice(0, 80) || member.handle,
      created_at: now.toISOString(),
    })
    .select("*")
    .single();
  if (error || !data) throw new Error(`lead_audits insert: ${error?.message ?? "no row"}`);
  const audit = auditFromRow(data as Row, true);
  await recordEvent(db, audit, "generated", firstNameOf(member), now);
  return { ok: true, audit };
}

// ── Reading for the console ─────────────────────────────────────────────

/** The audits and their timeline for one lead or one client, as this member may read them (no snapshot). */
export async function loadAudits(reader: SupabaseClient, filter: { leadId?: string; clientId?: string }): Promise<{ audits: AuditRecord[]; events: AuditEvent[] }> {
  const column = filter.leadId ? "lead_id" : "user_id";
  const value = filter.leadId ?? filter.clientId;
  if (!value) return { audits: [], events: [] };
  const [{ data: audits }, { data: events }] = await Promise.all([
    reader.from("lead_audits").select("id, lead_id, user_id, review_id, locale, created_at, created_by_name, sent_at, sent_via, opened_at, expires_at, deleted_at").eq(column, value).is("deleted_at", null).order("created_at", { ascending: false }).limit(20),
    reader.from("lead_audit_events").select("*").eq(column, value).order("at", { ascending: true }).limit(200),
  ]);
  return { audits: ((audits as Row[] | null) ?? []).map((r) => auditFromRow(r)), events: ((events as Row[] | null) ?? []).map(auditEventFromRow) };
}

/** One audit with its content, for the team's own view of it (/auditoria/<id>): the read policies decide. */
export async function loadAuditForTeam(reader: SupabaseClient, id: string): Promise<AuditRecord | null> {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await reader.from("lead_audits").select("*").eq("id", id).is("deleted_at", null).maybeSingle();
  if (data?.review_id && !(await reviewAvailable(reader, String(data.review_id)))) return null;
  return data ? auditFromRow(data as Row, true) : null;
}

// ── Sending ─────────────────────────────────────────────────────────────

interface SendContext {
  audit: AuditRecord;
  phone: string | null;
  email: string | null;
  firstName: string | null;
  options: AuditSendOptions;
}

export function emailConfigured(env: Record<string, string | undefined>): boolean {
  return Boolean(env.EMAIL_API_KEY && env.EMAIL_FROM && env.UNSUBSCRIBE_SECRET && env.NEXT_PUBLIC_APP_URL && (env.NEXT_PUBLIC_COMPANY_ADDRESS ?? "").trim());
}

/** Who the audit is for, how they may be reached, and what Send can do now. Null when the member may not see it. */
export async function loadSendContext(db: SupabaseClient, reader: SupabaseClient, auditId: string, env: Record<string, string | undefined> = process.env): Promise<SendContext | null> {
  const visible = await loadAuditForTeam(reader, auditId);
  if (!visible) return null;
  const audit = { ...visible, snapshot: null };
  if (audit.leadId) {
    const [{ data: lead }, { data: live }] = await Promise.all([
      db.from("leads").select("id, phone_e164, display_name").eq("id", audit.leadId).maybeSingle(),
      db.from("live_leads").select("first_name, email, consent_messages_at, consent_messages_text").eq("lead_id", audit.leadId).maybeSingle(),
    ]);
    const phone = str((lead as Row | null)?.phone_e164);
    const email = str((live as Row | null)?.email);
    const out = phone ? await optedOut(db, phone, "whatsapp") : true;
    const grant = live as Row | null;
    const emailGranted = emailConsentAt(grant?.consent_messages_text, grant?.consent_messages_at);
    const whatsappGranted = whatsappConsentAt(grant?.consent_messages_text, grant?.consent_messages_at);
    const options: AuditSendOptions = {
      email: !email ? "no_email" : !emailGranted ? "no_consent" : out ? "opted_out" : !emailConfigured(env) ? "not_configured" : "ready",
      whatsapp: out ? "opted_out" : !whatsappGranted ? "no_consent" : !phone ? "no_phone" : "ready",
      emailMasked: maskEmail(email),
      phone,
      locale: audit.locale,
    };
    return { audit, phone, email, firstName: str((live as Row | null)?.first_name) ?? str((lead as Row | null)?.display_name)?.split(" ")[0] ?? null, options };
  }
  const [client] = await loadStaffClients(reader, { clientId: audit.clientId! });
  if (!client) return null;
  const stop = await contactOptOut(db, { userId: client.id, phone: client.phone });
  const options = clientSendOptions(client, audit.locale, env);
  if (stop) {
    options.whatsapp = "opted_out";
    options.email = "opted_out";
  }
  return { audit, phone: client.phone, email: client.email ?? null, firstName: client.firstName, options };
}

/** A client: email when they have one, did not turn email off and did not opt out of messages. */
export function clientSendOptions(client: Pick<StaffClient, "email" | "optOut" | "notificationSettings" | "phone" | "signedUpAt">, locale: AuditLocale, env: Record<string, string | undefined>): AuditSendOptions {
  const out = Boolean(client.optOut);
  return {
    email: !client.email ? "no_email" : !client.signedUpAt || client.notificationSettings?.email === false ? "no_consent" : out ? "opted_out" : !emailConfigured(env) ? "not_configured" : "ready",
    whatsapp: out ? "opted_out" : !client.signedUpAt || client.notificationSettings?.whatsapp === false ? "no_consent" : !client.phone ? "no_phone" : "ready",
    emailMasked: maskEmail(client.email),
    phone: client.phone,
    locale,
  };
}

export interface AuditSendDeps {
  sendEmail: (message: EmailMessage, locale: "es" | "en", env?: Record<string, string | undefined>) => Promise<EmailResult>;
  env: Record<string, string | undefined>;
}

export const AUDIT_SEND_DEPS: AuditSendDeps = { sendEmail, env: process.env };

/**
 * Sends an audit's private link (a new link each time: the earlier one stops
 * working). Email: through the email integration, only with consent, with the
 * legal footer and an unsubscribe link. WhatsApp: the message and a wa.me
 * link the teammate opens and sends themselves; nothing is sent by the app.
 * Never SMS. Each one is recorded on the timeline.
 */
export async function sendAudit(
  db: SupabaseClient,
  reader: SupabaseClient,
  member: Pick<StaffMember, "userId" | "name" | "handle">,
  input: { auditId: string; channel: AuditSendChannel; appUrl: string; now: Date; kind?: "lead" | "client" },
  deps: AuditSendDeps = AUDIT_SEND_DEPS,
): Promise<AuditSendResult & { status?: number }> {
  const context = await loadSendContext(db, reader, input.auditId, deps.env);
  // The route checked the capability for one kind of audit: another kind is not this call's.
  if (!context || (input.kind && context.audit.kind !== input.kind)) return { ok: false, code: "not_found", status: 404 };
  const { audit, options } = context;
  if (input.channel === "email" && options.email !== "ready") return { ok: false, code: options.email, status: 409 };
  if (input.channel === "whatsapp" && options.whatsapp !== "ready") return { ok: false, code: options.whatsapp, status: 409 };

  const token = newToken();
  const link = `${input.appUrl.replace(/\/+$/, "") || "https://credalti.com"}/auditoria/${token}`;
  const teammate = firstNameOf(member);
  const words = { firstName: context.firstName, teammate, link };
  const subject = input.channel === "email" ? auditEmailSubject(audit.locale) : null;
  const body = input.channel === "email" ? auditEmailBody(audit.locale, words) : auditWhatsAppMessage(audit.locale, words);
  if (funnelWordsProblem(body)) return { ok: false, code: "words", status: 422 };

  const expires = new Date(input.now.getTime() + AUDIT_LINK_DAYS * DAY).toISOString();
  let sent = false;
  if (input.channel === "email") {
    const unsubscribe = audit.leadId ? leadUnsubscribeUrl(audit.leadId, deps.env, audit.locale) : unsubscribeUrl(audit.clientId!, deps.env, audit.locale);
    const address = (deps.env.NEXT_PUBLIC_COMPANY_ADDRESS ?? "").trim();
    if (!unsubscribe || !address || !context.email) return { ok: false, code: "not_configured", status: 409 };
    // The link must work when the email lands: set it first.
    await rotate(db, audit.id, token, expires);
    const result = await deps.sendEmail({ to: context.email, subject: subject!, text: body, unsubscribeUrl: unsubscribe, postalAddress: address, idempotencyKey: `audit:${audit.id}:${input.now.getTime()}` }, audit.locale, deps.env);
    sent = result.sent;
    if (!sent) return { ok: false, code: "not_configured", status: 409 };
  } else {
    await rotate(db, audit.id, token, expires);
  }

  // A WhatsApp link is prepared for a teammate, never confirmed as delivered.
  if (sent) {
    const { error } = await db.from("lead_audits").update({ sent_at: input.now.toISOString(), sent_via: ["email"] }).eq("id", audit.id);
    if (error) throw new Error(`lead_audits delivery: ${error.message}`);
  }
  await recordEvent(db, audit, input.channel === "email" ? "sent_email" : "whatsapp_copied", teammate, input.now);
  return {
    ok: true,
    channel: input.channel,
    link,
    subject,
    body,
    waHref: input.channel === "whatsapp" ? whatsappShareHref(context.phone, body) : null,
    sent,
    demo: false,
  };
}

async function rotate(db: SupabaseClient, auditId: string, token: string, expiresAt: string): Promise<void> {
  const { error } = await db.from("lead_audits").update({ token_hash: hashToken(token), expires_at: expiresAt }).eq("id", auditId);
  if (error) throw new Error(`lead_audits link: ${error.message}`);
}

// ── The private page (/auditoria/[token]) ───────────────────────────────

export type AuditPage =
  | { state: "ok"; view: LeadAuditView; startHref: string | null; locale: AuditLocale }
  | { state: "expired" | "gone"; locale: AuditLocale };

export async function auditForToken(db: SupabaseClient, token: string, now: Date): Promise<AuditPage> {
  if (!TOKEN_PATTERN.test(token)) return { state: "gone", locale: "en" };
  const { data } = await db.from("lead_audits").select("*").eq("token_hash", hashToken(token)).maybeSingle();
  const row = data as Row | null;
  if (!row) return { state: "gone", locale: "en" };
  const locale: AuditLocale = row.locale === "es" ? "es" : "en";
  if (row.deleted_at || !row.snapshot || (row.review_id && !(await reviewAvailable(db, String(row.review_id))))) return { state: "gone", locale };
  if (!row.expires_at || Date.parse(String(row.expires_at)) < now.getTime()) return { state: "expired", locale };
  let href: string | null = null;
  if (row.lead_id) {
    const [{ data: live }, { data: lead }] = await Promise.all([
      db.from("live_leads").select("first_name, goal, state").eq("lead_id", row.lead_id).maybeSingle(),
      db.from("leads").select("salesperson, client_user_id").eq("id", row.lead_id).maybeSingle(),
    ]);
    // A lead who already signed up has nothing to start.
    if (!str((lead as Row | null)?.client_user_id)) {
      href = startHref({ firstName: str((live as Row | null)?.first_name), goal: str((live as Row | null)?.goal), state: str((live as Row | null)?.state), locale, salesperson: str((lead as Row | null)?.salesperson) }, "complete");
    }
  }
  return { state: "ok", view: row.snapshot as LeadAuditView, startHref: href, locale };
}

/** The person opened their audit (the page's own call, not a link preview). Once, recorded on the timeline. */
export async function trackAuditOpened(db: SupabaseClient, token: string, now: Date): Promise<boolean> {
  if (!TOKEN_PATTERN.test(token)) return false;
  const { data } = await db.from("lead_audits").select("id, lead_id, user_id, locale, opened_at, expires_at, deleted_at").eq("token_hash", hashToken(token)).maybeSingle();
  const row = data as Row | null;
  if (!row || row.deleted_at || !row.expires_at || Date.parse(String(row.expires_at)) < now.getTime()) return false;
  if (row.opened_at) return true;
  await db.from("lead_audits").update({ opened_at: now.toISOString() }).eq("id", row.id);
  await recordEvent(db, auditFromRow(row), "opened", null, now);
  return true;
}

/** The lead's unsubscribe link (/auditoria/baja): an opt-out of their number, like BAJA. */
export async function unsubscribeLead(db: SupabaseClient, leadId: string, token: string, env: Record<string, string | undefined> = process.env): Promise<boolean> {
  if (!verifyLeadUnsubscribe(leadId, token, env.UNSUBSCRIBE_SECRET)) return false;
  const { data: lead } = await db.from("leads").select("phone_e164").eq("id", leadId).maybeSingle();
  const phone = str((lead as Row | null)?.phone_e164);
  if (!phone) return false;
  const { error } = await db.from("message_opt_outs").insert({ phone_e164: phone, kind: "opt_out", channel: "email", keyword: "UNSUBSCRIBE" });
  if (error) throw new Error(`message_opt_outs: ${error.message}`);
  return true;
}
