import { containsTaxpayerNumber } from "../aftercare/itin";

export const CHAT_PRIVACY = {
  en: "Keep ID numbers, account numbers and documents out of chat.",
  es: "No compartas números de identificación, cuentas ni documentos en el chat.",
};

export const CHAT_BLOCKED = {
  en: "Message not sent. Remove ID or account numbers and try again.",
  es: "No se envió el mensaje. Quita los números de identificación o de cuenta y vuelve a intentarlo.",
};

/** A conservative check for common SSN, ITIN and full card formats. */
export function hasPrivateNumber(text: string): boolean {
  const normalized = text.normalize("NFKC").replace(/[.‐‑–—]/g, "-");
  return containsTaxpayerNumber(normalized) || /(?<!\d)(?:\d[\s-]?){12,18}\d(?!\d)/.test(normalized);
}

/** Handle explicit requests locally. "Personal information" and "are you human?" are questions for Alti. */
export function requestsTeammate(text: string): boolean {
  const question = text.trim().toLowerCase().replace(/[.!?¡¿]+/g, "");
  return /^(?:(?:a|an|una?|real|live) )*(?:person|human|agent|representative|persona|humano|humana|agente|representante)(?: please| por favor)?$/.test(question)
    || /\b(?:talk|speak|connect|contact|chat|transfer|reach|want|need|request|hablar|hablo|contactar|comunicarme|pasar|pásame|quiero|necesito)\b.{0,55}\b(?:person|human|someone|agent|representative|team|persona|human[oa]|alguien|agente|representante|equipo)\b/.test(question);
}
