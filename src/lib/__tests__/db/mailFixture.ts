import type { Harness } from "./pg";
import type { MailLetterParams, MailResult } from "../../integrations/lob";

/** Test transport. The submission alone must never move a case or enable a charge. */
export async function submittedLetter(params: MailLetterParams): Promise<MailResult> {
  return { provider: "lob", externalId: "ltr_" + params.idempotencyKey, status: "submitted", mailClass: params.mailClass ?? "first_class", trackingNumber: null, expectedDeliveryDate: null };
}

export async function confirmQueued(h: Harness, userId: string) {
  const { recordLobEvent, supabaseMailStore } = await import("../../mail/server");
  const letters = await h.sql<{ lob_id: string }>(`select lob_id from public.letters where user_id=$1 and status='queued' and mail_live`, [userId]);
  for (const letter of letters) {
    await recordLobEvent(supabaseMailStore(h.service), {
      eventId: "evt_" + letter.lob_id, eventType: "letter.mailed", letterId: letter.lob_id,
      at: new Date().toISOString(), trackingNumber: null, location: null, detail: null,
    });
  }
}

/** Synthetic historical records for tests of charges after an actual posting. */
export async function recordPosting(h: Harness, roundId: string) {
  await h.sql(`update public.letters set mail_provider='lob', mail_live=true, lob_id='ltr_'||id::text,
    mail_status='in_transit' where round_id=$1 and status in ('mailed','delivered') and mail_provider is distinct from 'client'`, [roundId]);
  await h.sql(`insert into public.mail_events (provider, provider_event_id, letter_id, user_id, event_type, kind, mail_status, occurred_at)
    select 'lob', 'evt_'||id::text, id, user_id, 'letter.mailed', 'mailed', 'in_transit', mailed_at
    from public.letters where round_id=$1 and mail_live`, [roundId]);
}
