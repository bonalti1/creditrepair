import { attributeLead, attributionIndex } from "./attribution";
import type { AdLead, AdsSnapshot } from "./types";
import { dayInZone, inWindow, type AdWindow } from "./window";

/** Only the server and the sample generator see the individual amounts. */
export interface AcquisitionRecord {
  lead: AdLead;
  firstPaidAt: string | null;
  netCents: number;
  awaiting: boolean;
  atRisk: boolean;
}

/**
 * First payments are events on the day they happened, even for older leads.
 * Payers, cash and acquisition cost follow leads acquired in the selected
 * dates through the observation date. Never divide spend by event counts.
 */
export function aggregateAcquisition(snapshot: AdsSnapshot, records: AcquisitionRecord[], window: AdWindow) {
  const index = attributionIndex(snapshot);
  const zone = snapshot.account?.timeZone ?? "America/Chicago";
  const { since, until } = window;
  const totals: NonNullable<AdsSnapshot["acquisition"]> = { since, until, firstPayments: 0, netCents: 0, awaiting: 0, byAd: {} };
  const leads: AdLead[] = [];
  for (const { lead, firstPaidAt, netCents, awaiting, atRisk } of records) {
    const a = attributeLead(lead, index);
    if (a.level === "none") continue;
    const arrived = inWindow(dayInZone(lead.createdAt, zone), window);
    if (arrived) leads.push(lead);
    if (a.level === "meta" || !lead.signedAt) continue;
    if (lead.paid && firstPaidAt && inWindow(dayInZone(firstPaidAt, zone), window)) totals.firstPayments++;
    if (!arrived) continue;
    totals.netCents += netCents;
    if (awaiting) totals.awaiting++;
    if (a.adId) {
      const row = totals.byAd[a.adId] ??= { netCents: 0, awaiting: 0, atRisk: false };
      row.netCents += netCents;
      if (awaiting) row.awaiting++;
      if (atRisk) row.atRisk = true;
    }
  }
  return { leads, totals };
}
