import type { ImportRun } from "../reports/importRuns";
import type { StaffClient } from "../staff/types";
import type { AuditKind, AuditLocale, LeadAuditView } from "./leadAudit";
import type { AuditEvent, AuditEventKind, AuditRecord } from "./types";

// DEMO: the Lead Audits and the «Import Credit Report» runs a teammate makes
// in the demo, kept in this browser only (nothing is uploaded or sent). The
// demo's ids carry what the audit is about, so its page can still be drawn
// in another browser from the same invented data:
//
//   demo-lead-<x>-<en|es>-<n>     a lead's audit (the review demo-review-<x>)
//   demo-client-<id>-<en|es>-<n>  a client's audit (the demo client <id>)

const KEY = "credalti.demo.audits.v1";
export const AUDITS_CHANGED_EVENT = "credalti-audits-changed";

interface DemoAuditState {
  audits: AuditRecord[];
  events: AuditEvent[];
  runs: Record<string, ImportRun[]>;
}

const EMPTY: DemoAuditState = { audits: [], events: [], runs: {} };

function read(): DemoAuditState {
  if (typeof window === "undefined") return structuredClone(EMPTY);
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<DemoAuditState> | null;
    return { audits: raw?.audits ?? [], events: raw?.events ?? [], runs: raw?.runs ?? {} };
  } catch {
    return structuredClone(EMPTY);
  }
}

function write(state: DemoAuditState): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage blocked or full: lasts for this visit only.
  }
  try {
    window.dispatchEvent(new Event(AUDITS_CHANGED_EVENT));
  } catch {
    // No window events: the next refresh shows it.
  }
}

export function resetDemoAudits(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}

/** demo-lead-rosa-es-1733900000000 → { kind: "lead", subject: "rosa", locale: "es" } */
export function parseDemoAuditId(id: string): { kind: AuditKind; subject: string; locale: AuditLocale } | null {
  const m = /^demo-(lead|client)-([a-z0-9]+)-(en|es)-\d+$/.exec(id);
  return m ? { kind: m[1] as AuditKind, subject: m[2]!, locale: m[3] as AuditLocale } : null;
}

export function demoAuditId(kind: AuditKind, subject: string, locale: AuditLocale, now: Date): string {
  return `demo-${kind}-${subject.toLowerCase().replace(/[^a-z0-9]/g, "")}-${locale}-${now.getTime()}`;
}

export function demoAudit(id: string): AuditRecord | null {
  return read().audits.find((a) => a.id === id) ?? null;
}

export function demoAudits(filter: { leadId?: string | null; clientId?: string | null }): AuditRecord[] {
  return read()
    .audits.filter((a) => (filter.leadId ? a.leadId === filter.leadId : true) && (filter.clientId ? a.clientId === filter.clientId : true))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function demoAuditEvents(filter: { leadId?: string | null; clientId?: string | null }): AuditEvent[] {
  return read()
    .events.filter((e) => (filter.leadId ? e.leadId === filter.leadId : true) && (filter.clientId ? e.clientId === filter.clientId : true))
    .sort((a, b) => a.at.localeCompare(b.at));
}

export function saveDemoAudit(input: { id: string; kind: AuditKind; leadId: string | null; clientId: string | null; reviewId: string | null; snapshot: LeadAuditView; by: string; now: Date }): AuditRecord {
  const state = read();
  const at = input.now.toISOString();
  const record: AuditRecord = {
    id: input.id,
    kind: input.kind,
    leadId: input.leadId,
    clientId: input.clientId,
    reviewId: input.reviewId,
    locale: input.snapshot.locale,
    createdAt: at,
    createdBy: input.by,
    sentAt: null,
    sentVia: [],
    openedAt: null,
    expiresAt: null,
    snapshot: input.snapshot,
  };
  state.audits = [record, ...state.audits.filter((a) => a.id !== record.id)];
  state.events.push(eventOf(record, "generated", input.by, at));
  write(state);
  return record;
}

export function recordDemoAuditEvent(auditId: string, kind: Exclude<AuditEventKind, "generated">, by: string | null, now: Date): void {
  const state = read();
  const audit = state.audits.find((a) => a.id === auditId);
  if (!audit) return;
  const at = now.toISOString();
  if (kind === "opened") {
    if (audit.openedAt) return;
    audit.openedAt = at;
  } else {
    audit.sentAt ??= at;
    audit.expiresAt = new Date(now.getTime() + 14 * 86_400_000).toISOString();
    const via = kind === "sent_email" ? "email" : "whatsapp";
    if (!audit.sentVia.includes(via)) audit.sentVia.push(via);
  }
  state.events.push(eventOf(audit, kind, by, at));
  write(state);
}

function eventOf(audit: AuditRecord, kind: AuditEventKind, by: string | null, at: string): AuditEvent {
  return { id: `${audit.id}-${kind}-${at}`, auditId: audit.id, leadId: audit.leadId, clientId: audit.clientId, kind, locale: audit.locale, by, at };
}

// ── Import runs ─────────────────────────────────────────────────────────

export function demoImportRuns(clientId: string): ImportRun[] {
  return [...(read().runs[clientId] ?? [])].sort((a, b) => b.at.localeCompare(a.at));
}

export function saveDemoImportRun(clientId: string, run: ImportRun): void {
  const state = read();
  state.runs[clientId] = [run, ...(state.runs[clientId] ?? []).filter((r) => r.id !== run.id)];
  write(state);
}

export function attachDemoRunAudit(clientId: string, runId: string, auditId: string): void {
  const state = read();
  state.runs[clientId] = (state.runs[clientId] ?? []).map((r) => (r.id === runId ? { ...r, auditId } : r));
  write(state);
}

/** The demo clients with the audit timeline a teammate made in this browser (the activity feed reads it). */
export function applyAuditDemo(clients: StaffClient[]): StaffClient[] {
  const events = read().events.filter((e) => e.clientId);
  if (events.length === 0) return clients;
  return clients.map((c) => {
    const mine = events.filter((e) => e.clientId === c.id);
    return mine.length > 0 ? { ...c, auditEvents: [...(c.auditEvents ?? []), ...mine] } : c;
  });
}
