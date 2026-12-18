import type { MailResult } from "../integrations/lob";

type Row = Record<string, unknown>;

/** Legacy test letters cannot count as work, even if they carried a provider ID. */
export function isTestMail(letter: Row): boolean {
  return letter.status !== "draft" && (letter.mail_provider === "simulated" ||
    (letter.mail_provider === "lob" && letter.mail_live !== true));
}

/** Pending replacement letters must not erase the original letter's return. */
export function pendingRemail(letter: Row): boolean {
  return !!letter.remail_of && (isTestMail(letter) || (letter.mail_provider === "lob" && !postedByLob(letter)));
}

/** Withhold the entire round if even one provider submission lacks evidence. */
export function unconfirmedProviderRounds(letters: readonly Row[]): Set<string> {
  return new Set(letters.filter((l) => isTestMail(l) ||
    (l.status !== "draft" && l.mail_provider === "lob" && !postedByLob(l))).map((l) => String(l.round_id)));
}

export function submittedToLob(result: MailResult): boolean {
  return result.provider === "lob" && result.status === "submitted" && /^ltr_\S+$/.test(result.externalId);
}

/** A rendering receipt, an estimate and a tracking number are not evidence of posting. */
export const POSTED_EVENTS = new Set([
  "mailed", "in_transit", "in_local_area", "processed_for_delivery",
  "pickup_available", "re_routed", "delivered", "returned_to_sender",
]);

/** Only a signed webhook can promote a new live submission. Old test keys also produced Lob ids. */
export function postedByLob(letter: Row): boolean {
  return letter.mail_live === true && letter.mail_provider === "lob" && /^ltr_\S+$/.test(String(letter.lob_id))
    && (letter.status === "mailed" || letter.status === "delivered") && !!letter.mailed_at;
}

export function postedByTeam(letter: Row, round: Row): boolean {
  if (round.mail_via === "client") return false;
  return postedByLob(letter) || (round.mail_via === "print" && !!round.sent_by && letter.mail_provider === "print"
    && (letter.status === "mailed" || letter.status === "delivered") && !!letter.mailed_at);
}
