import { endedAt } from "../staff/metrics";
import { graduated } from "../staff/stage";
import type { StaffClient } from "../staff/types";
import { isAdvertising } from "./categories";
import { activeExpenses } from "./expenses";
import type { ChargeFact } from "./facts";
import { buildLedger } from "./ledger";
import { addDaysToDay, dayOf } from "./periods";
import type { Bilingual, Expense } from "./types";

// Cohort acquisition metrics and company-wide cash contribution. Expenses
// are posted by company, so no ad or individual client inherits their cost.
const DAY_MS = 86_400_000;
const MONTH_DAYS = 30.44;
const SERVICE_COSTS = ["processing_fees", "payroll", "contractors", "postage", "credit_monitoring", "phone_whatsapp"];

export interface AdSpendSource {
  id: "expenses" | "meta_ads";
  /** Spend in cents between two calendar days, inclusive. */
  spendCents(from: string, to: string): number;
  serviceCosts?(from: string, to: string): Expense[];
}

export function expensesAdSpend(expenses: readonly Expense[]): AdSpendSource {
  const active = activeExpenses(expenses);
  const between = (from: string, to: string) => active.filter((e) => e.spentOn >= from && e.spentOn <= to);
  return {
    id: "expenses",
    spendCents: (from, to) => between(from, to).filter((e) => isAdvertising(e.category)).reduce((a, e) => a + e.amountCents, 0),
    serviceCosts: (from, to) => between(from, to).filter((e) => SERVICE_COSTS.includes(e.category)),
  };
}

export type Missing = Bilingual;

export interface Figure {
  value: number | null;
  missing: Missing | null;
}

const fig = (value: number | null, missing: Missing): Figure => (value === null || !Number.isFinite(value) ? { value: null, missing } : { value, missing: null });

export interface UnitEconomics {
  days: number;
  from: string;
  to: string;
  adSpendCents: number;
  leads: number;
  signed: number;
  /** Members of the same lead cohort with positive net payments. */
  paying: number;
  costPerLeadCents: Figure;
  costPerSignedCents: Figure;
  costPerPayerCents: Figure;
  leadToSigned: Figure;
  /** Company-wide cash for the selected calendar period, before advertising. */
  netCollectedCents: Figure;
  serviceCostsCents: Figure;
  contributionCents: Figure;
  contributionMargin: Figure;
  afterAdsCents: Figure;
  /** Historical net collections, before service costs. */
  revenuePerClientMonthCents: Figure;
  revenuePerClientCents: Figure;
  monthsActive: Figure;
  /** Separate graduations from cancellations / requests to stop. */
  graduated: number;
  monthlyChurn: Figure;
  lifetimeValueCents: Figure;
  paybackMonths: Figure;
}

const NO_SPEND: Missing = { en: "No data yet. Enter advertising expenses for these days.", es: "Sin datos todavía. Registra los gastos de publicidad de estos días." };
const NO_LEADS: Missing = { en: "No leads in this period.", es: "No hubo prospectos en este periodo." };
const NO_SIGNED: Missing = { en: "No retained signatures from these leads.", es: "Ninguna firma vigente entre estos prospectos." };
const NO_PAYING: Missing = { en: "No recorded payments.", es: "No hay pagos registrados." };
const NO_PAYER: Missing = { en: "No positive net payments from these leads.", es: "Sin pagos netos positivos de estos prospectos." };
const NO_BASE: Missing = { en: "No active agreements at the start.", es: "Sin acuerdos vigentes al inicio." };
const NO_MARGIN: Missing = { en: "Requires positive contribution per payer.", es: "Se necesita un margen positivo por cliente que paga." };
const NO_LIFETIME: Missing = { en: "No payer has finished service yet.", es: "Ningún cliente que pagó ha terminado el servicio." };

export function unitEconomics(clients: readonly StaffClient[], facts: readonly ChargeFact[], spend: AdSpendSource, now: Date, days = 90): UnitEconomics {
  // Count today once. Calendar arithmetic on the Texas date also works across DST.
  const to = dayOf(now);
  const from = addDaysToDay(to, 1 - days);
  const within = (iso: string | null | undefined) => !!iso && Date.parse(iso) <= now.getTime() && dayOf(iso) >= from;
  const adSpendCents = spend.spendCents(from, to);
  const cohort = clients.filter((c) => within(c.createdAt));
  const leads = cohort.length;
  const retained = cohort.filter((c) => c.agreementSignedAt && within(c.agreementSignedAt) && Date.parse(c.agreementSignedAt) >= Date.parse(c.createdAt) && !c.cancelledWithinWindow);
  const signed = retained.length;
  const byId = new Map(clients.map((c) => [c.id, c]));

  // The ledger excludes test money and nets confirmed refunds and lost disputes.
  const ledger = buildLedger(facts, []).filter((e) => e.clientId && e.amountCents !== 0 && Date.parse(e.at) <= now.getTime());
  const firstPaid = new Map<string, number>();
  const netByClient = new Map<string, number>();
  const afterSigning = new Map<string, number>();
  let net = 0;
  let cashRecorded = false;
  for (const e of ledger) {
    const id = e.clientId!;
    netByClient.set(id, (netByClient.get(id) ?? 0) + e.amountCents);
    if (e.kind === "payment") firstPaid.set(id, Math.min(firstPaid.get(id) ?? Infinity, Date.parse(e.at)));
    if (e.day < from) continue;
    cashRecorded = true;
    net += e.amountCents;
    const signature = byId.get(id)?.agreementSignedAt;
    if (signature && Date.parse(e.at) >= Date.parse(signature)) afterSigning.set(id, (afterSigning.get(id) ?? 0) + e.amountCents);
  }
  const paying = retained.filter((c) => (afterSigning.get(c.id) ?? 0) > 0).length;
  const historical = [...firstPaid.keys()];
  const totalNet = historical.reduce((a, id) => a + (netByClient.get(id) ?? 0), 0);
  let months = 0;
  let finishedMonths = 0;
  let finished = 0;
  let periodMonths = 0;
  for (const [id, first] of firstPaid) {
    const client = byId.get(id);
    const end = client && endedAt(client);
    const until = end ? Math.min(Date.parse(end), now.getTime()) : now.getTime();
    const duration = Math.max(1, (until - first) / DAY_MS / MONTH_DAYS);
    months += duration;
    if (end && Date.parse(end) <= now.getTime()) {
      finishedMonths += duration;
      finished++;
    }
    // Active payer-months in the period, including partial months. Use
    // calendar days so a payment this morning cannot yield infinite payback.
    const startDay = Math.max(Date.parse(from), Date.parse(dayOf(new Date(first))));
    const endDay = Date.parse(dayOf(new Date(until)));
    if (endDay >= startDay) periodMonths += (1 + (endDay - startDay) / DAY_MS) / MONTH_DAYS;
  }

  const activeAtStart = clients.filter((c) => {
    const end = endedAt(c);
    return c.agreementSignedAt && dayOf(c.agreementSignedAt) < from && (!end || dayOf(end) >= from);
  });
  const stopped = activeAtStart.filter((c) => !graduated(c) && within(endedAt(c))).length;
  const churn = activeAtStart.length === 0 ? null : (stopped / activeAtStart.length) * (30 / days);

  const costs = spend.serviceCosts?.(from, to) ?? [];
  const recorded = (category: Expense["category"]) => costs.some((e) => e.category === category);
  const mailed = clients.some((c) => c.rounds.some((r) => within(r.mailedAt)));
  const missing: Missing[] = [];
  if (!recorded("processing_fees")) missing.push({ en: "processing fees", es: "comisiones del procesador" });
  if (!recorded("payroll") && !recorded("contractors")) missing.push({ en: "labor", es: "mano de obra" });
  if (mailed && !recorded("postage")) missing.push({ en: "postage", es: "correo" });
  const needCosts = { en: `Record ${missing.map((m) => m.en).join(", ")}.`, es: `Registra ${missing.map((m) => m.es).join(", ")}.` };
  const serviceCosts = missing.length ? null : costs.reduce((a, e) => a + e.amountCents, 0);
  const contribution = cashRecorded && serviceCosts !== null ? net - serviceCosts : null;
  const gap = !cashRecorded ? NO_PAYING : needCosts;
  const cac = adSpendCents > 0 && paying > 0 ? adSpendCents / paying : null;
  const monthly = contribution !== null && periodMonths > 0 ? contribution / periodMonths : null;
  const costPer = (n: number, reason: Missing) => fig(adSpendCents > 0 && n > 0 ? Math.round(adSpendCents / n) : null, adSpendCents === 0 ? NO_SPEND : reason);

  return {
    days, from, to, adSpendCents, leads, signed, paying,
    costPerLeadCents: costPer(leads, NO_LEADS),
    costPerSignedCents: costPer(signed, NO_SIGNED),
    costPerPayerCents: costPer(paying, NO_PAYER),
    leadToSigned: fig(leads > 0 ? signed / leads : null, NO_LEADS),
    netCollectedCents: fig(cashRecorded ? net : null, NO_PAYING),
    serviceCostsCents: fig(serviceCosts, needCosts),
    contributionCents: fig(contribution, gap),
    contributionMargin: fig(contribution !== null && net > 0 ? contribution / net : null, contribution === null ? gap : { en: "No positive net collections.", es: "Sin cobros netos positivos." }),
    afterAdsCents: fig(contribution !== null && adSpendCents > 0 ? contribution - adSpendCents : null, contribution === null ? gap : NO_SPEND),
    revenuePerClientMonthCents: fig(months > 0 ? Math.round(totalNet / months) : null, NO_PAYING),
    revenuePerClientCents: fig(historical.length > 0 ? Math.round(totalNet / historical.length) : null, NO_PAYING),
    monthsActive: fig(historical.length > 0 ? Math.round(10 * months / historical.length) / 10 : null, NO_PAYING),
    graduated: clients.filter((c) => graduated(c) && within(c.graduation?.completedAt)).length,
    monthlyChurn: fig(churn, NO_BASE),
    lifetimeValueCents: fig(monthly !== null && finished > 0 ? Math.round(monthly * finishedMonths / finished) : null, contribution === null ? gap : finished === 0 ? NO_LIFETIME : NO_PAYING),
    paybackMonths: fig(cac !== null && monthly !== null && monthly > 0 ? Math.ceil(cac / monthly * 10) / 10 : null, !adSpendCents ? NO_SPEND : !paying ? NO_PAYER : contribution === null ? gap : NO_MARGIN),
  };
}
