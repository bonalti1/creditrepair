import { createHmac } from "crypto";
import { safeEqual } from "../security/signatures";

// The unsubscribe link in a Lead Audit email (CAN-SPAM). A lead has no
// account, so the link carries the LEAD's id, signed with UNSUBSCRIBE_SECRET
// (the same secret as the clients' link, autopilot/unsubscribe.ts). One tap
// on /auditoria/baja records an opt-out of the number (message_opt_outs),
// like a WhatsApp "BAJA": nothing else is sent to that number after. A
// client's audit email uses the clients' own link (/baja).

const PREFIX = "credalti-lead-unsubscribe:v1:";

export function leadUnsubscribeToken(leadId: string, secret: string): string {
  return createHmac("sha256", secret).update(PREFIX + leadId, "utf8").digest("base64url").slice(0, 32);
}

export function verifyLeadUnsubscribe(leadId: string, token: string, secret: string | undefined): boolean {
  if (!secret || !/^[0-9a-f-]{36}$/i.test(leadId) || typeof token !== "string") return false;
  return safeEqual(token, leadUnsubscribeToken(leadId, secret));
}

export function leadUnsubscribeUrl(leadId: string, env: Record<string, string | undefined> = process.env, locale?: "es" | "en"): string | null {
  const base = env.NEXT_PUBLIC_APP_URL?.replace(/\/+$/, "");
  const secret = env.UNSUBSCRIBE_SECRET;
  if (!base || !secret) return null;
  return `${base}/auditoria/baja?l=${encodeURIComponent(leadId)}&t=${leadUnsubscribeToken(leadId, secret)}${locale ? `&lang=${locale}` : ""}`;
}
