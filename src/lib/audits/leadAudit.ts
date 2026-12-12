import { BRAND } from "../brand";
import { sameAccountKey } from "../domain/checks";
import type { Bureau, NormalizedReport, ReportItem } from "../domain/types";
import { PACKAGE_TEXT } from "../live/packages";
import { formatDate, formatMoney, itemFacts, type ItemFact } from "../ux/itemDisplay";

// The Lead Audit (docs/LIVE-FUNNEL.md, "The Lead Audit"): a short, branded reading
// of one credit report, in English or Spanish, that a teammate generates in
// one click and sends to the person (a lead from /live, or a client). It is
// printed to PDF by the browser ("Save as PDF").
//
// What it shows, and only from the report:
//   - each bureau's current score as a plain number, the report's date and a
//     note on the score model. Never a change, a trend, a gauge, an arrow or
//     a colour that reads as up or down;
//   - the items that read as negative, as "Items you may want to review":
//     creditor, type, status, dates, balance. Never "inaccurate", "wrong" or
//     "will be removed": the person decides what is inaccurate;
//   - the key factors (payment history, utilization, age, inquiries,
//     collections), as facts from the report and general education. No
//     prediction;
//   - the next steps: Credalti Complete (and Credalti DIY only while it is
//     offered to the public), how Complete is charged, and that anyone can
//     dispute with the bureaus on their own at no cost;
//   - a footer: no one can promise results; results vary.
//
// The audit is built once and kept as it was (lead_audits.snapshot): a later
// report never changes an audit already sent. Pure and browser-safe; every
// sentence passes the claim rules (a test walks them all in both languages).

export type AuditLocale = "en" | "es";
export type AuditKind = "lead" | "client";

export const AUDIT_BUREAUS: readonly Bureau[] = ["equifax", "experian", "transunion"];
export const AUDIT_BUREAU_NAME: Record<Bureau, string> = { equifax: "Equifax", experian: "Experian", transunion: "TransUnion" };

/** The link's life, like the personal video's (live/server.ts VIDEO_LINK_DAYS). */
export const AUDIT_LINK_DAYS = 14;

export interface LeadAuditBureau {
  bureau: Bureau;
  /** The score printed on the report for this bureau; null when it shows none. */
  score: number | null;
  /** Accounts and negative items this bureau lists. */
  accounts: number;
  negative: number;
}

export interface LeadAuditItem {
  /** Stable within one audit. */
  key: string;
  name: string;
  category: "tradeline" | "public_record";
  /** The bureaus that list it. */
  bureaus: Bureau[];
  /** What the report says about it, in the audit's language (type, status, dates, balance). */
  facts: ItemFact[];
}

export interface LeadAuditFactors {
  /** Accounts counted once across bureaus, and those showing a late payment. */
  paymentHistory: { accounts: number; withLate: number };
  /** Open revolving accounts with a limit: balances and limits added up; null when none has a limit. */
  utilization: { balance: number; limit: number; percent: number } | null;
  /** The oldest account's opening month (YYYY-MM) and the average age in whole years; null when no dates. */
  age: { oldest: string | null; averageYears: number | null };
  /** Hard inquiries in the 24 months before the report's date (counted once across bureaus). */
  inquiries: { hard24: number };
  collections: { collections: number; chargeOffs: number; publicRecords: number };
}

export interface LeadAuditView {
  version: 1;
  kind: AuditKind;
  locale: AuditLocale;
  /** The person's first name; null when unknown. */
  firstName: string | null;
  /** The teammate who generated it (first name). */
  preparedBy: string | null;
  generatedAt: string;
  /** The report's own date (YYYY-MM-DD); null when it has none. */
  reportDate: string | null;
  bureaus: LeadAuditBureau[];
  totals: { accounts: number; negative: number; inquiries: number; publicRecords: number };
  review: LeadAuditItem[];
  factors: LeadAuditFactors;
  /** True when the reading was simulated (no AI key, or the demo): labelled on the page. */
  sample: boolean;
}

export interface BuildLeadAuditInput {
  report: NormalizedReport;
  /** Scores kept apart from the reading (a /live upload keeps them in live_reviews.scores). Overrides the report's. */
  scores?: Partial<Record<Bureau, number>> | null;
  kind: AuditKind;
  locale: AuditLocale;
  firstName: string | null;
  preparedBy: string | null;
  sample?: boolean;
  now: Date;
}

const text = (v: unknown): string => (typeof v === "string" ? v : "");
const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const isCollection = (i: ReportItem) => /collection/i.test(text(i.data.accountType)) || /collection/i.test(text(i.data.status));
const isChargeOff = (i: ReportItem) => /charge.?off|charged off/i.test(`${text(i.data.status)} ${text(i.data.paymentStatus)}`);
const isLate = (i: ReportItem) => {
  if (/late|delinquen|\b(30|60|90|120|150|180)\b/i.test(`${text(i.data.status)} ${text(i.data.paymentStatus)}`)) return true;
  const history = Array.isArray(i.data.paymentHistory) ? (i.data.paymentHistory as Array<{ status?: unknown }>) : [];
  return history.some((h) => /^(30|60|90|120|150|180|late)/i.test(text(h.status)));
};
const isOpen = (i: ReportItem) => /open|current|active/i.test(text(i.data.status)) && !/closed/i.test(text(i.data.status));
const isRevolving = (i: ReportItem) => /credit.?card|revolving|line.?of.?credit|charge.?card/i.test(text(i.data.accountType));
const monthOf = (v: unknown): string | null => {
  const m = /^(\d{4})-(\d{2})/.exec(text(v));
  return m ? `${m[1]}-${m[2]}` : null;
};

/** An account on several bureaus, once (same creditor and masked number); else one per bureau. */
function groups(items: readonly ReportItem[]): ReportItem[][] {
  const out = new Map<string, ReportItem[]>();
  for (const item of items) {
    const key = sameAccountKey(item) ?? `${item.bureau}|${item.fingerprint}`;
    out.set(key, [...(out.get(key) ?? []), item]);
  }
  return [...out.values()];
}

/** The facts an audit shows for a negative item: what it is, its status, its dates and its balance. */
const FACT_ORDER: Record<AuditLocale, string[]> = {
  en: ["Account type", "Original creditor", "Status", "Payment status", "Balance", "Past due", "Opened", "First late payment", "Last reported", "Record type", "Court", "Filed"],
  es: ["Tipo de cuenta", "Acreedor original", "Estado", "Estado de pago", "Saldo", "Monto vencido", "Fecha de apertura", "Primer atraso", "Último reporte", "Tipo de registro", "Tribunal", "Fecha de registro"],
};

function auditFacts(item: ReportItem, locale: AuditLocale): ItemFact[] {
  const all = itemFacts(item, locale);
  const wanted = FACT_ORDER[locale];
  const picked = all.filter((f) => wanted.includes(f.label));
  // A label the display file words differently still shows, up to six facts: never a guessed one.
  return (picked.length > 0 ? picked : all).slice(0, 7);
}

export function buildLeadAudit(input: BuildLeadAuditInput): LeadAuditView {
  const { report, locale } = input;
  const reportDay = /^\d{4}-\d{2}-\d{2}/.test(report.pulledAt) ? report.pulledAt.slice(0, 10) : null;
  const asOf = reportDay ? new Date(`${reportDay}T12:00:00Z`) : input.now;
  const items = report.items;
  const scores = { ...report.scores, ...(input.scores ?? {}) };
  const present = AUDIT_BUREAUS.filter((b) => items.some((i) => i.bureau === b) || typeof scores[b] === "number");

  const bureaus: LeadAuditBureau[] = present.map((bureau) => {
    const mine = items.filter((i) => i.bureau === bureau);
    return {
      bureau,
      score: typeof scores[bureau] === "number" ? scores[bureau]! : null,
      accounts: mine.filter((i) => i.category === "tradeline").length,
      negative: mine.filter((i) => i.negative && i.category !== "inquiry" && i.category !== "personal_info").length,
    };
  });

  const tradelines = groups(items.filter((i) => i.category === "tradeline"));
  const records = groups(items.filter((i) => i.category === "public_record"));
  const inquiries = groups(items.filter((i) => i.category === "inquiry"));

  const review: LeadAuditItem[] = [...tradelines.filter((g) => g.some((i) => i.negative)), ...records].map((group, index) => {
    // The bureau with the most facts speaks for the group; the others are named.
    const first = [...group].sort((a, b) => itemFacts(b, locale).length - itemFacts(a, locale).length)[0]!;
    return {
      key: `${first.category}-${index}`,
      name: first.name,
      category: first.category as LeadAuditItem["category"],
      bureaus: AUDIT_BUREAUS.filter((b) => group.some((i) => i.bureau === b)),
      facts: auditFacts(first, locale),
    };
  });

  // Utilization: each open revolving account once, its first bureau's numbers.
  let balance = 0;
  let limit = 0;
  for (const group of tradelines) {
    const first = group[0]!;
    if (!isRevolving(first) || !isOpen(first)) continue;
    const l = num(first.data.creditLimit);
    if (l === null || l <= 0) continue;
    limit += l;
    balance += Math.max(0, num(first.data.balance) ?? 0);
  }

  const opened = tradelines.map((g) => g.map((i) => monthOf(i.data.openedAt)).filter((m): m is string => Boolean(m)).sort()[0]).filter((m): m is string => Boolean(m));
  const ages = opened.map((m) => (asOf.getTime() - Date.parse(`${m}-01T00:00:00Z`)) / (365.25 * 86_400_000)).filter((a) => a >= 0);
  const cutoff = asOf.getTime() - 2 * 365.25 * 86_400_000;
  const hard24 = inquiries.filter((g) => {
    const first = g[0]!;
    if (!/hard/i.test(text(first.data.type) || "hard")) return false;
    const at = Date.parse(text(first.data.date));
    return Number.isFinite(at) && at >= cutoff && at <= asOf.getTime() + 86_400_000;
  }).length;

  return {
    version: 1,
    kind: input.kind,
    locale,
    firstName: input.firstName?.trim().split(/\s+/)[0] || null,
    preparedBy: input.preparedBy?.trim().split(/\s+/)[0] || null,
    generatedAt: input.now.toISOString(),
    reportDate: reportDay,
    bureaus,
    totals: {
      accounts: tradelines.length,
      negative: review.length,
      inquiries: inquiries.length,
      publicRecords: records.length,
    },
    review,
    factors: {
      paymentHistory: { accounts: tradelines.length, withLate: tradelines.filter((g) => g.some(isLate)).length },
      utilization: limit > 0 ? { balance: Math.round(balance), limit: Math.round(limit), percent: Math.round((balance / limit) * 100) } : null,
      age: { oldest: opened.sort()[0] ?? null, averageYears: ages.length > 0 ? Math.floor(ages.reduce((s, a) => s + a, 0) / ages.length) : null },
      inquiries: { hard24 },
      collections: {
        collections: tradelines.filter((g) => g.some(isCollection)).length,
        chargeOffs: tradelines.filter((g) => g.some(isChargeOff)).length,
        publicRecords: records.length,
      },
    },
    sample: input.sample === true,
  };
}

// ── The words ───────────────────────────────────────────────────────────

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const brand = BRAND.name;

export interface FactorLine {
  key: "payment_history" | "utilization" | "age" | "inquiries" | "collections";
  title: string;
  /** What the factor is, in general (education, no prediction). */
  about: string;
  /** What this report shows for it. */
  fact: string;
}

/** The five factors, each with what it is and what this report shows. Facts only. */
export function factorLines(view: Pick<LeadAuditView, "factors" | "locale" | "reportDate">): FactorLine[] {
  const f = view.factors;
  const es = view.locale === "es";
  const month = (m: string | null) => (m ? formatDate(m, view.locale) : null);
  return [
    {
      key: "payment_history",
      title: es ? "Historial de pagos" : "Payment history",
      about: es
        ? "Si los pagos se hicieron a tiempo. Los modelos de puntaje le dan mucho peso."
        : "Whether payments were made on time. Score models give it a lot of weight.",
      fact: es
        ? `En este reporte, ${plural(f.paymentHistory.withLate, "cuenta muestra", "cuentas muestran")} algún pago tarde, de ${plural(f.paymentHistory.accounts, "cuenta", "cuentas")} en total.`
        : `On this report, ${plural(f.paymentHistory.withLate, "account shows", "accounts show")} a late payment, out of ${plural(f.paymentHistory.accounts, "account", "accounts")} in all.`,
    },
    {
      key: "utilization",
      title: es ? "Uso del crédito" : "Credit utilization",
      about: es
        ? "Qué parte de los límites de tus tarjetas y líneas de crédito está en uso."
        : "How much of the limits on your cards and credit lines is in use.",
      fact: f.utilization
        ? es
          ? `En este reporte, los saldos de las cuentas revolventes abiertas suman ${formatMoney(f.utilization.balance)} de ${formatMoney(f.utilization.limit)} en límites: ${f.utilization.percent}%.`
          : `On this report, open revolving balances add up to ${formatMoney(f.utilization.balance)} of ${formatMoney(f.utilization.limit)} in limits: ${f.utilization.percent}%.`
        : es
          ? "Este reporte no muestra cuentas revolventes abiertas con límite."
          : "This report shows no open revolving accounts with a limit.",
    },
    {
      key: "age",
      title: es ? "Antigüedad del crédito" : "Age of credit",
      about: es ? "Cuánto tiempo llevan abiertas tus cuentas." : "How long your accounts have been open.",
      fact:
        f.age.oldest === null
          ? es
            ? "Este reporte no muestra fechas de apertura."
            : "This report shows no opening dates."
          : es
            ? `La cuenta más antigua de este reporte se abrió en ${month(f.age.oldest)}${f.age.averageYears !== null ? `; en promedio, las cuentas tienen ${plural(f.age.averageYears, "año", "años")}` : ""}.`
            : `The oldest account on this report was opened in ${month(f.age.oldest)}${f.age.averageYears !== null ? `; on average, accounts are ${plural(f.age.averageYears, "year", "years")} old` : ""}.`,
    },
    {
      key: "inquiries",
      title: es ? "Consultas" : "Inquiries",
      about: es
        ? "Una consulta dura aparece cuando solicitas crédito y una empresa revisa tu reporte."
        : "A hard inquiry shows when you apply for credit and a company checks your report.",
      fact: es
        ? `Este reporte muestra ${plural(f.inquiries.hard24, "consulta dura", "consultas duras")} en los últimos 24 meses.`
        : `This report shows ${plural(f.inquiries.hard24, "hard inquiry", "hard inquiries")} in the last 24 months.`,
    },
    {
      key: "collections",
      title: es ? "Cobranzas y registros públicos" : "Collections and public records",
      about: es
        ? "Deudas que pasaron a una agencia de cobro, cuentas canceladas como pérdida y registros de un tribunal."
        : "Debts passed to a collection agency, accounts charged off, and court records.",
      fact: es
        ? `Este reporte muestra ${plural(f.collections.collections, "cobranza", "cobranzas")}, ${plural(f.collections.chargeOffs, "cuenta cancelada como pérdida", "cuentas canceladas como pérdida")} y ${plural(f.collections.publicRecords, "registro público", "registros públicos")}.`
        : `This report shows ${plural(f.collections.collections, "collection", "collections")}, ${plural(f.collections.chargeOffs, "charge-off", "charge-offs")} and ${plural(f.collections.publicRecords, "public record", "public records")}.`,
    },
  ];
}

/** The page's fixed words. A function of the locale only; numbers come from the view. */
export const LEAD_AUDIT_TEXT = {
  en: {
    metaTitle: `Your credit audit · ${brand}`,
    kicker: "Credit audit",
    title: (firstName: string | null) => (firstName ? `${firstName}, here is your credit audit` : "Your credit audit"),
    prepared: (who: string | null, date: string) => (who ? `Prepared by ${who} at ${brand} on ${date}` : `Prepared by ${brand} on ${date}`),
    intro: "A plain reading of the credit report you shared: what each bureau shows today, and the items you may want to look at. It doesn't decide what is accurate. Only you do.",
    snapshot: "Your 3-bureau snapshot",
    reportDate: (date: string) => `Report date: ${date}`,
    noReportDate: "The report shows no date.",
    score: "Score",
    noScore: "Not shown on this report",
    accounts: (n: number) => plural(n, "account", "accounts"),
    negative: (n: number) => plural(n, "item to review", "items to review"),
    scoreNote: "Scores as printed on the report (monitoring services usually show VantageScore 3.0). A lender may use a different score model. Results vary.",
    review: "Items you may want to review",
    reviewIntro: "These items read as negative on the report. That alone doesn't make them wrong. You decide whether anything here is inaccurate, incomplete or can't be verified; if it is, you have the right to dispute it.",
    reviewNone: "This report lists no accounts or public records that read as negative.",
    listedBy: (names: string) => `Listed by ${names}`,
    factors: "What shapes a credit profile",
    factorsIntro: "Five things score models look at, and what this report shows for each. General information, not a prediction.",
    next: "Your next steps with Credalti",
    nextClient: "Your next step",
    nextClientBody: "Open the app and go through the items on your report. Tell us which ones you believe are inaccurate; your team prepares and mails the letters for those only.",
    completeCharged: PACKAGE_TEXT.en.chargesComplete,
    diyCharged: PACKAGE_TEXT.en.diy.charged,
    upgrade: PACKAGE_TEXT.en.upgrade,
    youDecide: "You decide what is inaccurate. Nobody else decides that for you.",
    onYourOwn: "You can dispute errors with the credit bureaus yourself, at no cost.",
    start: "Get started",
    questions: "Questions? Reply to the message this link came in.",
    sample: "Sample audit: invented data, nobody's real report.",
    disclaimer: `No one can promise results, and results vary. The credit bureaus and the companies that report the information decide how they respond to a dispute. No one can take correct, current information off a credit report. ${brand} is a credit services company serving Texas residents. This is not legal advice.`,
    print: "Print or save as PDF",
    expired: "This link has expired",
    expiredBody: "Private links last 14 days. Write to us on WhatsApp and we'll send you a new one.",
    gone: "This link doesn't work",
    goneBody: "It may have been replaced by a newer one. Use the newest link we sent you, or write to us on WhatsApp.",
  },
  es: {
    metaTitle: `Tu auditoría de crédito · ${brand}`,
    kicker: "Auditoría de crédito",
    title: (firstName: string | null) => (firstName ? `${firstName}, esta es tu auditoría de crédito` : "Tu auditoría de crédito"),
    prepared: (who: string | null, date: string) => (who ? `Preparada por ${who}, de ${brand}, el ${date}` : `Preparada por ${brand} el ${date}`),
    intro: "Una lectura sencilla del reporte de crédito que compartiste: lo que muestra hoy cada buró y las cuentas que quizá quieras revisar. No decide qué es exacto. Eso lo decides tú.",
    snapshot: "Tus 3 burós hoy",
    reportDate: (date: string) => `Fecha del reporte: ${date}`,
    noReportDate: "El reporte no muestra fecha.",
    score: "Puntaje",
    noScore: "No aparece en este reporte",
    accounts: (n: number) => plural(n, "cuenta", "cuentas"),
    negative: (n: number) => plural(n, "cuenta por revisar", "cuentas por revisar"),
    scoreNote: "Puntajes tal como aparecen en el reporte (los servicios de monitoreo suelen mostrar VantageScore 3.0). Un prestamista puede usar otro modelo de puntaje. Los resultados varían.",
    review: "Cuentas que quizá quieras revisar",
    reviewIntro: "Estas cuentas se ven negativas en el reporte. Eso solo no las hace incorrectas. Tú decides si algo aquí es inexacto, incompleto o no se puede verificar; si lo es, tienes derecho a disputarlo.",
    reviewNone: "Este reporte no muestra cuentas ni registros públicos que se vean negativos.",
    listedBy: (names: string) => `Lo muestra ${names}`,
    factors: "Qué forma un perfil de crédito",
    factorsIntro: "Cinco cosas que miran los modelos de puntaje, y lo que muestra este reporte en cada una. Información general, no una predicción.",
    next: "Tus siguientes pasos con Credalti",
    nextClient: "Tu siguiente paso",
    nextClientBody: "Abre la app y revisa las cuentas de tu reporte. Dinos cuáles crees que son inexactas; tu equipo prepara y envía las cartas solo para esas.",
    completeCharged: PACKAGE_TEXT.es.chargesComplete,
    diyCharged: PACKAGE_TEXT.es.diy.charged,
    upgrade: PACKAGE_TEXT.es.upgrade,
    youDecide: "Tú decides qué es inexacto. Nadie más lo decide por ti.",
    onYourOwn: "Puedes disputar errores con los burós de crédito por tu cuenta, sin costo.",
    start: "Empezar",
    questions: "¿Preguntas? Responde al mensaje con el que te llegó este enlace.",
    sample: "Auditoría de muestra: datos inventados, no es el reporte de nadie.",
    disclaimer: `Nadie puede prometer resultados, y los resultados varían. Los burós de crédito y las empresas que reportan la información deciden cómo responden a una disputa. Nadie puede quitar de un reporte información que es correcta y actual. ${brand} es una empresa de servicios de crédito para residentes de Texas. Esto no es asesoría legal.`,
    print: "Imprimir o guardar PDF",
    expired: "Este enlace ya venció",
    expiredBody: "Los enlaces privados duran 14 días. Escríbenos por WhatsApp y te mandamos uno nuevo.",
    gone: "Este enlace no funciona",
    goneBody: "Puede que lo haya reemplazado uno más nuevo. Usa el último enlace que te mandamos, o escríbenos por WhatsApp.",
  },
} as const;

/** The packages the next steps offer: Credalti Complete always; Credalti DIY only while it is offered to the public. */
export function auditPackages(locale: AuditLocale, diyOffered: boolean): Array<{ key: "complete" | "diy"; name: string; what: string; who: string; charged: string }> {
  const t = PACKAGE_TEXT[locale];
  const L = LEAD_AUDIT_TEXT[locale];
  return [
    { key: "complete", name: t.complete.name, what: t.complete.what, who: t.complete.who, charged: L.completeCharged },
    ...(diyOffered ? [{ key: "diy" as const, name: t.diy.name, what: t.diy.what, who: t.diy.who, charged: L.diyCharged }] : []),
  ];
}

/** "May 3, 2026" / "3 de mayo de 2026" */
export function auditDay(iso: string | null, locale: AuditLocale): string {
  return iso ? formatDate(iso.slice(0, 10), locale) : "—";
}

// ── The messages that carry the link ────────────────────────────────────
// Written by a person: the teammate copies the WhatsApp message and sends it
// from WhatsApp themselves, or the server emails it (only with the person's
// consent). Never SMS.

export interface AuditMessageInput {
  firstName: string | null;
  teammate: string;
  link: string;
}

export function auditEmailSubject(locale: AuditLocale): string {
  return locale === "es" ? `Tu auditoría de crédito de ${brand}` : `Your credit audit from ${brand}`;
}

export function auditEmailBody(locale: AuditLocale, input: AuditMessageInput): string {
  const name = input.firstName?.trim();
  return locale === "es"
    ? `${name ? `Hola ${name}` : "Hola"}:\n\nSoy ${input.teammate}, de ${brand}. Aquí está la auditoría del reporte de crédito que compartiste con nosotros:\n${input.link}\n\nMuestra lo que tiene hoy cada buró y las cuentas que quizá quieras revisar. Tú decides qué es inexacto. También puedes disputar errores con los burós de crédito por tu cuenta, sin costo.\n\nEl enlace vence en ${AUDIT_LINK_DAYS} días. Si tienes preguntas, responde a este correo.\n\n${input.teammate}\n${brand}`
    : `${name ? `Hi ${name}` : "Hi"},\n\nThis is ${input.teammate} from ${brand}. Here is the audit of the credit report you shared with us:\n${input.link}\n\nIt shows what each bureau lists today and the items you may want to review. You decide what is inaccurate. You can also dispute errors with the credit bureaus yourself, at no cost.\n\nThe link expires in ${AUDIT_LINK_DAYS} days. If you have questions, reply to this email.\n\n${input.teammate}\n${brand}`;
}

export function auditWhatsAppMessage(locale: AuditLocale, input: AuditMessageInput): string {
  const name = input.firstName?.trim();
  return locale === "es"
    ? `${name ? `Hola ${name}` : "Hola"}, soy ${input.teammate} de ${brand}. Te preparé la auditoría del reporte de crédito que nos mandaste: ${input.link}\n\nAhí ves lo que muestra cada buró y las cuentas que quizá quieras revisar. Tú decides qué es inexacto. El enlace vence en ${AUDIT_LINK_DAYS} días.`
    : `${name ? `Hi ${name}` : "Hi"}, this is ${input.teammate} from ${brand}. I prepared the audit of the credit report you sent us: ${input.link}\n\nIt shows what each bureau lists and the items you may want to review. You decide what is inaccurate. The link expires in ${AUDIT_LINK_DAYS} days.`;
}

/** wa.me link the teammate opens themselves, with the message filled in. Nothing is sent by the app. */
export function whatsappShareHref(phoneE164: string | null, message: string): string {
  const digits = (phoneE164 ?? "").replace(/\D/g, "");
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

/** Every fixed sentence of the audit and its messages, for the claim-rule tests. */
export function allLeadAuditCopy(locale: AuditLocale): string[] {
  const L = LEAD_AUDIT_TEXT[locale];
  const strings = Object.values(L).flatMap((v) => (typeof v === "string" ? [v] : []));
  const fns = [L.title("Rosa"), L.title(null), L.prepared("Carmen", "May 1"), L.prepared(null, "May 1"), L.reportDate("May 1"), L.accounts(3), L.negative(2), L.listedBy("Equifax")];
  const sampleView: Pick<LeadAuditView, "factors" | "locale" | "reportDate"> = {
    locale,
    reportDate: "2026-05-01",
    factors: {
      paymentHistory: { accounts: 9, withLate: 2 },
      utilization: { balance: 1200, limit: 4000, percent: 30 },
      age: { oldest: "2015-03", averageYears: 6 },
      inquiries: { hard24: 3 },
      collections: { collections: 2, chargeOffs: 1, publicRecords: 0 },
    },
  };
  const factors = factorLines(sampleView).flatMap((f) => [f.title, f.about, f.fact]);
  const packages = auditPackages(locale, true).flatMap((p) => [p.name, p.what, p.who, p.charged]);
  const message = { firstName: "Rosa", teammate: "Carmen", link: "https://credalti.com/auditoria/x" };
  return [...strings, ...fns, ...factors, ...packages, auditEmailSubject(locale), auditEmailBody(locale, message), auditWhatsAppMessage(locale, message)];
}
