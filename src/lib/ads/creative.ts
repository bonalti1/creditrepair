import type { ContentIssue } from "../content/check";
import type { Bilingual, CopyField } from "../content/types";

/** Follows a draft into Content and survives edits to copy, type and channels. */
export const META_AD_TEMPLATE = "meta-ad-complete";
export const REQUIRED_DISCLOSURE = {
  en: /\bresults\s+(may\s+)?vary\b/i,
  es: /\bresultados\s+(?:pueden\s+variar|var[ií]an)\b/i,
};

export const AD_RULE_TEXT: Record<string, { explain: Bilingual; fix: Bilingual }> = {
  "ad-script": {
    explain: { en: "The video needs a spoken script in each selected language.", es: "El video necesita un guion hablado en cada idioma seleccionado." },
    fix: { en: "Complete the script before handing it off.", es: "Completa el guion antes de enviarlo." },
  },
  "ad-destination": {
    explain: { en: "The button points to a different destination.", es: "El botón corresponde a otro destino." },
    fix: { en: "Choose the button for the selected destination.", es: "Elige el botón del destino seleccionado." },
  },
  "ad-targeting": {
    explain: {
      en: "It addresses an age, gender, ethnic group or ZIP code (\"over 50\", \"moms\", \"78701\"). Credit ads run in Meta's Special Ad Category, where those cannot be targeted or implied.",
      es: "Se dirige a una edad, género, grupo étnico o código postal (\"mayores de 50\", \"mamás\", \"78701\"). Los anuncios de crédito van en la Categoría Especial de Meta, donde eso no se puede segmentar ni insinuar.",
    },
    fix: { en: "Speak to anyone in Texas. Talk about the process, not about who the reader is.", es: "Háblale a cualquiera en Texas. Habla del proceso, no de quién es quien lee." },
  },
  "ad-personal-attribute": {
    explain: {
      en: "It tells the reader something about their own finances (\"your bad credit\", \"are you in debt?\"). Meta refuses ads that assert a personal attribute.",
      es: "Le dice a quien lee algo sobre sus propias finanzas (\"tu mal crédito\", \"¿tienes deudas?\"). Meta rechaza los anuncios que afirman algo personal.",
    },
    fix: { en: "Talk about credit reports in general: \"Errors on a credit report can be disputed.\"", es: "Habla de los reportes en general: \"Los errores en un reporte de crédito se pueden disputar.\"" },
  },
};

const TARGETING =
  /\b(over|under)\s+\d{2}\b|\b\d{2}\s*(\+|or\s+older|and\s+(up|older))|\b(hispanics?|hispan[oa]s?|latin[oa]s?|latinx|seniors?|retirees?|millennials?|gen\s?z|boomers?|moms?|mothers|dads?|fathers|women|men|ladies|guys|single\s+(moms?|dads?|mothers|fathers))\b|\b(mayores|menores)\s+de\s+\d{2}\b|\b(jubilad[oa]s|mam[aá]s|pap[aá]s|madres|padres|mujeres|hombres|señoras|señores|j[oó]venes)\b|\b\d{5}\b|\b(zip\s*code|c[oó]digo\s+postal)\b/i;
const PERSONAL =
  /\b(your|ur)\s+(bad|poor|low|terrible|damaged)\s+(credit|score)|\b(do|does)\s+you\s+have\s+(bad|poor|low)\s+credit|\bare\s+you\s+(in\s+debt|broke|behind\s+on)|\byou\s+have\s+(bad|poor|low)\s+credit|\btu\s+(mal|p[eé]simo|bajo)\s+(cr[eé]dito|puntaje)|\btienes\s+(mal\s+cr[eé]dito|deudas|cr[eé]dito\s+malo)|\b(est[aá]s|andas)\s+(endeudad[oa]|en\s+deudas)/i;

export function adIssue(rule: string, field: CopyField, lang: "en" | "es", match: string | null): ContentIssue {
  const text = AD_RULE_TEXT[rule]!;
  return { id: `${field}.${lang}.${rule}`, rule, severity: "block", field, lang, match, explain: text.explain, fix: text.fix };
}

/** Re-run on edited Facebook and Instagram content, including at approval. */
export function metaAudienceIssues(text: string, field: CopyField, lang: "en" | "es"): ContentIssue[] {
  const issues: ContentIssue[] = [];
  const targeting = text.match(TARGETING);
  if (targeting) issues.push(adIssue("ad-targeting", field, lang, targeting[0]));
  const personal = text.match(PERSONAL);
  if (personal) issues.push(adIssue("ad-personal-attribute", field, lang, personal[0]));
  return issues;
}
