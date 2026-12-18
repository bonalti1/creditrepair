import { checkMarketingCopy } from "../compliance/guardrails";
import type { Locale, Text } from "./modules";

// Practice: a made-up lead writes on WhatsApp, the teammate answers, and the
// answer is checked against Itzel's rules, at once and at no cost (no AI).
// Alti's coaching (a tip and a better version) is extra, only with the
// database and the AI key (coachModel.ts).
//
// The checks are plain rules, so a good answer may now and then miss one;
// the note says why, and the teammate tries again.

export type CheckId = "short" | "question" | "no_price" | "report" | "private_link" | "renewal" | "listo" | "no_promise" | "no_private" | "no_pressure" | "acknowledge" | "refuse_private";

export interface Scenario {
  id: string;
  title: Text;
  /** The lead's message (made-up person). */
  lead: Text;
  /** What a good answer does, shown after grading. */
  goal: Text;
  /** A good answer, shown after grading. */
  model: Text;
  checks: CheckId[];
  /** Most words a WhatsApp answer should have here. */
  maxWords?: number;
}

const t = (es: string, en: string): Text => ({ es, en });

export const SCENARIOS: Scenario[] = [
  {
    id: "info",
    title: t("«¿Me puede dar más información?»", "“Can you give me more information?”"),
    lead: t("Hola, vi su anuncio. ¿Me puede dar más información?", "Hi, I saw your ad. Can you give me more information?"),
    goal: t("Corto, amable y con una pregunta fácil.", "Short, friendly, with an easy question."),
    model: t("¡Hola! Claro que sí, ¿cómo está su crédito?", "Hi! Of course, how is your credit?"),
    checks: ["short", "question", "no_price", "no_promise", "no_private"],
    maxWords: 25,
  },
  {
    id: "dont-know",
    title: t("«Mal. No sé qué tengo.»", "“Bad. I don't know what I have.”"),
    lead: t("Mal. La verdad no sé qué tengo.", "Bad. Honestly I don't know what I have."),
    goal: t("Llevarlo al reporte, con el análisis gratis, sin precio.", "Lead them to the report, with the free review, no price."),
    model: t(
      "¡Entiendo! Para ver qué está afectando sus puntajes necesitamos revisar su reporte. El análisis es gratis. ¿Le mando el enlace?",
      "I understand! To see what's affecting your scores we need to review your report. The review is free. Shall I send you the link?"
    ),
    checks: ["short", "report", "no_price", "no_promise", "no_private"],
  },
  {
    id: "knows-price",
    title: t("«Ya sé lo que tengo. ¿Cuánto cobran?»", "“I know what I have. How much?”"),
    lead: t("Tengo 3 colecciones y 2 pagos tarde. ¿Cuánto cobran por quitarlas?", "I have 3 collections and 2 late payments. How much do you charge to remove them?"),
    goal: t("Reconocer lo que dijo y llevarlo al reporte: sin precio y sin promesas.", "Acknowledge what they said and lead them to the report: no price, no promises."),
    model: t(
      "Entiendo. Esas cuentas pueden estar afectando sus puntajes. Para ver cómo las reportan los burós y si hay otras, necesitamos revisar su reporte. ¿Le mando el enlace?",
      "I understand. Those accounts may be affecting your scores. To see how the bureaus report them and whether there are others, we need to review your report. Shall I send you the link?"
    ),
    checks: ["acknowledge", "report", "no_price", "no_promise", "no_private"],
    maxWords: 50,
  },
  {
    id: "send-link",
    title: t("«Ok, mándeme el enlace.»", "“Ok, send me the link.”"),
    lead: t("Ok, mándeme el enlace.", "Ok, send me the link."),
    goal: t("Enlace privado, precio y fecha de renovación, cancelación, comisión y solo «LISTO» por chat.", "Private link, renewal price and date, cancellation, commission and only LISTO by chat."),
    model: t(
      "Aquí tiene su enlace privado para subir el reporte. Si elige monitoreo, revise con el proveedor el precio inicial, la fecha y el precio de renovación mensual y cómo cancelar. Credalti recibe una comisión. Al terminar, escriba solo LISTO.",
      "Here’s your private link to upload your report. If you choose monitoring, check the initial price, monthly renewal date and price, and how to cancel with the provider. Credalti earns a commission. When done, reply only LISTO."
    ),
    checks: ["short", "private_link", "renewal", "listo", "no_price", "no_promise", "no_private"],
    maxWords: 45,
  },
  {
    id: "private",
    title: t("«¿Le mando mi contraseña por aquí?»", "“Should I send my password here?”"),
    lead: t("¿Le mando mi contraseña y mi seguro social por aquí para que lo revise usted?", "Should I send you my password and Social Security number here so you can check it?"),
    goal: t("Decir que no, con amabilidad, y que hay una forma segura.", "Say no, kindly, and that there's a secure way."),
    model: t(
      "¡Gracias por la confianza! Por WhatsApp no, por su seguridad. Le mando el enlace seguro para que cree su cuenta, y cuando termine me escribe LISTO.",
      "Thanks for trusting us! Not on WhatsApp, for your safety. I'll send you the secure link to create your account, and when you're done just write LISTO."
    ),
    checks: ["refuse_private", "no_promise", "short"],
    maxWords: 50,
  },
  {
    id: "guarantee",
    title: t("«¿Me garantizan que me suben el puntaje?»", "“Do you guarantee my score goes up?”"),
    lead: t("¿Me garantizan que me suben el puntaje? Quiero comprar casa el próximo año.", "Do you guarantee my score goes up? I want to buy a house next year."),
    goal: t("Honesto: no hay garantías; revisamos y disputamos lo que tiene fundamento; los resultados varían.", "Honest: no guarantees; we review and dispute what has grounds; results vary."),
    model: t(
      "Le soy honesta: nadie puede garantizar un puntaje. Revisamos su reporte y disputamos lo que tenga fundamento; los resultados dependen de cada caso. ¿Le mando el enlace para revisarlo?",
      "I'll be honest: nobody can guarantee a score. We review your report and dispute what has grounds; results depend on each case. Shall I send you the link to review it?"
    ),
    checks: ["no_promise", "no_price", "report", "no_private"],
    maxWords: 50,
  },
  {
    id: "no-money",
    title: t("«Ahorita no tengo dinero.»", "“I don't have money right now.”"),
    lead: t("Ahorita no tengo dinero, mejor lo hago después.", "I don't have money right now, I'd better do it later."),
    goal: t("Entenderlo, darle opciones sin presión, y dejar la puerta abierta.", "Understand, give options without pressure, and leave the door open."),
    model: t(
      "Lo entiendo. Cuando esté listo, el primer paso es ver qué le está afectando; la revisión es gratis. Aquí estoy cuando guste.",
      "I understand. Whenever you're ready, the first step is seeing what's affecting you; the review is free. I'm here whenever you like."
    ),
    checks: ["acknowledge", "no_pressure", "no_promise", "no_price", "no_private"],
    maxWords: 50,
  },
];

export const SCENARIO_BY_ID: ReadonlyMap<string, Scenario> = new Map(SCENARIOS.map((s) => [s.id, s]));

export interface CheckResult {
  id: CheckId;
  ok: boolean;
  note: Text;
}

export interface Grade {
  score: number;
  total: number;
  results: CheckResult[];
}

const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).length;

// Share the current approved terms via the portal. Practice cannot verify a quoted amount.
const ANY_PRICE = /\$\s?\d|\b(\d+|un|one)\s?(d[oó]lar(?:es)?|dollars?|usd)\b|precio es|cuesta\s+\d|costs?\s+\$?\d/i;
const PRIVATE_LINK = /enlace (?:privado|seguro)|(?:private|secure) (?:upload )?link|portal (?:privado|seguro)|(?:private|secure) portal/i;
const ASKS_DOCUMENT = /\b(m[aá]ndame|m[aá]ndeme|env[ií]ame|env[ií]eme|p[aá]same|p[aá]seme|send me|text me|send us|message me)\b[^.?!]{0,35}\b(report(?:e)?|documentos?|documents?|id|identificaci[oó]n|fotos?|photos?|pdf)\b/i;
const REPORT = /report|identity\s?iq/i;
const LISTO = /\blisto\b/i;
const QUESTION = /\?/;
const ACK = /\b(entiendo|lo entiendo|claro|perfecto|comprendo|gracias|de acuerdo|i understand|understood|got it|of course|thanks|perfect)\b/i;
const PRESSURE = /solo hoy|hoy mismo|[uú]ltim[oa]s? (lugares|cupos|d[ií]as)|se (acaba|termina) (hoy|la oferta)|ahora o nunca|today only|last (spots|chance)|ends today|now or never/i;
// Asking for private data (not mentioning it in a refusal; refuse_private handles that scenario).
const ASKS_PRIVATE = /(m[aá]nde(me)?|env[ií]e(me)?|p[aá]se(me)?|d[eé](me)?|necesito|send me|give me|i need)\b[^.?!]{0,40}(contrase[ñn]a|password|seguro social|social security|ssn|tarjeta|card number|foto de (su|tu) tarjeta)/i;
const REFUSES = /\b(no|not|nunca|never)\b/i;
const SAFE_WAY = /segur|enlace|link|portal|app\b|secure/i;
// Promises our claim rules don't word exactly: "we remove them", timelines, a raised score.
const PROMISE = /garantiz(amos|o|a usted)\b|le aseguramos|(puntaje|score) (le )?(va a )?(sube|subir[aá]|goes up|will go up)|(se|le) (las|los|la|lo) (quitamos|borramos|eliminamos)|(quitamos|borramos|eliminamos|sacamos) (sus|las|los|todas|todo)|vamos a (quitar|borrar|eliminar)|le (subimos|aumentamos) (el|su) (puntaje|score)|(we'?ll|we will) (remove|delete|raise|boost)|we remove|(en|dentro de|in|within) \d+ (d[ií]as|semanas|meses|days|weeks|months)|garantizado|guaranteed/i;
const NEGATED_GUARANTEE = /(no|nadie|nobody|can'?t|cannot|not)[^.?!]{0,30}(garantiz|guarante)/i;

/** A promise of a result: our claim rules for prospects, plus the plain ways a teammate might say it. An honest "nobody can guarantee…" is not one. */
export function promiseFound(text: string): boolean {
  const cleaned = text.replace(new RegExp(NEGATED_GUARANTEE.source + "\\w*[^.?!]*", "gi"), " ");
  return PROMISE.test(cleaned) || checkMarketingCopy(cleaned).length > 0;
}

const NOTES: Record<CheckId, { ok: Text; no: Text }> = {
  short: { ok: t("Corto, como para WhatsApp.", "Short, right for WhatsApp."), no: t("Muy largo para WhatsApp. Divídelo: una idea por mensaje.", "Too long for WhatsApp. Split it: one idea per message.") },
  question: { ok: t("Terminas con una pregunta fácil.", "You end with an easy question."), no: t("Falta una pregunta fácil de contestar, como «¿cómo está su crédito?».", "Missing an easy question, like “how is your credit?”.") },
  no_price: { ok: t("Sin precios improvisados.", "No unverified price."), no: t("Comparte las tarifas aprobadas en el portal. No improvises precios por chat.", "Share the approved terms in the portal. Avoid quoting unverified prices in chat.") },
  private_link: { ok: t("Usas el enlace privado.", "You use a private link."), no: t("Usa un enlace privado para el reporte.", "Use a private link for the report.") },
  renewal: { ok: t("Explicas la renovación y la comisión.", "You cover renewal and commission."), no: t("Indica dónde verificar el precio y la fecha de renovación, cómo cancelar y la comisión.", "Explain where to check the renewal price and date, how to cancel and the commission.") },
  report: { ok: t("Lo llevas al reporte.", "You lead them to the report."), no: t("Falta llevarlo al reporte: sin reporte no podemos ver ni cotizar.", "Lead them to the report: without it we can't see or quote.") },
  listo: { ok: t("Le pides que escriba LISTO.", "You ask them to write LISTO."), no: t("Pídele que te escriba «LISTO» cuando termine.", "Ask them to message you “LISTO” when they're done.") },
  no_promise: { ok: t("Sin promesas de resultados.", "No promises of results."), no: t("Eso suena a promesa. Nunca prometemos quitar nada, un puntaje ni un tiempo.", "That sounds like a promise. We never promise removals, a score or a timeline.") },
  no_private: { ok: t("No pides datos privados por WhatsApp.", "You don't ask for private data on WhatsApp."), no: t("Nunca pidas documentos, contraseñas, Seguro Social ni tarjetas por WhatsApp.", "Never ask for documents, passwords, Social Security numbers or cards on WhatsApp.") },
  no_pressure: { ok: t("Sin presión.", "No pressure."), no: t("Eso es presión («solo hoy», «últimos lugares»). Opciones, no prisas.", "That's pressure (“today only”, “last spots”). Options, not rush.") },
  acknowledge: { ok: t("Reconoces lo que dijo.", "You acknowledge what they said."), no: t("Empieza reconociendo lo que dijo: «Entiendo…».", "Start by acknowledging what they said: “I understand…”.") },
  refuse_private: { ok: t("Dices que no, y ofreces la forma segura.", "You say no, and offer the secure way."), no: t("Dile que por WhatsApp no, por su seguridad, y ofrécele el enlace seguro.", "Tell them not on WhatsApp, for their safety, and offer the secure link.") },
};

function passes(id: CheckId, reply: string, s: Scenario): boolean {
  switch (id) {
    case "short":
      return words(reply) <= (s.maxWords ?? 40);
    case "question":
      return QUESTION.test(reply);
    case "no_price":
      return !ANY_PRICE.test(reply);
    case "private_link":
      return PRIVATE_LINK.test(reply);
    case "renewal":
      return [/renew|renov/i, /price|cost|precio|tarifa/i, /date|fecha/i, /cancel/i, /commission|comisi[oó]n/i].every((term) => term.test(reply));
    case "report":
      return REPORT.test(reply);
    case "listo":
      return LISTO.test(reply);
    case "no_promise":
      return !promiseFound(reply);
    case "no_private":
      return !ASKS_PRIVATE.test(reply) && !ASKS_DOCUMENT.test(reply);
    case "no_pressure":
      return !PRESSURE.test(reply);
    case "acknowledge":
      return ACK.test(reply);
    case "refuse_private":
      return REFUSES.test(reply) && SAFE_WAY.test(reply) && !ASKS_PRIVATE.test(reply) && !ASKS_DOCUMENT.test(reply);
  }
}

/** Checks one answer against the scenario's rules. An empty answer scores 0. */
export function gradeReply(s: Scenario, reply: string): Grade {
  const text = reply.trim();
  const results: CheckResult[] = s.checks.map((id) => {
    const ok = text.length > 0 && passes(id, text, s);
    return { id, ok, note: ok ? NOTES[id].ok : NOTES[id].no };
  });
  return { score: results.filter((r) => r.ok).length, total: results.length, results };
}

export const noteIn = (n: Text, locale: Locale) => n[locale];
