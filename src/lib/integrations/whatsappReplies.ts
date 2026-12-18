import { BRAND } from "../brand";

// What the assistant says on WhatsApp without the model. Every automated message is
// sent with the AI mark in front (see the webhook), and says it is AI itself.

/** To a client, when the coach is not available or its reply was held back (Spanish). */
export const CLIENT_FALLBACK_REPLY = `¡Gracias por tu mensaje! Soy ${BRAND.assistant}, el asistente de IA de ${BRAND.name}. En la app puedes revisar tu reporte y ver cómo van tus cartas. Para solicitar ayuda, escribe aquí. Nunca envíes documentos ni contraseñas por WhatsApp.`;

/**
 * To someone who is not a client yet. Sales comes first: the assistant introduces
 * itself once and explains how to request a person.
 */
export const LEAD_GREETING = `¡Hola! Soy ${BRAND.assistant}, el asistente de IA de ${BRAND.name}. Gracias por escribir. Puedes pedir hablar con una persona del equipo aquí. Nunca envíes documentos ni contraseñas por WhatsApp.`;

/** Both, in each language: the client's (profiles.locale), or the language a lead wrote in; English otherwise. */
export const CLIENT_FALLBACK_REPLIES: Record<"es" | "en", string> = {
  en: `Thanks for your message! I'm ${BRAND.assistant}, ${BRAND.name}'s AI assistant. In the app you can review your report and see how your letters are doing. You can request help here. Never send documents or passwords over WhatsApp.`,
  es: CLIENT_FALLBACK_REPLY,
};

export const LEAD_GREETINGS: Record<"es" | "en", string> = {
  en: `Hi! I'm ${BRAND.assistant}, ${BRAND.name}'s AI assistant. Thanks for writing. You can request a team reply here. Never send documents or passwords over WhatsApp.`,
  es: LEAD_GREETING,
};
