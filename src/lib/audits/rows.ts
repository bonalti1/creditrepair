import type { LeadAuditView } from "./leadAudit";
import type { AuditEvent, AuditRecord } from "./types";

// lead_audits and lead_audit_events rows (migration 0048) as the console
// reads them. Pure: the lead inbox, the staff rows and the server share it.

type Row = Record<string, unknown>;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v : null);
const iso = (v: unknown): string | null => {
  const s = typeof v === "string" ? v : v instanceof Date ? v.toISOString() : null;
  if (!s) return null;
  const t = Date.parse(s);
  return Number.isNaN(t) ? null : new Date(t).toISOString();
};

export function auditFromRow(r: Row, withSnapshot = false): AuditRecord {
  return {
    id: String(r.id),
    kind: r.user_id ? "client" : "lead",
    leadId: str(r.lead_id),
    clientId: str(r.user_id),
    reviewId: str(r.review_id),
    locale: r.locale === "es" ? "es" : "en",
    createdAt: iso(r.created_at) ?? new Date(0).toISOString(),
    createdBy: str(r.created_by_name) ?? "",
    sentAt: iso(r.sent_at),
    sentVia: (Array.isArray(r.sent_via) ? (r.sent_via as string[]) : []).filter((v): v is "email" | "whatsapp" => v === "email" || v === "whatsapp"),
    openedAt: iso(r.opened_at),
    expiresAt: iso(r.expires_at),
    snapshot: withSnapshot ? ((r.snapshot as LeadAuditView | null) ?? null) : null,
  };
}

export function auditEventFromRow(r: Row): AuditEvent {
  const kinds = ["generated", "sent_email", "whatsapp_copied", "opened"] as const;
  return {
    id: String(r.id),
    auditId: String(r.audit_id),
    leadId: str(r.lead_id),
    clientId: str(r.user_id),
    kind: kinds.find((k) => k === r.kind) ?? "generated",
    locale: r.locale === "es" ? "es" : "en",
    by: str(r.by_name),
    at: iso(r.at) ?? new Date(0).toISOString(),
  };
}

