import { offersSelfService } from "../service/clientAvailability";
import { checkStaffReply, type ReplyProblem } from "../staff/conversation";
import { effectiveStage, isClosed, waitingSince, whatsappWindow } from "./inbox";
import type { Lead } from "./types";

type Language = "en" | "es";

export const FOLLOW_UP_LABELS = {
  en: {
    handoff: "Review the request for a person",
    closing: "Reply before the WhatsApp window closes",
    reply: "Answer the latest question",
    consent: "Check permission before any follow-up",
    template: "Check the approved follow-up template",
    review: "Check the report review queue",
    owner: "Assign an owner",
    returned: "Review the returning lead and confirm permission",
    new: "Review the new lead",
  },
  es: {
    handoff: "Revisar la solicitud de atención personal",
    closing: "Responder antes de que cierre la ventana de WhatsApp",
    reply: "Responder la última pregunta",
    consent: "Verificar autorización antes de contactar",
    template: "Revisar la plantilla aprobada de seguimiento",
    review: "Revisar la cola de reportes",
    owner: "Asignar un responsable",
    returned: "Revisar el regreso y verificar autorización",
    new: "Revisar el nuevo prospecto",
  },
} as const;

type FollowUp = { action: keyof typeof FOLLOW_UP_LABELS.en; rank: number; since: string };

/** A priority view of open work. Never changes a stage, schedules outreach or infers consent. */
export function followUp(lead: Lead, now: Date): FollowUp | null {
  const stage = effectiveStage(lead);
  if (lead.optedOutAt || isClosed(stage)) return null;
  const inbound = waitingSince(lead);
  const window = whatsappWindow(lead.lastInboundAt, now);
  if (lead.handoff || (lead.signup?.wantsPerson && !lead.lastHumanAt)) {
    return { action: "handoff", since: lead.handoff?.at ?? inbound ?? lead.createdAt, rank: 0 };
  }
  if (stage === "new" && lead.reenteredAt && lead.reenteredAt > (lead.lastHumanAt ?? "") && lead.reenteredAt > (lead.stageAt ?? "") && lead.reenteredAt > (inbound ?? "")) {
    return { action: "returned", since: lead.reenteredAt, rank: 2 };
  }
  if (inbound) {
    if (window.state === "closed") return { action: lead.whatsappConsentAt ? "template" : "consent", since: inbound, rank: 2 };
    return { action: window.closing ? "closing" : "reply", since: inbound, rank: window.closing ? 1 : 2 };
  }
  if (lead.funnel?.stage === "reviewing") return { action: "review", since: lead.funnel.stageAt ?? lead.createdAt, rank: 3 };
  if (!lead.salesperson) return { action: "owner", since: lead.createdAt, rank: 4 };
  if (stage === "new" && !lead.lastHumanAt) {
    return { action: window.state === "closed" && !lead.whatsappConsentAt ? "consent" : "new", since: lead.createdAt, rank: 5 };
  }
  return null;
}

export function priorityLeads(leads: readonly Lead[], now: Date): Lead[] {
  return leads.flatMap((lead) => {
    const next = followUp(lead, now);
    return next ? [{ lead, next }] : [];
  }).sort((a, b) => a.next.rank - b.next.rank || a.next.since.localeCompare(b.next.since)).map(({ lead }) => lead);
}

// No requesting sensitive attachments over WhatsApp, even when the reply is handwritten.
// A private portal upload instruction or a warning against sending the file is fine.
const DIRECT_REQUEST = /\b(?:send (?:me|us)|text (?:me|us)|message (?:me|us)|m[aá]nd(?:ame|eme|anos|enos)|env[ií](?:ame|eme|anos|enos)|p[aá]s(?:ame|eme))\b[^.?!\n]{0,38}\b(?:reports?|reportes?|documents?|documentos?|id|identificaci[oó]n|fotos?|photos?|pdf|password|contrase[ñn]a|ssn|seguro social|social security)\b/i;
const CHAT_REQUEST = /\b(?:send|share|upload|manda|env[ií]a|comparte|sube)\b[^.?!\n]{0,35}\b(?:report(?:e)?|documents?|documentos?|id|pdf|password|contrase[ñn]a|ssn)\b[^.?!\n]{0,25}\b(?:whatsapp|chat|here|aqu[ií])\b/i;

export function checkLeadReply(text: string, locale: Language, diy = false): ReplyProblem[] {
  const problems = checkStaffReply(text, locale);
  if (!diy && offersSelfService(text)) problems.push({
    phrase: "Credalti Complete",
    why: locale === "es" ? "Ofrece solo Credalti Complete. El equipo prepara y envía las cartas." : "Offer only Credalti Complete. Our team prepares and mails the letters.",
  });
  for (const sentence of text.split(/[.?!\n]/)) {
    const match = sentence.match(DIRECT_REQUEST) ?? sentence.match(CHAT_REQUEST);
    if (!match || /\b(?:do not|don['’]t|never|no|nunca)\s*$/i.test(sentence.slice(0, match.index))) continue;
    problems.push({
      phrase: match[0],
      why: locale === "es" ? "Usa el portal privado para documentos. Nunca pidas contraseñas por chat." : "Use the private portal for documents. Never request passwords in chat.",
    });
    break;
  }
  return problems;
}
