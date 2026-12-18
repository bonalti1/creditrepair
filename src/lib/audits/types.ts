import type { AuditKind, AuditLocale, LeadAuditView } from "./leadAudit";

// The Lead Audit's records as the console reads them (migration 0051:
// lead_audits, lead_audit_events). Pure types, shared by the server, the demo
// and the screens.

export type AuditEventKind = "generated" | "sent_email" | "whatsapp_copied" | "opened";

/** One line of the timeline. No credit data: whoever sees the lead or the client sees it. */
export interface AuditEvent {
  id: string;
  auditId: string;
  leadId: string | null;
  clientId: string | null;
  kind: AuditEventKind;
  locale: AuditLocale;
  by: string | null;
  at: string;
}

export interface AuditRecord {
  id: string;
  kind: AuditKind;
  leadId: string | null;
  clientId: string | null;
  reviewId: string | null;
  locale: AuditLocale;
  createdAt: string;
  createdBy: string;
  sentAt: string | null;
  sentVia: Array<"email" | "whatsapp">;
  openedAt: string | null;
  expiresAt: string | null;
  /** The audit as generated. Present for the team (the console's own read); never sent anywhere else. */
  snapshot: LeadAuditView | null;
}

/** What "Send" can do for this person now (the screen shows it; the server decides again). */
export interface AuditSendOptions {
  /** ready, or why not: no email on file, no consent to email, they opted out, or email isn't set up on the server. */
  email: "ready" | "no_email" | "no_consent" | "opted_out" | "not_configured";
  /** WhatsApp is a message the teammate copies and sends themselves; permission and a destination are required. */
  whatsapp: "ready" | "opted_out" | "no_consent" | "no_phone";
  /** The email address it would go to, masked for the screen ("r•••@gmail.com"). */
  emailMasked: string | null;
  phone: string | null;
  locale: AuditLocale;
}

export type AuditSendChannel = "email" | "whatsapp";

export type AuditSendResult =
  | {
      ok: true;
      channel: AuditSendChannel;
      link: string;
      /** Email: the subject; WhatsApp: null. */
      subject: string | null;
      /** The exact words. */
      body: string;
      /** WhatsApp: the wa.me link the teammate opens themselves. */
      waHref: string | null;
      /** True when an email went out. Always false in the demo and for WhatsApp (a person sends it). */
      sent: boolean;
      demo: boolean;
    }
  | { ok: false; code: string; message?: string };

export function maskEmail(email: string | null | undefined): string | null {
  const value = (email ?? "").trim();
  const at = value.indexOf("@");
  if (at < 1) return null;
  return `${value[0]}•••${value.slice(at)}`;
}

export const AUDIT_EVENT_LABEL: Record<AuditLocale, Record<AuditEventKind, string>> = {
  en: { generated: "Audit generated", sent_email: "Audit sent (email)", whatsapp_copied: "WhatsApp link prepared", opened: "Audit opened" },
  es: { generated: "Auditoría generada", sent_email: "Auditoría enviada (correo)", whatsapp_copied: "Enlace de WhatsApp preparado", opened: "Auditoría abierta" },
};

const LANGUAGE: Record<AuditLocale, Record<AuditLocale, string>> = { en: { en: "English", es: "Spanish" }, es: { en: "inglés", es: "español" } };

/** "Audit generated · Spanish · Carmen" */
export function auditEventLine(event: Pick<AuditEvent, "kind" | "locale" | "by">, locale: AuditLocale): string {
  return `${AUDIT_EVENT_LABEL[locale][event.kind]} · ${LANGUAGE[locale][event.locale]}${event.by ? ` · ${event.by}` : ""}`;
}
