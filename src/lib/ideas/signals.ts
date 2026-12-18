import { adSnapshot } from "../control/acquisition";
import type { AdsSummary } from "../ads/report";
import type { ContentSummary } from "../control/content";
import type { SeoSummary } from "../control/marketing";
import type { SearchTotals } from "../seo/types";
import { leadQuality } from "../leads/metrics";
import type { Lead } from "../leads/types";
import type { StaffLocale } from "../staff/i18n/locale";
import { businessMetrics } from "../staff/metrics";
import type { StaffClient } from "../staff/types";
import type { BasedOn } from "./types";

// The numbers an idea is about, and the numbers Alti reads before proposing
// experiments. Every one is computed by code the console already has (the
// business dashboard's businessMetrics, the lead inbox's leadQuality, the
// Overview's content summary), from the same records; nothing here is a
// number of its own, and nothing carries a client's or a teammate's name: only
// aggregates leave this file.
//
// EXTENSION POINT. Departments built later (Ads and SEO are in; …) add one entry to
// SIGNAL_SOURCES with their metrics, their labels in both languages and a
// `collect` that reads their own summary from `input.extra[<their id>]`. The
// metric picker, the proposals and the checks pick them up from there; no
// other file changes. A source whose data is missing returns its metrics with
// value null ("No data yet"), never a 0.

export type SignalUnit = "count" | "percent" | "cents" | "minutes" | "days" | "ratio";
export type SignalWindow = "30d" | "7d" | "now";
export type Better = "up" | "down";

export interface MetricDef {
  unit: SignalUnit;
  window: SignalWindow;
  /** Which way is better, so a proposal names the direction it expects. */
  better: Better;
}

export interface Signal {
  key: string;
  source: string;
  value: number | null;
  unit: SignalUnit;
  window: SignalWindow;
  /** The value in plain, language-neutral form ("12%", "$1,234", "35 min"), or "no data". */
  display: string;
}

export interface SignalInput {
  /** The clients the reader may see (an administrator: all). Null when they could not be read. */
  clients: readonly StaffClient[] | null;
  leads: readonly Lead[] | null;
  content: ContentSummary | null;
  now: Date;
  /** What later departments put here for their own source, under its id. */
  extra?: Record<string, unknown>;
}

export interface SignalSource {
  id: string;
  metrics: Record<string, MetricDef>;
  labels: Record<StaffLocale, Record<string, string>>;
  collect(input: SignalInput): Partial<Record<string, number | null>>;
}

const DAY = 24 * 60 * 60 * 1000;

const BUSINESS: SignalSource = {
  id: "business",
  metrics: {
    leads_new: { unit: "count", window: "30d", better: "up" },
    signed: { unit: "count", window: "30d", better: "up" },
    conversion: { unit: "percent", window: "30d", better: "up" },
    cancelled: { unit: "count", window: "30d", better: "down" },
    churn: { unit: "percent", window: "30d", better: "down" },
    active_clients: { unit: "count", window: "now", better: "up" },
    days_to_first_round: { unit: "days", window: "30d", better: "down" },
    rounds_mailed: { unit: "count", window: "30d", better: "up" },
    rounds_overdue: { unit: "count", window: "now", better: "down" },
    human_minutes_per_active: { unit: "minutes", window: "30d", better: "down" },
    net_charged: { unit: "cents", window: "30d", better: "up" },
    failed_payments: { unit: "count", window: "30d", better: "down" },
    recovered_payments: { unit: "count", window: "30d", better: "up" },
    chargeback_rate: { unit: "percent", window: "30d", better: "down" },
    ach_share: { unit: "percent", window: "30d", better: "up" },
  },
  labels: {
    en: {
      leads_new: "New leads",
      signed: "Clients who signed",
      conversion: "Leads who signed",
      cancelled: "Cancellations",
      churn: "Churn",
      active_clients: "Active clients",
      days_to_first_round: "Days from signing to the first round",
      rounds_mailed: "Rounds mailed",
      rounds_overdue: "Rounds behind schedule",
      human_minutes_per_active: "A person's minutes per active client",
      net_charged: "Net charged",
      failed_payments: "Failed payments",
      recovered_payments: "Payments recovered",
      chargeback_rate: "Chargeback rate",
      ach_share: "Share paid by bank debit (ACH)",
    },
    es: {
      leads_new: "Prospectos nuevos",
      signed: "Clientes que firmaron",
      conversion: "Prospectos que firmaron",
      cancelled: "Cancelaciones",
      churn: "Bajas",
      active_clients: "Clientes activos",
      days_to_first_round: "Días de la firma a la primera ronda",
      rounds_mailed: "Rondas enviadas",
      rounds_overdue: "Rondas atrasadas",
      human_minutes_per_active: "Minutos de una persona por cliente activo",
      net_charged: "Neto cobrado",
      failed_payments: "Pagos fallidos",
      recovered_payments: "Pagos recuperados",
      chargeback_rate: "Tasa de contracargos",
      ach_share: "Parte pagada por débito bancario (ACH)",
    },
  },
  collect({ clients, now }) {
    if (!clients) return {};
    const m = businessMetrics([...clients], [], "30d", now);
    return {
      leads_new: m.clients.newLeads,
      signed: m.clients.signed,
      conversion: m.clients.conversion,
      cancelled: m.clients.cancelled,
      churn: m.clients.churn,
      active_clients: m.clients.active,
      days_to_first_round: m.work.daysToFirstRound,
      rounds_mailed: m.work.roundsMailed,
      rounds_overdue: m.work.roundsOverdue,
      human_minutes_per_active: m.work.humanMinutesPerActive,
      net_charged: m.money.netCents,
      failed_payments: m.money.failedCount,
      recovered_payments: m.money.recoveredCount,
      chargeback_rate: m.money.chargebackRate,
      ach_share: m.money.achShare,
    };
  },
};

const LEADS: SignalSource = {
  id: "leads",
  metrics: {
    leads_week: { unit: "count", window: "7d", better: "up" },
    lead_first_reply: { unit: "minutes", window: "30d", better: "down" },
    lead_contacted_rate: { unit: "percent", window: "30d", better: "up" },
    lead_invited_rate: { unit: "percent", window: "30d", better: "up" },
    lead_signed_rate: { unit: "percent", window: "30d", better: "up" },
    partner_referrals_week: { unit: "count", window: "7d", better: "up" },
  },
  labels: {
    en: {
      leads_week: "Leads this week",
      lead_first_reply: "Time to a person's first reply (median)",
      lead_contacted_rate: "Leads contacted",
      lead_invited_rate: "Leads invited",
      lead_signed_rate: "Leads signed (lead inbox)",
      partner_referrals_week: "Partner referrals this week",
    },
    es: {
      leads_week: "Prospectos esta semana",
      lead_first_reply: "Tiempo a la primera respuesta de una persona (mediana)",
      lead_contacted_rate: "Prospectos contactados",
      lead_invited_rate: "Prospectos invitados",
      lead_signed_rate: "Prospectos que firmaron (bandeja)",
      partner_referrals_week: "Referidos de socios esta semana",
    },
  },
  collect({ leads, now }) {
    if (!leads) return {};
    const q = leadQuality(leads, now);
    const weekAgo = now.getTime() - 7 * DAY;
    return {
      leads_week: q.week.total,
      lead_first_reply: q.medianFirstReplyMinutes,
      lead_contacted_rate: q.contacted.value,
      lead_invited_rate: q.invited.value,
      lead_signed_rate: q.signed.value,
      partner_referrals_week: leads.filter((l) => (l.source === "partner" || l.firstTouch?.partnerId) && Date.parse(l.createdAt) >= weekAgo).length,
    };
  },
};

const CONTENT: SignalSource = {
  id: "content",
  metrics: {
    content_posted_week: { unit: "count", window: "7d", better: "up" },
    content_scheduled_week: { unit: "count", window: "7d", better: "up" },
    content_waiting_review: { unit: "count", window: "now", better: "down" },
    content_failed: { unit: "count", window: "now", better: "down" },
  },
  labels: {
    en: {
      content_posted_week: "Posts made this week",
      content_scheduled_week: "Posts scheduled this week",
      content_waiting_review: "Pieces waiting for review",
      content_failed: "Posts that failed",
    },
    es: {
      content_posted_week: "Publicaciones hechas esta semana",
      content_scheduled_week: "Publicaciones programadas esta semana",
      content_waiting_review: "Piezas esperando revisión",
      content_failed: "Publicaciones que fallaron",
    },
  },
  collect({ content }) {
    if (!content) return {};
    return {
      content_posted_week: content.postedThisWeek,
      content_scheduled_week: content.scheduledThisWeek,
      content_waiting_review: content.review.length,
      content_failed: content.failed.length,
    };
  },
};

/**
 * The Ads Manager's last 7 days (src/lib/ads/report.ts adsSummary), what the
 * Overview's Ads card shows. The server puts it in `input.extra.ads`
 * (ideas/server.ts loadSignals); a sample (the demo) or an account Meta has
 * not been connected to counts as no data, never as numbers.
 */
export const ADS_SIGNAL_ID = "ads";
export type AdsSignalInput = AdsSummary;

const ADS: SignalSource = {
  id: ADS_SIGNAL_ID,
  metrics: {
    ads_leads_week: { unit: "count", window: "7d", better: "up" },
    ads_signed_week: { unit: "count", window: "7d", better: "up" },
    ads_cost_per_lead: { unit: "cents", window: "7d", better: "down" },
    ads_signed_rate: { unit: "percent", window: "7d", better: "up" },
    ads_first_payments: { unit: "count", window: "7d", better: "up" },
    ads_to_turn_off: { unit: "count", window: "now", better: "down" },
  },
  labels: {
    en: {
      ads_leads_week: "Leads from ads this week",
      ads_signed_week: "Clients who signed from ads this week",
      ads_cost_per_lead: "Cost per lead from ads (Credalti's count)",
      ads_signed_rate: "Ad leads who signed",
      ads_first_payments: "First Complete payments this week from paid Meta leads of any age",
      ads_to_turn_off: "Ads to turn off that still spend",
    },
    es: {
      ads_leads_week: "Prospectos de anuncios esta semana",
      ads_signed_week: "Clientes de anuncios que firmaron esta semana",
      ads_cost_per_lead: "Costo por prospecto de anuncios (cuenta de Credalti)",
      ads_signed_rate: "Prospectos de anuncios que firmaron",
      ads_first_payments: "Primeros pagos de Complete esta semana de prospectos de anuncios de Meta de cualquier fecha",
      ads_to_turn_off: "Anuncios por apagar que siguen gastando",
    },
  },
  collect({ extra, now }) {
    const ads = extra?.[ADS_SIGNAL_ID] as AdsSignalInput | null | undefined;
    if (!ads || adSnapshot(ads, now, false) !== "current") return {};
    const leads = ads.leads7d;
    return {
      ads_leads_week: leads,
      ads_signed_week: ads.signed7d,
      ads_cost_per_lead: ads.costPerLead7dCents,
      ads_signed_rate: leads && ads.signed7d !== null ? ads.signed7d / leads : null,
      ads_first_payments: ads.firstPayments7d ?? null,
      ads_to_turn_off: ads.turnOff,
    };
  },
};

/**
 * SEO: Google Search Console's last 28 days (seo/search.ts grandTotal), the
 * guides on the website and the site check (control/marketing.ts
 * seoSummary). The server puts them in `input.extra.seo`; Search Console not
 * connected, or no site check run yet, is no data for those numbers.
 */
export const SEO_SIGNAL_ID = "seo";
export interface SeoSignalInput {
  /** Search Console's totals for the last 28 days; null when it is not connected. */
  search: SearchTotals | null;
  summary: SeoSummary | null;
}

const SEO: SignalSource = {
  id: SEO_SIGNAL_ID,
  metrics: {
    seo_clicks_28d: { unit: "count", window: "30d", better: "up" },
    seo_impressions_28d: { unit: "count", window: "30d", better: "up" },
    seo_ctr_28d: { unit: "percent", window: "30d", better: "up" },
    seo_position_28d: { unit: "count", window: "30d", better: "down" },
    seo_guides_published: { unit: "count", window: "now", better: "up" },
    seo_checks_to_fix: { unit: "count", window: "now", better: "down" },
  },
  labels: {
    en: {
      seo_clicks_28d: "Clicks from Google search, 28 days",
      seo_impressions_28d: "Times shown in Google search, 28 days",
      seo_ctr_28d: "Share of searches that clicked, 28 days",
      seo_position_28d: "Average position in Google search, 28 days",
      seo_guides_published: "Guides on the website",
      seo_checks_to_fix: "Site checks to fix",
    },
    es: {
      seo_clicks_28d: "Clics desde Google, 28 días",
      seo_impressions_28d: "Veces que salió en Google, 28 días",
      seo_ctr_28d: "Parte de las búsquedas que hicieron clic, 28 días",
      seo_position_28d: "Posición promedio en Google, 28 días",
      seo_guides_published: "Guías en el sitio web",
      seo_checks_to_fix: "Revisiones del sitio por corregir",
    },
  },
  collect({ extra }) {
    const seo = extra?.[SEO_SIGNAL_ID] as SeoSignalInput | null | undefined;
    if (!seo) return {};
    const search = seo.search;
    const hasSearch = search !== null && search.impressions > 0;
    return {
      seo_clicks_28d: search ? search.clicks : null,
      seo_impressions_28d: search ? search.impressions : null,
      seo_ctr_28d: hasSearch ? search.ctr : null,
      seo_position_28d: hasSearch ? search.position : null,
      seo_guides_published: seo.summary ? seo.summary.published : null,
      seo_checks_to_fix: seo.summary?.checked ? seo.summary.toFix : null,
    };
  },
};

/**
 * Webinars and the campaign scorecard (src/lib/webinars, docs/WEBINARS.md):
 * the last 30 days of classes (registered, attendance, the keyword leads and
 * who signed) and the newest campaign's CAC and client value. The server
 * fills `input.extra.webinars` (webinars/server.ts loadWebinarsSignal); a
 * CAC below the scorecard's threshold ("Not enough data yet") is no data.
 */
export const WEBINARS_SIGNAL_ID = "webinars";
export interface WebinarsSignalInput {
  registered30d: number;
  /** Registrants of the classes that ENDED in the last 30 days, and how many of them attended. */
  endedRegistered30d: number;
  endedAttended30d: number;
  keywordLeads30d: number;
  signed30d: number;
  /** The newest campaign with a scorecard, or null when there is none. */
  campaign: { cacBlendedCents: number | null; cacAdsCents: number | null; valuePerClientCents: number | null; valueOverCac: number | null; upgrades: number } | null;
}

const WEBINARS: SignalSource = {
  id: WEBINARS_SIGNAL_ID,
  metrics: {
    webinar_registered_30d: { unit: "count", window: "30d", better: "up" },
    webinar_attendance_rate: { unit: "percent", window: "30d", better: "up" },
    webinar_keyword_leads_30d: { unit: "count", window: "30d", better: "up" },
    webinar_signed_30d: { unit: "count", window: "30d", better: "up" },
    campaign_cac_blended: { unit: "cents", window: "now", better: "down" },
    campaign_cac_ads: { unit: "cents", window: "now", better: "down" },
    campaign_value_per_client: { unit: "cents", window: "now", better: "up" },
    campaign_value_over_cac: { unit: "ratio", window: "now", better: "up" },
    campaign_diy_upgrades: { unit: "count", window: "now", better: "up" },
  },
  labels: {
    en: {
      webinar_registered_30d: "Webinar registrations, 30 days",
      webinar_attendance_rate: "Registrants who attended (classes that ended)",
      webinar_keyword_leads_30d: "Keyword leads from webinars, 30 days",
      webinar_signed_30d: "Clients who signed from webinars, 30 days",
      campaign_cac_blended: "Cost per client, blended (newest campaign)",
      campaign_cac_ads: "Cost per client, ads only (newest campaign)",
      campaign_value_per_client: "Value per client so far (newest campaign)",
      campaign_value_over_cac: "Client value ÷ cost per client (newest campaign)",
      campaign_diy_upgrades: "DIY → Complete upgrades (newest campaign)",
    },
    es: {
      webinar_registered_30d: "Registros a webinars, 30 días",
      webinar_attendance_rate: "Registrados que asistieron (clases ya terminadas)",
      webinar_keyword_leads_30d: "Prospectos con la palabra clave de webinars, 30 días",
      webinar_signed_30d: "Clientes de webinars que firmaron, 30 días",
      campaign_cac_blended: "Costo por cliente, combinado (campaña más nueva)",
      campaign_cac_ads: "Costo por cliente, solo anuncios (campaña más nueva)",
      campaign_value_per_client: "Valor por cliente hasta hoy (campaña más nueva)",
      campaign_value_over_cac: "Valor del cliente ÷ costo por cliente (campaña más nueva)",
      campaign_diy_upgrades: "Cambios de DIY a Complete (campaña más nueva)",
    },
  },
  collect({ extra }) {
    const w = extra?.[WEBINARS_SIGNAL_ID] as WebinarsSignalInput | null | undefined;
    if (!w) return {};
    return {
      webinar_registered_30d: w.registered30d,
      webinar_attendance_rate: w.endedRegistered30d > 0 ? w.endedAttended30d / w.endedRegistered30d : null,
      webinar_keyword_leads_30d: w.keywordLeads30d,
      webinar_signed_30d: w.signed30d,
      campaign_cac_blended: w.campaign?.cacBlendedCents ?? null,
      campaign_cac_ads: w.campaign?.cacAdsCents ?? null,
      campaign_value_per_client: w.campaign?.valuePerClientCents ?? null,
      campaign_value_over_cac: w.campaign?.valueOverCac ?? null,
      campaign_diy_upgrades: w.campaign ? w.campaign.upgrades : null,
    };
  },
};

/** Every source of numbers, in the order the screen lists them. Later departments add theirs here. */
export const SIGNAL_SOURCES: readonly SignalSource[] = [BUSINESS, LEADS, CONTENT, ADS, SEO, WEBINARS];

/** "Other": an idea about something the console does not count yet. */
export const OTHER_METRIC = "other";

/** Every metric an idea may name, with its unit and direction. */
export const IDEA_METRICS: Record<string, MetricDef & { source: string }> = Object.fromEntries(
  SIGNAL_SOURCES.flatMap((s) => Object.entries(s.metrics).map(([key, def]) => [key, { ...def, source: s.id }])),
);

/** The metrics' names, in both languages (the staff language test walks this table). */
export const IDEA_METRIC_LABELS: Record<StaffLocale, Record<string, string>> = {
  en: { ...Object.assign({}, ...SIGNAL_SOURCES.map((s) => s.labels.en)), [OTHER_METRIC]: "Something not counted yet" },
  es: { ...Object.assign({}, ...SIGNAL_SOURCES.map((s) => s.labels.es)), [OTHER_METRIC]: "Algo que todavía no se cuenta" },
};

export function isIdeaMetric(key: string): boolean {
  return key === OTHER_METRIC || Object.hasOwn(IDEA_METRICS, key);
}

export function metricLabel(key: string, locale: StaffLocale): string {
  return IDEA_METRIC_LABELS[locale][key] ?? key;
}

/** A value in plain form: "12%", "$1,234", "35 min", "4.5 days"; "no data" when there is none. */
export function formatSignal(value: number | null, unit: SignalUnit, locale: StaffLocale = "en"): string {
  if (value === null || !Number.isFinite(value)) return locale === "es" ? "sin datos" : "no data";
  switch (unit) {
    case "percent":
      return `${Math.round(value * 100)}%`;
    case "cents":
      return `$${Math.round(value / 100).toLocaleString("en-US")}`;
    case "minutes":
      return `${Math.round(value)} min`;
    case "days":
      return locale === "es" ? `${value.toFixed(1)} días` : `${value.toFixed(1)} days`;
    case "ratio":
      return `${value.toFixed(1)}×`;
    default:
      return String(Math.round(value));
  }
}

/** Every signal every source can read now. A source that throws gives its metrics as "no data". */
export function collectSignals(input: SignalInput, sources: readonly SignalSource[] = SIGNAL_SOURCES): Signal[] {
  const out: Signal[] = [];
  for (const source of sources) {
    let values: Partial<Record<string, number | null>> = {};
    try {
      values = source.collect(input);
    } catch {
      values = {};
    }
    for (const [key, def] of Object.entries(source.metrics)) {
      const raw = values[key];
      const value = typeof raw === "number" && Number.isFinite(raw) ? raw : null;
      out.push({ key, source: source.id, value, unit: def.unit, window: def.window, display: formatSignal(value, def.unit) });
    }
  }
  return out;
}

/** The numbers a proposal cites, filled in from the snapshot (never from what the model wrote). */
export function basedOnFrom(keys: readonly string[], signals: readonly Signal[]): BasedOn[] {
  const byKey = new Map(signals.map((s) => [s.key, s]));
  return [...new Set(keys)].flatMap((key) => {
    const s = byKey.get(key);
    return s && s.value !== null ? [{ key, value: s.value, unit: s.unit, display: s.display }] : [];
  });
}
