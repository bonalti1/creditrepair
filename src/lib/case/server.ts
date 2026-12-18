import type { SupabaseClient } from "@supabase/supabase-js";
import { loadAgreement } from "../agreement/server";
import type { ChargeStatus } from "../billing/types";
import { isSampleReportSource } from "../monitoring/subscription";
import { pendingRemail, unconfirmedProviderRounds } from "../mail/evidence";
import type { MailClass, MailStatus } from "../mail/types";
import type { CaseChargeFact, CaseDocumentFact, CaseFacts, CaseRoundFact } from "./timeline";

// "Mi caso" on the database: the signed-in client's case facts, read through
// the client's OWN connection (cookie-bound), so row level security shows them
// their rows and nobody else's ("own … read" policies, migrations 0001, 0003,
// 0006, 0010, 0011, 0013). Read-only: nothing here writes.
//
// Where each fact comes from:
//   agreement        service_agreements (the newest row)
//   documents        identity_documents.uploaded_at. "Checked" is not on
//                    record yet: the document check (src/lib/intake/, migration
//                    0016) adds it; until then checkedAt is null.
//   reportImports    report_pulls.pulled_at
//   review           report_items (active) and item_flags
//   rounds           attack_rounds (created_at, mailed_at, responded_at) and
//                    letters (mail_class, mail_status, mailed_at, delivered_at, returned_at)
//   charges          charges and refunds

type Row = Record<string, unknown>;

const iso = (v: unknown): string | null => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null);
const MAIL_CLASSES: readonly MailClass[] = ["first_class", "certified", "certified_return_receipt"];
const MAIL_STATUSES: readonly MailStatus[] = ["not_sent", "in_transit", "delivered", "returned", "undeliverable"];
const CHARGE_STATUSES: readonly ChargeStatus[] = ["pending", "succeeded", "failed", "refunded"];

function rows(result: { data: unknown; error: { message: string } | null }, table: string): Row[] {
  if (result.error) throw new Error(`${table}: ${result.error.message}`);
  return (result.data as Row[] | null) ?? [];
}

export async function loadClientCaseFacts(db: SupabaseClient, userId: string): Promise<CaseFacts> {
  const [agreement, docs, pulls, items, flags, rounds, letters, charges, refunds] = await Promise.all([
    loadAgreement(db, userId),
    db.from("identity_documents").select("kind, uploaded_at").eq("user_id", userId),
    db.from("report_pulls").select("pulled_at, reconciled, source").eq("user_id", userId).order("pulled_at", { ascending: false }).limit(60),
    db.from("report_items").select("id, deleted_detected_at").eq("user_id", userId).eq("status", "active"),
    db.from("item_flags").select("item_id, state, attested_at, created_at").eq("user_id", userId),
    db.from("attack_rounds").select("id, round_number, status, created_at, mailed_at, responded_at").eq("user_id", userId),
    db.from("letters").select("id, round_id, target_name, status, mail_class, mail_status, mail_live, mail_provider, lob_id, remail_of, mailed_at, delivered_at, returned_at").eq("user_id", userId),
    db.from("charges").select("id, round_number, amount_cents, status, work_date, charged_at, last_attempt_at, created_at").eq("user_id", userId),
    db.from("refunds").select("charge_id, created_at, completed_at").eq("user_id", userId),
  ]);

  const documents: CaseDocumentFact[] = rows(docs, "identity_documents")
    .filter((d) => d.kind === "government_id" || d.kind === "proof_of_address")
    .flatMap((d) => {
      const at = iso(d.uploaded_at);
      return at ? [{ kind: d.kind as CaseDocumentFact["kind"], receivedAt: at, checkedAt: null }] : [];
    });

  const active = new Map(rows(items, "report_items").map((i) => [String(i.id), iso(i.deleted_detected_at)]));
  const answers = rows(flags, "item_flags").filter((f) => {
    const removed = active.get(String(f.item_id));
    return removed !== undefined && (f.state === "correct" ||
      (f.state === "attested" && (!removed || Date.parse(String(f.attested_at)) > Date.parse(removed))));
  });
  const answeredAt = answers.map((f) => iso(f.attested_at) ?? iso(f.created_at)).filter((v): v is string => v !== null);
  const reviewed = answers.length;

  const letterRows = rows(letters, "letters").filter((l) => l.status !== "draft" && !pendingRemail(l));
  const unconfirmed = unconfirmedProviderRounds(letterRows);
  const replyAt = new Map<string, string>();
  if (letterRows.length) {
    const outcomes = await db.from("letter_items").select("letter_id, outcome_at, outcome, outcome_intake_id, outcome_reviewed_by")
      .in("letter_id", letterRows.map((l) => String(l.id)));
    for (const item of rows(outcomes, "letter_items")) {
      const at = iso(item.outcome_at);
      const id = String(item.letter_id);
      if (item.outcome_reviewed_by && item.outcome_intake_id && at && ["verified", "deleted", "corrected"].includes(String(item.outcome)) && at > (replyAt.get(id) ?? "")) replyAt.set(id, at);
    }
  }
  const roundRows = rows(rounds, "attack_rounds");
  const roundFacts: CaseRoundFact[] = roundRows.filter((r) => !unconfirmed.has(String(r.id))).map((r) => {
      const mailedAt = r.status === "mailed" || r.status === "complete" ? iso(r.mailed_at) : null;
      // A staff report import closes the review. It does not prove a bureau wrote back.
      return {
        number: Number(r.round_number),
        preparedAt: iso(r.created_at),
        mailedAt,
        letters: mailedAt
          ? letterRows
              .filter((l) => String(l.round_id) === String(r.id))
              .map((l) => ({
                recipient: String(l.target_name ?? ""),
                mailClass: MAIL_CLASSES.find((c) => c === l.mail_class) ?? "first_class",
                status: MAIL_STATUSES.find((s) => s === l.mail_status) ?? "in_transit",
                mailedAt: iso(l.mailed_at) ?? mailedAt,
                deliveredAt: iso(l.delivered_at),
                returnedAt: iso(l.returned_at),
              }))
          : [],
        answers: mailedAt ? letterRows.flatMap((l) => {
          const receivedAt = replyAt.get(String(l.id));
          return l.round_id === r.id && receivedAt && receivedAt >= (iso(l.mailed_at) ?? mailedAt)
            ? [{ from: String(l.target_name ?? "") || null, receivedAt }] : [];
        }) : [],
      };
    });

  const refundOf = new Map(rows(refunds, "refunds").map((r) => [String(r.charge_id), iso(r.completed_at) ?? iso(r.created_at)]));
  const chargeFacts: CaseChargeFact[] = rows(charges, "charges").flatMap((c) => {
    const at = iso(c.charged_at) ?? iso(c.last_attempt_at) ?? iso(c.created_at);
    if (!at) return [];
    return [
      {
        roundNumber: Number(c.round_number),
        amountCents: typeof c.amount_cents === "number" ? c.amount_cents : null,
        status: CHARGE_STATUSES.find((s) => s === c.status) ?? "pending",
        at,
        workDate: iso(c.work_date),
        refundedAt: refundOf.get(String(c.id)) ?? null,
      },
    ];
  });

  const reportRows = rows(pulls, "report_pulls");
  const latest = reportRows[0];
  return {
    agreement,
    documents,
    reportImports: reportRows.map((p) => iso(p.pulled_at)).filter((v): v is string => v !== null).reverse(),
    latestReconciledReportAt: latest?.reconciled === true && !isSampleReportSource(latest.source) ? iso(latest.pulled_at) : null,
    openRound: unconfirmed.size > 0 || roundRows.some((r) => r.status !== "complete" || !iso(r.mailed_at)),
    review: {
      total: active.size,
      reviewed,
      confirmed: answers.filter((f) => f.state === "attested").length,
      finishedAt: active.size > 0 && reviewed >= active.size && answeredAt.length ? answeredAt.sort().at(-1)! : null,
    },
    rounds: roundFacts,
    charges: chargeFacts,
  };
}
