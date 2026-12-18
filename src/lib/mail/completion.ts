import type { SupabaseClient } from "@supabase/supabase-js";
import { queueStatus } from "../autopilot/store";
import { nextRoundDue } from "../rounds/timing";
import { postedByLob } from "./evidence";

type Row = Record<string, unknown>;

/**
 * Called after all submissions, and after each verified tracking callback.
 * A partial batch stays a draft. The last confirmed original releases the
 * round. Duplicate callbacks and callbacks racing submission are harmless.
 */
export async function confirmMail(db: SupabaseClient, roundId: string): Promise<void> {
  const { data: round, error } = await db.from("attack_rounds").select("id, user_id, round_number, status, sent_by_name").eq("id", roundId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!round || round.status !== "approved") return;
  const { data, error: readError } = await db.from("letters")
    .select("id, status, mail_provider, mail_live, lob_id, mailed_at, delivered_at")
    .eq("round_id", roundId).eq("user_id", round.user_id).is("remail_of", null);
  if (readError) throw new Error(readError.message);
  const letters = (data ?? []) as Row[];
  if (!letters.length) return;
  const { data: request, error: requestError } = await db.from("mail_requests")
    .select("id, letter_ids").eq("round_id", roundId).eq("status", "requested").maybeSingle();
  if (requestError) throw new Error(requestError.message);
  const requested = request ? new Set<string>(request.letter_ids) : null;
  const batch = requested ? letters.filter((l) => requested.has(String(l.id))) : letters;
  if (requested && (batch.length !== requested.size || !batch.every(postedByLob))) return;
  const clientMailed = (l: Row) => l.mail_provider === "client" && l.status === "mailed" && !!l.mailed_at;
  const complete = letters.every((l) => postedByLob(l) || clientMailed(l));
  if (!complete && !requested) return;
  const userId = String(round.user_id);
  const roundNumber = Number(round.round_number);
  const now = new Date();
  // Do not backdate a charge from the date of submission. Use the time
  // posting was first confirmed for the whole batch.
  const at = now.toISOString();
  if (request) {
    const { error: closeError } = await db.from("mail_requests").update({ status: "mailed", mailed_at: at })
      .eq("id", request.id).eq("status", "requested");
    if (closeError) throw new Error(closeError.message);
  }
  const next = complete ? nextRoundDue({ mailedAt: at }, letters.map((l) => ({
    mailedAt: String(l.mailed_at), deliveredAt: typeof l.delivered_at === "string" ? l.delivered_at : null,
  }))) : null;
  const { data: changed, error: updateError } = await db.from("attack_rounds")
    .update(complete ? {
      status: "mailed", mailed_at: at, next_round_due_at: next!.dueAt,
      mail_via: letters.some(clientMailed) ? "client" : "mail",
    } : { status: "draft" })
    .eq("id", roundId).eq("status", "approved").select("id");
  if (updateError) throw new Error(updateError.message);
  if (!changed?.length) return;
  const letterCount = batch.length;
  const kind = request ? "diy_mailing_sent" : round.sent_by_name === "sistema" ? "round_sent_automatically" : "round_sent";
  await db.from("events").insert({ user_id: userId, kind, payload: { roundNumber, letterCount, via: "mail", by: round.sent_by_name, mailRequestId: request?.id ?? null } });
  await queueStatus(db, userId, { kind: "letters_mailed", roundNumber, letterCount }, now);
}
