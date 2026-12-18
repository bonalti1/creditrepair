import type { SupabaseClient } from "@supabase/supabase-js";
import { loadStaffClients } from "../staff/load";
import { readPages } from "../staff/pages";
import { clientStageEvents, SYNC_LOOKBACK_DAYS, stageDedupeKey, MAX_ATTEMPTS, nextAttemptAt, postStage, stagePayload, type Sender, type StageEvent } from "./stages";

// The HighLevel stage sync, on the database (service role). Two steps, both
// safe to run again at any time:
//
//   queueStageEvents   derive each person's recent stage events from the
//                      records (stages.ts clientStageEvents) and add the new
//                      ones to integration_outbox. The unique dedupe_key makes
//                      "add" a no-op for an event already queued.
//   deliverOutbox      send what is due. Each event is first CLAIMED (attempts
//                      + 1, pushed out by a lease) with a conditional update,
//                      so two runs at the same moment never both send it; a
//                      success records sent_at and the event is never touched
//                      again; a failure is retried with backoff, then given up.

/** While one run is sending an event, other runs leave it alone this long. */
const LEASE_MS = 2 * 60_000;

type Row = Record<string, unknown>;

export async function queueStageEvents(db: SupabaseClient, now: Date, clients?: Awaited<ReturnType<typeof loadStaffClients>>): Promise<number> {
  const people = clients ?? (await loadStaffClients(db));
  const events: StageEvent[] = people.flatMap((client) => clientStageEvents(client, now));
  // An invitation confirmed in Control can precede any prospect or
  // account. Keep these in sync too, preferring known contact IDs above.
  if (!clients) {
    const since = new Date(now.getTime() - SYNC_LOOKBACK_DAYS * 86_400_000).toISOString();
    const invited = await readPages(db.from("leads").select("phone_e164, invited_at").gte("invited_at", since)
      .lte("invited_at", now.toISOString()).is("prospect_id", null), "leads");
    for (const row of invited) {
      const phone = String(row.phone_e164);
      if (/^\+1\d{10}$/.test(phone)) events.push({
        phone, stage: "invited", contactId: null, occurredAt: new Date(String(row.invited_at)).toISOString(),
        dedupeKey: stageDedupeKey(phone, "invited"),
      });
    }
  }
  // The database decides which rows are new, including overlapping jobs.
  // Small request bodies avoid a URL containing every client's phone.
  let added = 0;
  for (let i = 0; i < events.length; i += 100) {
    const { data, error } = await db.from("integration_outbox").upsert(
      events.slice(i, i + 100).map((e) => ({ dedupe_key: e.dedupeKey, stage: e.stage, payload: stagePayload(e), next_attempt_at: now.toISOString() })),
      { onConflict: "dedupe_key", ignoreDuplicates: true },
    ).select("id");
    if (error) throw new Error("Could not queue HighLevel stages");
    added += data?.length ?? 0;
  }
  return added;
}

export interface DeliveryReport {
  due: number;
  sent: number;
  failed: number;
  gaveUp: number;
  skipped: number;
}

export async function deliverOutbox(db: SupabaseClient, url: string, now: Date, send: Sender = postStage, limit = 50): Promise<DeliveryReport> {
  const report: DeliveryReport = { due: 0, sent: 0, failed: 0, gaveUp: 0, skipped: 0 };
  const { data, error } = await db
    .from("integration_outbox")
    .select("id, payload, attempts, next_attempt_at")
    .is("sent_at", null)
    .is("gave_up_at", null)
    .lte("next_attempt_at", now.toISOString())
    .order("next_attempt_at", { ascending: true })
    .limit(limit);
  if (error) throw new Error(`integration_outbox: ${error.message}`);
  const due = (data ?? []) as Row[];
  report.due = due.length;
  for (const row of due) {
    const attempts = Number(row.attempts) + 1;
    // Claim it: only the run whose update matches the attempts it read wins.
    const { data: claimed, error: claimError } = await db
      .from("integration_outbox")
      .update({ attempts, next_attempt_at: new Date(now.getTime() + LEASE_MS).toISOString() })
      .eq("id", row.id)
      .eq("attempts", row.attempts)
      .is("sent_at", null)
      .is("gave_up_at", null)
      .select("id");
    if (claimError) throw new Error("Could not claim HighLevel stage");
    if (!claimed || (claimed as Row[]).length !== 1) {
      report.skipped += 1;
      continue;
    }
    const result = await send(url, row.payload as Parameters<Sender>[1]).catch(() => ({ ok: false, error: "provider_error" }));
    const reason = (result.error ?? "failed").slice(0, 300);
    const patch = result.ok ? { sent_at: new Date().toISOString(), last_error: null }
      : attempts >= MAX_ATTEMPTS ? { gave_up_at: now.toISOString(), last_error: reason }
        : { next_attempt_at: nextAttemptAt(attempts, now).toISOString(), last_error: reason };
    // A lease may expire while a sender stalls. Only its current holder
    // can complete it, and no failed write is reported as delivered.
    const saved = await db.from("integration_outbox").update(patch)
      .eq("id", row.id).eq("attempts", attempts).is("sent_at", null).is("gave_up_at", null).select("id").maybeSingle();
    if (saved.error || !saved.data) throw new Error("Could not confirm HighLevel delivery status");
    if (result.ok) report.sent += 1;
    else if (attempts >= MAX_ATTEMPTS) report.gaveUp += 1;
    else report.failed += 1;
  }
  return report;
}
