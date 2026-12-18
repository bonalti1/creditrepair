import type { AdsSummary } from "../ads/report";
import type { LaunchReport } from "../launch/status";
import { followUp } from "../leads/followUp";
import type { Lead } from "../leads/types";

/** Count the same work that staff see in the priority filter, across all sources. */
export function followUpCounts(leads: readonly Lead[] | null, now: Date) {
  if (!leads) return null;
  const counts = { total: 0, handoffs: 0, unassigned: 0 };
  for (const lead of leads) {
    const task = followUp(lead, now);
    if (!task) continue;
    counts.total++;
    if (task.action === "handoff") counts.handoffs++;
    if (!lead.salesperson) counts.unassigned++;
  }
  return counts;
}

/** Meta sync runs multiple times a day. Don't present old totals as this week's results. */
export function adSnapshot(ads: AdsSummary | null | undefined, now: Date, demo: boolean) {
  if (!ads || (ads.sample && !demo)) return "unknown";
  if (!ads.sample) {
    if (!ads.connected) return "disconnected";
    if (!ads.syncedAt) return "unknown";
    if (ads.fresh === false) return "stale";
    const age = now.getTime() - Date.parse(ads.syncedAt);
    if (!Number.isFinite(age) || age < -60_000 || age > 86_400_000) return "stale";
  }
  if ([ads.spend7dCents, ads.leads7d, ads.signed7d, ads.payers7d].some(n => n == null || !Number.isSafeInteger(n) || n < 0)) return "unknown";
  if (ads.leads7d! < ads.signed7d! || ads.signed7d! < ads.payers7d!) return "unknown";
  return ads.sample ? "sample" : "current";
}

/** This reflects configuration only. Even a successful probe cannot establish delivery. */
export function configuration(report: LaunchReport | null, keys: readonly string[]) {
  if (!report || report.sample || keys.length === 0) return "unknown";
  const rows = keys.map((key) => report.items.find((i) => i.key === key));
  if (rows.some((i) => i?.state === "failing" || i?.state === "missing")) return "missing";
  return rows.every((i) => i?.state === "ready" && !i.waitingOn.length) ? "configured" : "unknown";
}
