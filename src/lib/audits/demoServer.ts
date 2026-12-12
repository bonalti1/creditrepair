import { demoClientRawReport, DEMO_RAW_REPORT } from "../demo";
import { parseReport } from "../domain/parser";
import { demoReviews } from "../live/demo";
import { startHref } from "../live/server";
import { buildDemoClients } from "../staff/demoClients";
import { buildLeadAudit, type AuditLocale, type LeadAuditView } from "./leadAudit";
import { parseDemoAuditId } from "./demoStore";
import type { AuditSendOptions } from "./types";

// DEMO DATA for the Lead Audit, built on the server from the same invented
// reports the review queue and the client list use (nobody's real report).
// The demo's reviews keep no reading in the browser, so a lead's audit is
// built here; a client's is built in the browser from the report on screen.

/** The invented phone and email of the demo's live-funnel leads (leads/demo.ts). */
const DEMO_LEAD_CONTACT: Record<string, { phone: string; email: string | null }> = {
  "lead-rosa": { phone: "+17135550141", email: "rosa.sample@example.com" },
  "lead-angela": { phone: "+13465550149", email: "angela.sample@example.com" },
  "lead-210": { phone: "+12105550178", email: null },
};

function demoRawFor(reviewId: string, now: Date) {
  const raw = reviewId === "demo-review-rosa" ? demoClientRawReport() : structuredClone(DEMO_RAW_REPORT);
  raw.pulledAt = new Date(now.getTime() - (reviewId === "demo-review-rosa" ? 2 : 3) * 86_400_000).toISOString();
  return raw;
}

/** A demo lead's audit from their sample review. Null when there is no such review or it is not read yet. */
export function demoLeadAudit(reviewId: string, locale: AuditLocale, teammate: string | null, now: Date): LeadAuditView | null {
  const review = demoReviews(now).find((r) => r.id === reviewId);
  if (!review || review.status !== "ready") return null;
  return buildLeadAudit({ report: parseReport(demoRawFor(reviewId, now)), kind: "lead", locale, firstName: review.firstName, preparedBy: teammate, sample: true, now });
}

/** A demo client's audit from their invented report on file (another browser has no imports of this one). */
export function demoClientAudit(clientId: string, locale: AuditLocale, teammate: string | null, now: Date): LeadAuditView | null {
  const client = buildDemoClients(now).find((c) => c.id.toLowerCase() === clientId.toLowerCase());
  if (!client?.report) return null;
  return buildLeadAudit({ report: client.report, kind: "client", locale, firstName: client.firstName, preparedBy: teammate, sample: true, now });
}

/** The page of a demo audit link, drawn from the id alone (another browser, a reload). */
export function demoAuditFallback(id: string, now: Date): { view: LeadAuditView; startHref: string | null } | null {
  const parsed = parseDemoAuditId(id);
  if (!parsed) return null;
  if (parsed.kind === "client") {
    const view = demoClientAudit(parsed.subject, parsed.locale, null, now);
    return view ? { view, startHref: null } : null;
  }
  const reviewId = `demo-review-${parsed.subject}`;
  const view = demoLeadAudit(reviewId, parsed.locale, null, now);
  return view ? { view, startHref: demoStartHref(reviewId, parsed.locale, now) } : null;
}

/** «Get started» on a demo lead's audit: their invitation, Credalti Complete preselected. */
export function demoStartHref(reviewId: string, locale: AuditLocale, now: Date): string | null {
  const review = demoReviews(now).find((r) => r.id === reviewId);
  if (!review) return null;
  return startHref({ firstName: review.firstName?.split(" ")[0] ?? null, goal: review.goal, state: review.state, locale, salesperson: null }, "complete");
}

/** What Send can do for a demo lead: email when they left one (they consented on /live), WhatsApp always. */
export function demoLeadSendOptions(leadId: string, locale: AuditLocale): AuditSendOptions & { email_address: string | null } {
  const contact = DEMO_LEAD_CONTACT[leadId] ?? { phone: null, email: null };
  return {
    email: contact.email ? "ready" : "no_email",
    whatsapp: "ready",
    emailMasked: contact.email ? `${contact.email[0]}•••${contact.email.slice(contact.email.indexOf("@"))}` : null,
    phone: contact.phone,
    locale,
    email_address: contact.email,
  };
}
