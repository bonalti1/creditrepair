import { offerableOption } from "./diyLaunch";
import type { ServiceOption } from "./options";

/** An old selection cannot create an offer. An agreement already in force still governs service. */
export function clientSelection(chosen: ServiceOption | null, signed: ServiceOption | null, offered: boolean) {
  const available = offerableOption(chosen, offered, signed);
  const option: ServiceOption = signed ?? available ?? "full_service";
  return {
    option,
    chosen: available,
    signed,
    switchPending: signed !== null && available !== null && available !== signed,
  };
}

export const COMPLETE_RESPONSIBILITIES = {
  en: "With Credalti Complete, you review your report and decide which details you believe are inaccurate. Our team prepares and mails the dispute letters for you.",
  es: "Con Credalti Complete, revisas tu reporte y decides qué datos crees que son inexactos. Nuestro equipo prepara y envía las cartas de disputa por ti.",
};

export const DIY_WORDS = /\bDIY\b|do[- ]it[- ]yourself|hazlo t[uú]\b|self[- ]serv(?:e|ice) (?:plan|option|package|subscription)|\b(?:plan|opci[oó]n|servicio) de autoservicio\b/i;

/** Apply to generated and saved answers. Keep public consumer rights and self-help education available. */
export function offersSelfService(text: string): boolean {
  return DIY_WORDS.test(text)
    || /\b(?:you print and (?:mail|send) them|you (?:mail|send) them yourself|t[uú] las imprimes y las env[ií]as)\b/i.test(text)
    || /\b(?:Alti prepares (?:your |the )?(?:dispute )?letters?|Alti prepara (?:tus? |las? )?cartas?)\b/i.test(text)
    || /\b(?:you (?:must |will |need to |have to |can )?|you['’]ll |please |then )(?:print|mail|send|approve|sign) (?:and (?:mail|send) )?(?:your |the |our |each )?(?:dispute )?letters?\b/i.test(text)
    || /(?:^|[.!?]\s+)(?:print|mail|approve|sign) (?:and (?:mail|send) )?(?:your |the |our |each )?(?:dispute )?letters?\b/i.test(text)
    || /(?:\bt[uú] (?:imprimes|env[ií]as|apruebas|firmas)|\b(?:debes|puedes|tienes que) (?:imprimir|enviar|aprobar|firmar)|(?:^|[.!?]\s+)(?:imprime|env[ií]a|aprueba|firma)) (?:y (?:env[ií]as?|enviar) )?(?:tus? |las? |cada )?cartas?\b/i.test(text);
}
