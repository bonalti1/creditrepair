import { ALL_STATES } from "../compliance/states";
import { BRAND } from "../brand";

// The handoff from sales to the software. A salesperson talks with the lead on
// WhatsApp, then sends a personal link. The link carries what the conversation
// already established (first name, goal, state, who sent it) so the customer
// does not answer the same questions twice.
//
// Everything in the link is treated as a suggestion, never as fact: values are
// validated here, the state gate still applies, and nothing in a link can skip
// what only the customer can do (signing the agreement, reviewing each item,
// the attestation). The link holds no phone number, address or account data.
//
// Language: the salesperson picks the language they talked with the client in
// (English by default). The link carries it as `lang`, so the client lands in
// that language (src/lib/i18n/detect.ts), and the message is written in it.
//
// The service is full service: the customer says what is inaccurate and the
// team prepares and mails the letters. The message below and the reminders for
// the salesperson (SALES_MAY_SAY, SALES_MAY_NOT_SAY) say exactly that.

// `label` is the Spanish label (the salesperson's page is Spanish-only);
// `labelEn` is the same goal for a customer reading in English.
export const GOALS = [
  { key: "mortgage", label: "Comprar una casa", labelEn: "Buy a house" },
  { key: "auto", label: "Comprar un auto", labelEn: "Buy a car" },
  { key: "card", label: "Calificar para mejores tarjetas", labelEn: "Qualify for better cards" },
  { key: "general", label: "Mejorar mi crédito en general", labelEn: "Improve my credit in general" },
] as const;

export type GoalKey = (typeof GOALS)[number]["key"];

export interface Invite {
  /** Customer's first name, for the greeting only. */
  name: string | null;
  goal: GoalKey | null;
  state: string | null;
  /** Salesperson's handle, for attribution: lowercase letters, digits, hyphens. */
  ref: string | null;
  /** Salesperson's first name as shown to the customer. */
  refName: string | null;
  /**
   * The referral partner's code (partners.referral_code, migration 0017), when
   * a partner referred the person. Optional: links made before partners
   * existed have none. The server credits it only to an approved partner, and
   * only if the client has no partner yet.
   */
  partner?: string | null;
  /** The client's language, as the salesperson chose it: the app opens in it (`lang`). */
  lang?: "es" | "en" | null;
  /**
   * The option the client said they want (`o`: "complete" or "diy";
   * docs/SERVICE-OPTIONS.md). The client lands with it chosen and can still
   * change it before signing; absent: they choose in the app.
   */
  option?: "full_service" | "diy" | null;
}

const cleanName = (value: string | null | undefined): string | null => {
  if (!value) return null;
  // Letters (any alphabet), spaces, apostrophes and hyphens only; no markup, no digits.
  const cleaned = value.replace(/[^\p{L}\s'-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 30);
  return cleaned.length >= 2 ? cleaned : null;
};

export const toRefSlug = (value: string | null | undefined): string | null => {
  if (!value) return null;
  const slug = value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 30);
  return slug.length >= 2 ? slug : null;
};

/** A partner's referral code: 3 to 30 lowercase letters, digits and hyphens. */
export const toPartnerCode = (value: string | null | undefined): string | null => {
  const code = (value ?? "").trim().toLowerCase();
  return /^[a-z0-9-]{3,30}$/.test(code) ? code : null;
};

/**
 * The option a link asks to preselect: `option=complete|diy` (the live
 * funnel's video page, src/lib/live/packages.ts OPTION_PARAM) or the older
 * `o=complete|diy` (the website's comparison, a salesperson's invitation).
 * Anything else: null (the person picks with nothing preselected). A
 * preselection only: the person still sees both and can choose the other.
 * `diyOffered` false (the launch): `diy` reads as Complete.
 */
export function linkOption(params: { get(name: string): string | null }, diyOffered = false): "full_service" | "diy" | null {
  for (const raw of [params.get("option"), params.get("o")]) {
    const value = raw?.trim().toLowerCase();
    // While Credalti DIY is not offered to the public (src/lib/service/diyLaunch.ts), a DIY link opens Complete, silently.
    if (value === "diy") return diyOffered ? "diy" : "full_service";
    if (value === "complete" || value === "full_service") return "full_service";
  }
  return null;
}

export function parseInvite(params: { get(name: string): string | null }, diyOffered = false): Invite | null {
  const goal = params.get("g");
  const state = params.get("s")?.toUpperCase() ?? null;
  const invite: Invite = {
    name: cleanName(params.get("n")),
    goal: GOALS.some((g) => g.key === goal) ? (goal as GoalKey) : null,
    state: state && (ALL_STATES as readonly string[]).includes(state) ? state : null,
    ref: toRefSlug(params.get("r")),
    refName: cleanName(params.get("rn")),
  };
  const partner = toPartnerCode(params.get("p"));
  if (partner) invite.partner = partner;
  const lang = params.get("lang");
  if (lang === "es" || lang === "en") invite.lang = lang;
  const option = linkOption(params, diyOffered);
  if (option) invite.option = option;
  // A link with nothing usable in it is just the ordinary onboarding.
  return invite.name || invite.goal || invite.state || invite.ref ? invite : null;
}

export function buildInvitePath(invite: Partial<Invite>): string {
  const query = new URLSearchParams();
  const name = cleanName(invite.name);
  const refName = cleanName(invite.refName);
  const ref = toRefSlug(invite.ref ?? invite.refName);
  if (name) query.set("n", name);
  if (invite.goal) query.set("g", invite.goal);
  if (invite.state) query.set("s", invite.state.toUpperCase());
  if (ref) query.set("r", ref);
  if (refName) query.set("rn", refName);
  const partner = toPartnerCode(invite.partner);
  if (partner) query.set("p", partner);
  if (invite.lang === "es" || invite.lang === "en") query.set("lang", invite.lang);
  if (invite.option === "diy") query.set("o", "diy");
  else if (invite.option === "full_service") query.set("o", "complete");
  const qs = query.toString();
  return qs ? `/onboarding?${qs}` : "/onboarding";
}

/** The WhatsApp message the salesperson sends with the link, in the client's language. Passes the claim rules. */
export function inviteMessage(invite: Partial<Invite>, url: string, locale: "es" | "en" = invite.lang === "es" ? "es" : "en"): string {
  return locale === "es" ? inviteMessageEs(invite, url) : inviteMessageEn(invite, url);
}

export function inviteMessageEn(invite: Partial<Invite>, url: string): string {
  const name = cleanName(invite.name);
  const greeting = name ? `All set, ${name}!` : "All set!";
  return [
    `${greeting} Here is your link to ${BRAND.name}:`,
    url,
    "There you sign your service agreement, upload your ID and a proof of address, and connect your credit monitoring.",
    invite.option === "diy"
      ? `You chose Credalti DIY: you review your report with ${BRAND.assistant}, the AI assistant, and decide what is inaccurate and why; ${BRAND.assistant} prepares your letters and you print and mail them. You can change to Credalti Complete anytime. I'm still here if you have questions.`
      : `Then you review your report with ${BRAND.assistant}, the AI assistant. You decide what is inaccurate and why; our team prepares and mails the letters for you. I'm still here if you have questions.`,
  ].join("\n\n");
}

export function inviteMessageEs(invite: Partial<Invite>, url: string): string {
  const name = cleanName(invite.name);
  const greeting = name ? `¡Listo, ${name}!` : "¡Listo!";
  return [
    `${greeting} Aquí está tu enlace para entrar a ${BRAND.name}:`,
    url,
    "Ahí firmas tu acuerdo de servicio, subes tu identificación y un comprobante de domicilio, y conectas tu monitoreo de crédito.",
    invite.option === "diy"
      ? `Elegiste Credalti DIY: revisas tu reporte con ${BRAND.assistant}, el asistente con IA, y tú decides qué es inexacto y por qué; ${BRAND.assistant} prepara tus cartas y tú las imprimes y las envías. Puedes cambiar a Credalti Complete cuando quieras. Yo sigo aquí por si tienes dudas.`
      : `Después revisas tu reporte con ${BRAND.assistant}, el asistente con IA. Tú decides qué es inexacto y por qué; nuestro equipo prepara y envía las cartas por ti. Yo sigo aquí por si tienes dudas.`,
  ].join("\n\n");
}

// What a salesperson may and may not say. Shown on the invite page and repeated
// in docs/SALES-FLOW.md. Short on purpose: each line is something to do or not
// do in the next conversation. The first list describes the process, which is
// true and may be said; the second is what turns a description into a promise,
// a decision made for the customer, or pressure.

export const SALES_MAY_SAY: readonly string[] = [
  "Cómo trabajamos: el cliente revisa su reporte y dice qué es inexacto. Hay dos opciones y él elige: con Credalti Complete nuestro equipo prepara y envía las cartas, en rondas de unos 40 días; con Credalti DIY, Alti las prepara y el cliente las imprime y las envía. Puede cambiar a Complete cuando quiera.",
  "Lo que le toca al cliente: firmar el acuerdo, subir su identificación y un comprobante de domicilio, conectar su monitoreo y revisar su reporte.",
  "El monitoreo es una suscripción aparte: el cliente se la paga al servicio de monitoreo, no a nosotros.",
  "El plan se explica antes de firmar, tal como está en el acuerdo. Con Complete se cobra cada mes justo después de enviar sus cartas, nunca antes del trabajo. DIY es una suscripción mensual sencilla, después de los 3 días hábiles.",
  "Después de firmar, el cliente tiene 3 días hábiles para cancelar sin costo.",
];

export const SALES_MAY_NOT_SAY: readonly string[] = [
  "Resultados, puntos, fechas o aprobaciones. Nada de «eliminamos», «borramos» o «te subimos el puntaje»: los burós deciden y los resultados varían.",
  "Qué marcar. Las respuestas son del cliente: no las des por él, y no digas que disputamos todo lo negativo.",
  "Precios o descuentos que no estén en el plan.",
  "Presión: nada de «solo hoy» ni «últimos lugares». El cliente decide con calma, también entre Complete y DIY: no empujes ninguna.",
  "Cobros por teléfono. Todo por escrito en WhatsApp: no cierres ventas ni tomes pagos por llamada.",
];

/** The same two lists for a salesperson whose console is in English (the staff console's language, not the client's). */
export const SALES_MAY_SAY_EN: readonly string[] = [
  "How we work: the client reviews their report and says what's inaccurate. There are two options and they choose: with Credalti Complete our team prepares and mails the letters, in rounds of about 40 days; with Credalti DIY, Alti prepares them and the client prints and mails them. They can change to Complete anytime.",
  "What's on the client: signing the agreement, uploading their ID and a proof of address, connecting their monitoring and reviewing their report.",
  "Monitoring is a separate subscription: the client pays the monitoring service for it, not us.",
  "The plan is explained before signing, exactly as it is in the agreement. With Complete, they're charged each month right after their letters are mailed, never before the work. DIY is a simple monthly subscription, after the 3 business days.",
  "After signing, the client has 3 business days to cancel at no cost.",
];

export const SALES_MAY_NOT_SAY_EN: readonly string[] = [
  "Results, points, dates or approvals. No “we remove”, “we delete” or “we'll raise your score”: the bureaus decide and results vary.",
  "What to mark. The answers are the client's: don't give them for the client, and don't say we dispute everything negative.",
  "Prices or discounts that aren't in the plan.",
  "Pressure: no “today only” or “last spots”. The client decides calmly, between Complete and DIY too: don't push either.",
  "Payments by phone. Everything in writing on WhatsApp: don't close sales or take payments on a call.",
];

// While Credalti DIY is not offered to the public (the switch on /equipo/planes,
// src/lib/service/diyLaunch.ts; off at launch), the salesperson presents
// Credalti Complete only: the lines about two options are replaced, and
// nothing hints at another package or a cheaper option.

const SALES_MAY_SAY_COMPLETE: readonly string[] = [
  "Cómo trabajamos: el cliente revisa su reporte y dice qué es inexacto. Con Credalti Complete nuestro equipo prepara y envía las cartas, en rondas de unos 40 días.",
  SALES_MAY_SAY[1]!,
  SALES_MAY_SAY[2]!,
  "El plan se explica antes de firmar, tal como está en el acuerdo. Con Complete se cobra cada mes justo después de enviar sus cartas, nunca antes del trabajo.",
  SALES_MAY_SAY[4]!,
];

const SALES_MAY_NOT_SAY_COMPLETE: readonly string[] = [
  SALES_MAY_NOT_SAY[0]!,
  SALES_MAY_NOT_SAY[1]!,
  "Precios, descuentos u otros paquetes que no estén en el plan. Credalti DIY todavía no se ofrece: no lo menciones.",
  "Presión: nada de «solo hoy» ni «últimos lugares». El cliente decide con calma.",
  SALES_MAY_NOT_SAY[4]!,
];

const SALES_MAY_SAY_COMPLETE_EN: readonly string[] = [
  "How we work: the client reviews their report and says what's inaccurate. With Credalti Complete our team prepares and mails the letters, in rounds of about 40 days.",
  SALES_MAY_SAY_EN[1]!,
  SALES_MAY_SAY_EN[2]!,
  "The plan is explained before signing, exactly as it is in the agreement. With Complete, they're charged each month right after their letters are mailed, never before the work.",
  SALES_MAY_SAY_EN[4]!,
];

const SALES_MAY_NOT_SAY_COMPLETE_EN: readonly string[] = [
  SALES_MAY_NOT_SAY_EN[0]!,
  SALES_MAY_NOT_SAY_EN[1]!,
  "Prices, discounts or other packages that aren't in the plan. Credalti DIY isn't offered yet: don't mention it.",
  "Pressure: no “today only” or “last spots”. The client decides calmly.",
  SALES_MAY_NOT_SAY_EN[4]!,
];

/** What a salesperson may and may not say, in the console's language, for what is offered now. */
export function salesRules(lang: "es" | "en", diyOffered: boolean): { may: readonly string[]; mayNot: readonly string[] } {
  if (diyOffered) return lang === "es" ? { may: SALES_MAY_SAY, mayNot: SALES_MAY_NOT_SAY } : { may: SALES_MAY_SAY_EN, mayNot: SALES_MAY_NOT_SAY_EN };
  return lang === "es" ? { may: SALES_MAY_SAY_COMPLETE, mayNot: SALES_MAY_NOT_SAY_COMPLETE } : { may: SALES_MAY_SAY_COMPLETE_EN, mayNot: SALES_MAY_NOT_SAY_COMPLETE_EN };
}
