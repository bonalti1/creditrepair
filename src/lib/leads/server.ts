import type { SupabaseClient } from "@supabase/supabase-js";
import { DEDUPE_DAYS, memberFromHint } from "../highlevel/match";
import type { GoalKey } from "../sales/invite";
import { loadTeam } from "../staff/server";
import type { LeadUtm } from "./source";

// A lead that arrives without a teammate typing it: from a HighLevel workflow
// (/api/webhooks/highlevel) or from a referral partner's portal
// (/api/partners/referrals). Both become a prospect (migration 0012/0017) the
// same way. Service role only; the caller has authenticated the sender.
//
//   - Someone we already have is updated, never duplicated (highlevel/match.ts).
//     Attribution is first-touch: the original source and partner stay; a
//     later touch is kept under source_detail.lastTouch.
//   - A salesperson is credited (prospects.salesperson): the one HighLevel
//     named, else the partner's, else the next salesperson in turn.
//   - With the team's round-robin on, a specialist is assigned too, as for a
//     person added by hand (/api/staff/clients).
//   - Every new or updated prospect leaves a line in team_audit.

export interface IncomingLead {
  source: "highlevel" | "partner";
  firstName: string;
  lastName: string;
  phone: string;
  email: string | null;
  state: string;
  goal: GoalKey;
  contactId: string | null;
  campaign: string | null;
  utm: LeadUtm | null;
  /** The Meta ad the form came from (its id, that a Facebook click id was there): the Ads Manager credits the lead to it (docs/ADS.md). */
  ad?: { adId?: string; fbclid?: true; via: "form" } | null;
  consentText: string;
  consentAt: string | null;
  /** What HighLevel says about the assigned user (handle, email or name). */
  salespersonHint: string | null;
  partner: { id: string; salesperson: string | null } | null;
}

export type LeadOutcome = {
  outcome: "created" | "updated" | "existing_client" | "waitlisted" | "identity_conflict";
  prospectId: string | null;
  salesperson: string | null;
  duplicate?: boolean;
};

export async function receiveLead(
  db: SupabaseClient,
  lead: IncomingLead,
  now: Date = new Date(),
  receipt?: { deliveryKey: string; dropped: string[]; waitlist: boolean },
): Promise<LeadOutcome> {
  const at = now.toISOString();
  const touch = { at, source: lead.source, ...(lead.campaign ? { campaign: lead.campaign } : {}), ...(lead.utm ? { utm: lead.utm } : {}), ...(lead.ad ? { ad: lead.ad } : {}) };
  const { salespersonHint, ...fields } = lead;
  const hint = salespersonHint && !receipt?.waitlist
    ? memberFromHint((await loadTeam(db)).state.members, salespersonHint)?.handle ?? null : null;
  // Migration 0057 checks identity, authorization of the owner and the
  // delivery receipt again under the same lock used by automatic routing.
  const { data, error } = await db.rpc("receive_incoming_lead", {
    p_input: JSON.stringify({ ...fields, ...receipt, hint, touch, at, dedupeDays: DEDUPE_DAYS }),
  });
  if (error || !data) throw new Error("Could not commit lead intake");
  return data as LeadOutcome;
}
