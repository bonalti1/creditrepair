import { sameAccountKey, type DataCheck } from "../domain/checks";
import type { Bureau, ReportItem } from "../domain/types";
import type { Locale } from "../i18n/dictionaries";
import { formatDate, itemFacts, ITEM_FACT_LABELS, paymentCodeLabel } from "./itemDisplay";

/** Keep the quick view short, even when a history spans several years. */
export function reviewFacts(item: ReportItem, locale: Locale) {
  const facts = itemFacts(item, locale);
  if (item.category !== "tradeline") return { primary: facts, extra: [] };
  const l = ITEM_FACT_LABELS[locale];
  const keys: string[] = [l.accountNumber, l.balance, l.status, l.paymentStatus, l.pastDue, l.accountType, l.opened];
  const primary = facts.filter((f) => keys.includes(f.label))
    .sort((a, b) => keys.indexOf(a.label) - keys.indexOf(b.label)).slice(0, 4);
  return { primary, extra: facts.filter((f) => !primary.includes(f)) };
}

export function evidenceHint(item: ReportItem, checks: DataCheck[], locale: Locale): string {
  const es = locale === "es";
  switch (item.category) {
    case "personal_info":
      return es ? "Compara con tu identificación o comprobante de domicilio. Una dirección anterior puede ser válida."
        : "Check your ID or proof of address. A former address can still be accurate.";
    case "inquiry":
      return es ? "Compara el nombre y la fecha con tus solicitudes o correos de confirmación."
        : "Match the company and date to a credit application or confirmation email.";
    case "public_record":
      return es ? "Compara el tribunal, la fecha y el estado con tu documento judicial."
        : "Check the court, date and status against your court documents.";
  }
  if (checks.some((c) => c.kind === "ownership_mismatch" || c.kind === "account_type_mismatch"))
    return es ? "Verifica el tipo de cuenta y quién figura en el contrato original."
      : "Check the account type and names on your original agreement.";
  if (checks.some((c) => c.kind === "payment_history_mismatch"))
    return es ? "Los burós difieren sobre un pago. Compara los meses con tus recibos."
      : "The bureaus disagree on a payment. Check the months against your receipts.";
  if (checks.some((c) => c.kind === "possible_reaging"))
    return es ? "Verifica la fecha del primer atraso con tus estados de cuenta anteriores."
      : "Check the first late payment date against older statements.";
  return es ? "Compara el saldo y las fechas con el estado de cuenta del mismo mes."
    : "Check the balance and dates against a statement for the same month.";
}

export type Comparison = {
  bureaus: Bureau[];
  rows: { label: string; values: (string | null)[] }[];
};

/** Only facts already checked by dataChecks qualify. Never infer an amount or a payment from a gap. */
export function compareBureaus(item: ReportItem, items: ReportItem[], checks: DataCheck[], locale: Locale, scope: "item" | "account" = "item"): Comparison | null {
  const key = sameAccountKey(item);
  if (!key || item.category !== "tradeline") return null;
  const matches = items.filter((i) => sameAccountKey(i) === key);
  if (matches.length < 2 || new Set(matches.map((i) => i.bureau)).size !== matches.length) return null;
  const related = checks.filter((c) => c.bureaus.length > 1 && (
    scope === "item" ? c.items.includes(item.fingerprint) : matches.some((m) => c.items.includes(m.fingerprint))
  ));
  if (!related.length) return null;
  const l = ITEM_FACT_LABELS[locale];
  const labels: Record<string, string> = {
    balance: l.balance, pastDue: l.pastDue, creditLimit: l.creditLimit, highCredit: l.highCredit,
    status: l.status, paymentStatus: l.paymentStatus, openedAt: l.opened, lastPaymentAt: l.lastPayment,
    closedAt: l.closed, firstDelinquencyAt: l.firstDelinquency, accountType: l.accountType, ownership: l.ownership,
  };
  const facts = matches.map((m) => new Map(itemFacts(m, locale).map((f) => [f.label, f.value])));
  const rows: Comparison["rows"] = [];
  const add = (label: string, values: (string | null)[]) => {
    if (new Set(values.filter(Boolean)).size > 1) rows.push({ label, values });
  };
  for (const check of related) {
    const field = check.fields[0]!;
    const label = labels[field];
    if (label) {
      add(label, facts.map((f, i) => check.items.includes(matches[i]!.fingerprint) ? f.get(label) ?? null : null));
    } else if (field === "paymentHistory") {
      const histories = matches.map((m) => {
        const months = new Map<string, string>();
        if (Array.isArray(m.data.paymentHistory)) {
          for (const p of m.data.paymentHistory) {
            if (/^\d{4}-(0[1-9]|1[0-2])$/.test(p?.month) && typeof p.status === "string" && p.status.trim())
              months.set(p.month, paymentCodeLabel(p.status, locale));
          }
        }
        return months;
      });
      const months = new Set(histories.flatMap((h) => [...h.keys()]));
      for (const month of [...months].sort()) {
        add(formatDate(month, locale), histories.map((h) => h.get(month) ?? null));
      }
    }
  }
  if (!rows.length) return null;
  const dates = facts.map((f) => f.get(l.lastReported) ?? null);
  if (dates.some(Boolean)) rows.push({ label: l.lastReported, values: dates });
  return { bureaus: matches.map((m) => m.bureau), rows };
}

/** Group only accounts we can match. Two cards from the same bank can be unrelated. */
export function bureauGroups(items: ReportItem[]) {
  const groups = new Map<string, ReportItem[]>();
  for (const item of items) {
    if (item.category === "personal_info") continue;
    const key = sameAccountKey(item) ?? item.fingerprint;
    const group = groups.get(key) ?? [];
    group.push(item);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Deferred items stay unanswered and move to the back of this visit's queue. */
export function reviewQueue(items: ReportItem[], flags: Readonly<Record<string, unknown>>, deferred: string[]) {
  const pending = items.filter((i) => !flags[i.fingerprint]);
  if (!deferred.length) return pending;
  const order = new Map(deferred.map((fp, index) => [fp, index]));
  return pending.sort((a, b) => (order.get(a.fingerprint) ?? -1) - (order.get(b.fingerprint) ?? -1));
}
