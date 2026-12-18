import { isDemoMode } from "../supabase/config";
import type { StaffClient } from "../staff/types";
import { auditEmailBody, auditEmailSubject, auditWhatsAppMessage, buildLeadAudit, whatsappShareHref, type AuditLocale, type LeadAuditView } from "./leadAudit";
import { demoAuditEvents, demoAuditId, demoAudits, recordDemoAuditEvent, saveDemoAudit } from "./demoStore";
import { maskEmail, type AuditEvent, type AuditRecord, type AuditSendChannel, type AuditSendOptions, type AuditSendResult } from "./types";

// Where the console's Lead Audit controls get and record their audits
// (docs/LIVE-FUNNEL.md "The Lead Audit"). With a database: /api/staff/audits,
// which checks everything again. In the demo: a lead's sample audit is built
// by the same route from the invented report, a client's in this browser from
// the report on screen, and everything is kept in this browser
// (audits/demoStore.ts). In the demo nothing is ever sent.

export type AuditTarget =
  | { kind: "lead"; reviewId: string; leadId: string; firstName: string | null }
  | { kind: "client"; client: Pick<StaffClient, "id" | "firstName" | "report" | "email" | "phone" | "optOut" | "notificationSettings" | "signedUpAt"> };

export type GenerateResult = { ok: true; audit: AuditRecord } | { ok: false; code: string };

const subjectOf = (target: AuditTarget) => (target.kind === "lead" ? { leadId: target.leadId } : { clientId: target.client.id });

async function call(path: string, body?: unknown): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  try {
    const res = await fetch(path, body === undefined ? { cache: "no-store" } : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    return { ok: res.ok, status: res.status, data: (await res.json().catch(() => ({}))) as Record<string, unknown> };
  } catch {
    return { ok: false, status: 0, data: { code: "offline" } };
  }
}

export async function generateAudit(target: AuditTarget, locale: AuditLocale, teammate: string): Promise<GenerateResult> {
  const now = new Date();
  if (isDemoMode()) {
    let snapshot: LeadAuditView;
    if (target.kind === "lead") {
      const answer = await call("/api/staff/audits", { action: "generate", kind: "lead", reviewId: target.reviewId, locale, teammate });
      if (!answer.ok || !answer.data.snapshot) return { ok: false, code: String(answer.data.code ?? "error") };
      snapshot = answer.data.snapshot as LeadAuditView;
    } else {
      if (!target.client.report) return { ok: false, code: "no_report" };
      snapshot = buildLeadAudit({ report: target.client.report, kind: "client", locale, firstName: target.client.firstName, preparedBy: teammate, sample: true, now });
    }
    const subject = target.kind === "lead" ? target.reviewId.replace(/^demo-review-/, "") : target.client.id;
    const audit = saveDemoAudit({
      id: demoAuditId(target.kind, subject, locale, now),
      kind: target.kind,
      leadId: target.kind === "lead" ? target.leadId : null,
      clientId: target.kind === "client" ? target.client.id : null,
      reviewId: target.kind === "lead" ? target.reviewId : null,
      snapshot,
      by: teammate,
      now,
    });
    return { ok: true, audit };
  }
  const answer = await call(
    "/api/staff/audits",
    target.kind === "lead" ? { action: "generate", kind: "lead", reviewId: target.reviewId, locale } : { action: "generate", kind: "client", clientId: target.client.id, locale },
  );
  return answer.ok && answer.data.audit ? { ok: true, audit: answer.data.audit as AuditRecord } : { ok: false, code: String(answer.data.code ?? (answer.status === 0 ? "offline" : "error")) };
}

export async function listAudits(target: AuditTarget): Promise<{ audits: AuditRecord[]; events: AuditEvent[] }> {
  if (isDemoMode()) return { audits: demoAudits(subjectOf(target)), events: demoAuditEvents(subjectOf(target)) };
  const query = target.kind === "lead" ? `leadId=${encodeURIComponent(target.leadId)}` : `clientId=${encodeURIComponent(target.client.id)}`;
  const answer = await call(`/api/staff/audits?${query}`);
  return answer.ok ? { audits: (answer.data.audits as AuditRecord[]) ?? [], events: (answer.data.events as AuditEvent[]) ?? [] } : { audits: [], events: [] };
}

export async function auditSendOptions(target: AuditTarget, audit: AuditRecord): Promise<AuditSendOptions | null> {
  if (isDemoMode()) {
    if (target.kind === "lead") {
      const answer = await call(`/api/staff/audits?leadId=${encodeURIComponent(target.leadId)}&locale=${audit.locale}`);
      return (answer.data.options as AuditSendOptions | undefined) ?? null;
    }
    const c = target.client;
    return {
      email: !c.email ? "no_email" : c.notificationSettings?.email === false ? "no_consent" : c.optOut ? "opted_out" : "ready",
      whatsapp: c.optOut ? "opted_out" : !c.signedUpAt || c.notificationSettings?.whatsapp === false ? "no_consent" : !c.phone ? "no_phone" : "ready",
      emailMasked: maskEmail(c.email),
      phone: c.phone,
      locale: audit.locale,
    };
  }
  const answer = await call(`/api/staff/audits?options=${encodeURIComponent(audit.id)}&kind=${target.kind}`);
  return answer.ok ? ((answer.data.options as AuditSendOptions) ?? null) : null;
}

export async function sendAuditTo(target: AuditTarget, audit: AuditRecord, channel: AuditSendChannel, teammate: string, options: AuditSendOptions | null): Promise<AuditSendResult> {
  if (isDemoMode()) {
    if (!options || options[channel] !== "ready") return { ok: false, code: options?.[channel] ?? "offline" };
    const link = `${window.location.origin}/auditoria/${audit.id}`;
    const firstName = target.kind === "lead" ? target.firstName?.split(" ")[0] ?? null : target.client.firstName;
    const words = { firstName, teammate, link };
    const body = channel === "email" ? auditEmailBody(audit.locale, words) : auditWhatsAppMessage(audit.locale, words);
    recordDemoAuditEvent(audit.id, channel === "email" ? "sent_email" : "whatsapp_copied", teammate, new Date());
    return {
      ok: true,
      channel,
      link,
      subject: channel === "email" ? auditEmailSubject(audit.locale) : null,
      body,
      waHref: channel === "whatsapp" ? whatsappShareHref(options?.phone ?? null, body) : null,
      sent: false,
      demo: true,
    };
  }
  const answer = await call("/api/staff/audits", { action: "send", kind: target.kind, auditId: audit.id, channel });
  if (!answer.ok) return { ok: false, code: String(answer.data.code ?? (answer.status === 0 ? "offline" : "error")) };
  return answer.data as unknown as AuditSendResult;
}

/** The team's own view of an audit (print / save as PDF). */
export function auditTeamHref(audit: Pick<AuditRecord, "id">): string {
  return `/auditoria/${encodeURIComponent(audit.id)}${isDemoMode() ? "?equipo=1" : ""}`;
}
