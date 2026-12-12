import { DIY_AGREEMENT_VERSION } from "../agreement/documents";
import { SERVICE_OPTIONS, type ServiceOption } from "./options";

// «Offer Credalti DIY to the public» (migration 0049, docs/SERVICE-OPTIONS.md,
// «Launch: only Credalti Complete»). The owner's decision: at launch only
// Credalti Complete is sold. Credalti DIY stays built and usable by the team
// (Plans, badges, accounting, the scorecard, the demo's DIY clients) and is
// announced later by turning this one switch on, on /equipo/planes. No
// rebuild: the server reads it at request time (diyLaunchServer.ts) and hands
// it down (DiyOfferProvider, props).
//
// Off (the default): every public and client surface shows only Credalti
// Complete. No comparison, no «Start with DIY», no «upgrade anytime», no DIY
// mention; a link's option=diy / o=diy falls back to Complete without a word.
// On: everything behaves as it did before the switch existed.
//
// The switch never bypasses the attorney gate: a DIY agreement is signed only
// when its text is approved (NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION) and an
// approved DIY plan is offered (agreement/readiness.ts). Clients who already
// signed DIY keep their service: the switch only decides new offers.
//
// Plain functions, no React, safe in the browser.

/** The demo's copy of the switch: per browser, like the rest of the demo, read by the server for the first paint. */
export const DIY_DEMO_COOKIE = "demo_diy_public";

export interface DiyLaunchChange {
  offered: boolean;
  at: string;
  by: string;
}

export interface DiyLaunchState {
  /** True only when an administrator turned it on. */
  offered: boolean;
  /** The newest change, if any (who and when). */
  last: DiyLaunchChange | null;
  /** Newest first. */
  history: DiyLaunchChange[];
}

export const DIY_LAUNCH_OFF: DiyLaunchState = { offered: false, last: null, history: [] };

export function diyLaunchState(changes: readonly DiyLaunchChange[]): DiyLaunchState {
  const history = [...changes].sort((a, b) => b.at.localeCompare(a.at));
  const last = history[0] ?? null;
  return { offered: last?.offered === true, last, history };
}

/** The demo cookie's value: "1" or "0", then when and who. */
export function encodeDemoDiyCookie(change: DiyLaunchChange): string {
  return encodeURIComponent(JSON.stringify({ o: change.offered ? 1 : 0, at: change.at, by: change.by.slice(0, 40) }));
}

export function parseDemoDiyCookie(raw: string | null | undefined): DiyLaunchState {
  if (!raw) return DIY_LAUNCH_OFF;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as { o?: unknown; at?: unknown; by?: unknown };
    const at = typeof v.at === "string" && !Number.isNaN(Date.parse(v.at)) ? v.at : new Date(0).toISOString();
    const change = { offered: v.o === 1, at, by: typeof v.by === "string" && v.by.trim() ? v.by.trim().slice(0, 40) : "Equipo" };
    return { offered: change.offered, last: change, history: [change] };
  } catch {
    return DIY_LAUNCH_OFF;
  }
}

/** The options the public and clients may be offered: Complete only, unless DIY is launched. */
export function offeredOptions(diyOffered: boolean): readonly ServiceOption[] {
  return diyOffered ? SERVICE_OPTIONS : ["full_service"];
}

/**
 * The option a NEW offer may be for. A link, a choice or an invitation asking
 * for DIY while it is not offered becomes Complete, silently. A client who
 * already signed DIY keeps it (the switch never touches existing service).
 */
export function offerableOption<T extends ServiceOption | null>(option: T, diyOffered: boolean, signed: ServiceOption | null = null): T | "full_service" {
  if (option === "diy" && !diyOffered && signed !== "diy") return "full_service";
  return option;
}

// ── The attorney gate ────────────────────────────────────────────────────

export interface DiyGate {
  /** NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION is this DIY agreement's version. */
  agreementApproved: boolean;
  /** An active DIY plan carries the attorney's recorded approval. Null: could not be read. */
  planApproved: boolean | null;
}

/** The DIY agreement's approval, from the settings (the same static read readiness.ts makes). */
export function diyAgreementApproved(approved: string | null | undefined = process.env.NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION): boolean {
  return (approved ?? "").trim() === DIY_AGREEMENT_VERSION;
}

export type DiyGateMissing = "agreement" | "plan";

/** What still keeps a real client from signing DIY, whatever the switch says. */
export function diyGateMissing(gate: DiyGate): DiyGateMissing[] {
  return [...(gate.agreementApproved ? [] : ["agreement" as const]), ...(gate.planApproved === true ? [] : ["plan" as const])];
}

/** DIY can actually be signed: the switch is on AND the attorney gate is met. */
export function diySignable(diyOffered: boolean, gate: DiyGate): boolean {
  return diyOffered && diyGateMissing(gate).length === 0;
}

// ── Words (the console) ──────────────────────────────────────────────────

type Bilingual = { en: string; es: string };

/** The console's small badge on DIY wherever it is offered or configured, while the switch is off. */
export const NOT_LAUNCHED_BADGE: Bilingual = { en: "Not launched · hidden from clients", es: "No lanzado · oculto para clientes" };

export const DIY_LAUNCH_TEXT = {
  title: { en: "Offer Credalti DIY to the public", es: "Ofrecer Credalti DIY al público" },
  on: { en: "On · offered", es: "Encendido · se ofrece" },
  off: { en: "Off · only Complete is sold", es: "Apagado · solo se vende Complete" },
  whatOff: {
    en: "Off (launch): the website, the signup chat, the video page, /live, the classes, Alti and invitations show only Credalti Complete. No comparison and no DIY mention. A link asking for DIY opens Complete.",
    es: "Apagado (lanzamiento): el sitio, el chat de registro, la página del video, /live, las clases, Alti y las invitaciones muestran solo Credalti Complete. Sin comparación y sin mencionar DIY. Un enlace que pide DIY abre Complete.",
  },
  whatOn: {
    en: "On: the two options side by side again everywhere, with «Start with DIY, upgrade anytime». New people can choose DIY.",
    es: "Encendido: las dos opciones lado a lado otra vez en todas partes, con «Empieza con DIY, cambia cuando quieras». La gente nueva puede elegir DIY.",
  },
  always: {
    en: "Either way: the team keeps using DIY here (plans, badges, numbers, demo clients), and clients who already signed DIY keep their service. It changes at once, no redeploy.",
    es: "En los dos casos: el equipo sigue usando DIY aquí (planes, etiquetas, números, clientes de ejemplo) y quien ya firmó DIY conserva su servicio. Cambia al momento, sin volver a publicar.",
  },
  gate: {
    en: "The switch never skips the attorney: nobody can sign DIY until both are true.",
    es: "El interruptor nunca se salta al abogado: nadie puede firmar DIY hasta que se cumplan las dos.",
  },
  missing: {
    agreement: {
      en: `The attorney approved the DIY agreement, and NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION is ${DIY_AGREEMENT_VERSION}.`,
      es: `El abogado aprobó el acuerdo DIY, y NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION es ${DIY_AGREEMENT_VERSION}.`,
    },
    plan: {
      en: "A Credalti DIY plan with the attorney's approval recorded is offered (the catalogue below).",
      es: "Se ofrece un plan Credalti DIY con la aprobación del abogado registrada (el catálogo, abajo).",
    },
  },
  ready: { en: "Ready: DIY can be signed.", es: "Listo: DIY se puede firmar." },
  onButMissing: {
    en: "It is on, but nobody can sign DIY yet. Still missing:",
    es: "Está encendido, pero nadie puede firmar DIY todavía. Falta:",
  },
  turnOn: { en: "Turn on: offer DIY", es: "Encender: ofrecer DIY" },
  turnOff: { en: "Turn off: only Complete", es: "Apagar: solo Complete" },
  confirmOn: {
    en: "Turn on? Everyone visiting the website will see Credalti DIY next to Complete.",
    es: "¿Encender? Todos los que visiten el sitio verán Credalti DIY junto a Complete.",
  },
  changed: { en: (on: boolean, by: string, at: string) => `${on ? "Turned on" : "Turned off"} by ${by}, ${at}.`, es: (on: boolean, by: string, at: string) => `${on ? "Encendido" : "Apagado"} por ${by}, ${at}.` },
  never: { en: "Never turned on: off since launch.", es: "Nunca se encendió: apagado desde el lanzamiento." },
  demo: {
    en: "Demo: the switch is kept in this browser; the public pages in this browser follow it.",
    es: "Demo: el interruptor se guarda en este navegador; las páginas públicas en este navegador lo siguen.",
  },
} as const;
