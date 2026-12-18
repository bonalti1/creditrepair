// Ad decisions are suggestions only. Meta results inform testing and spending
// limits. Only verified paying clients can earn an acquisition win. That
// criterion says nothing about profit. Keep NextPanel's rules in sync.

export const VERDICTS = ["winner", "good", "testing", "needs_data", "turn_off"] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface AdRules {
  /** Days with spend before an ad is judged. */
  testDays: number;
  /** Results before judging the cost of traffic. */
  testResults: number;
  /** Above this cost per result (after the test), turn it off. */
  okCostCents: number;
  /** Spent this much with no result at all: turn it off, test or not. */
  noResultCutCents: number;
  /** The cost per result is only judged after this much spend. */
  judgeAfterCents: number;
  /** Distinct signed clients with verified payments… */
  winPaid: number;
  /** …each costing at most this. */
  winPaidCostCents: number;
}

export const AD_RULES: AdRules = {
  testDays: 7,
  testResults: 10,
  okCostCents: 4_500,
  noResultCutCents: 15_000,
  judgeAfterCents: 5_000,
  winPaid: 2,
  winPaidCostCents: 30_000,
};

export interface VerdictInput {
  spendCents: number;
  /** Meta's results; null: Meta reported none we could read. */
  results: number | null;
  /** Leads Credalti attributed to the ad (verified in our own records). */
  leads: number;
  /** Of those, the ones who signed the service agreement. */
  signed: number;
  /** Signed clients with verified, unreversed payments. */
  payers?: number;
  /** Net Complete receipts to date, grouped by acquisition date. */
  netCents?: number;
  awaiting?: number;
  atRisk?: boolean;
  unavailable?: boolean;
  /** Days in the window on which the ad spent anything. */
  daysWithSpend: number;
}

export type VerdictReason =
  | { code: "no_spend" }
  | { code: "unavailable" | "awaiting" | "at_risk" | "cash_gap" | "unverified" }
  | { code: "payer_expensive"; costCents: number; limitCents: number }
  | { code: "no_result_spent"; spentCents: number; limitCents: number }
  | { code: "testing_days"; day: number; of: number }
  | { code: "too_expensive"; costCents: number; limitCents: number }
  | { code: "testing_results"; have: number; need: number }
  | { code: "paid_winner"; payers: number; costCents: number; limitCents: number }
  | { code: "no_signed" }
  | { code: "ok"; costCents: number; limitCents: number };

export interface VerdictResult {
  verdict: Verdict;
  /** Which count the cost per result was measured on. */
  basis: "meta" | "credalti" | "payments";
  /** The denominator used for the recommendation, including payers. */
  results: number;
  /** Cents per result; null with no result. */
  costPerResultCents: number | null;
  reason: VerdictReason;
}

const per = (cents: number, n: number): number | null => (n > 0 ? Math.round(cents / n) : null);

export function adVerdict(input: VerdictInput, rules: AdRules = AD_RULES): VerdictResult {
  // Meta's count when it has one; Credalti's verified leads when Meta has none (or counted none while we have leads).
  const basis = input.results !== null && (input.results > 0 || input.leads === 0) ? "meta" : "credalti";
  const results = basis === "meta" ? input.results! : input.leads;
  const cost = per(input.spendCents, results);
  const out = (verdict: Verdict, reason: VerdictReason): VerdictResult => ({ verdict, basis, results, costPerResultCents: cost, reason });

  if (input.unavailable) return out("needs_data", { code: "unavailable" });
  if (input.spendCents <= 0) return out("needs_data", { code: "no_spend" });
  if (results === 0 && input.leads === 0 && input.spendCents >= rules.noResultCutCents) {
    return out("turn_off", { code: "no_result_spent", spentCents: input.spendCents, limitCents: rules.noResultCutCents });
  }
  if (input.daysWithSpend < rules.testDays) return out("testing", { code: "testing_days", day: input.daysWithSpend, of: rules.testDays });
  const payers = Math.min(input.payers ?? 0, input.signed, input.leads);
  const paid = (verdict: Verdict, reason: VerdictReason): VerdictResult => ({
    verdict, basis: "payments", results: payers, costPerResultCents: per(input.spendCents, payers), reason,
  });
  if (input.atRisk) return paid("needs_data", { code: "at_risk" });
  const covered = input.netCents !== undefined && input.netCents >= input.spendCents;
  if (payers >= rules.winPaid && input.spendCents <= rules.winPaidCostCents * payers && covered) {
    return paid("winner", { code: "paid_winner", payers, costCents: Math.round(input.spendCents / payers), limitCents: rules.winPaidCostCents });
  }
  if ((input.awaiting ?? 0) > 0) return paid("testing", { code: "awaiting" });
  if (payers > 0) {
    // Once money moved, evaluate acquisition on payers, never on cheap clicks.
    if (input.spendCents > rules.winPaidCostCents * payers) {
      return paid("turn_off", { code: "payer_expensive", costCents: Math.round(input.spendCents / payers), limitCents: rules.winPaidCostCents });
    }
    if (input.netCents === undefined) return paid("needs_data", { code: "unverified" });
    if (!covered) return paid("needs_data", { code: "cash_gap" });
    return paid("good", { code: "ok", costCents: Math.round(input.spendCents / payers), limitCents: rules.winPaidCostCents });
  }
  if (input.spendCents > results * rules.okCostCents && input.spendCents >= rules.judgeAfterCents) {
    if (cost === null) return out("turn_off", { code: "no_result_spent", spentCents: input.spendCents, limitCents: rules.judgeAfterCents });
    return out("turn_off", { code: "too_expensive", costCents: cost, limitCents: rules.okCostCents });
  }
  if (results < rules.testResults) return out("testing", { code: "testing_results", have: results, need: rules.testResults });
  if (input.signed === 0) return out("needs_data", { code: "no_signed" });
  return paid("needs_data", { code: "unverified" });
}

/** The order ads are listed in: winners first, then looking good, testing, needs data, turn off. */
export const VERDICT_RANK: Record<Verdict, number> = { winner: 0, good: 1, testing: 2, needs_data: 3, turn_off: 4 };
