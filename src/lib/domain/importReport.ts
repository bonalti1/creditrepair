import type { SupabaseClient } from "@supabase/supabase-js";
import { parseReport, type RawReport } from "./parser";
import { diffReports, diffSummary } from "./diff";
import { dedupePersonalInfo } from "./personalInfo";
import type { NormalizedReport } from "./types";
import { queueStatus } from "../autopilot/store";
import { isSampleReportSource, monitoringState, recordReportAsProof } from "../monitoring/subscription";

// Shared import pipeline (spec §4.1): store raw snapshot → upsert canonical
// items → diff against previous pull → mark deletions → queue a factual status
// message for the client (autopilot/status.ts).
// Called from the manual import route, the adapter pull route, and the round
// cron — one code path for all three.

export class ReportImportError extends Error {}

const BUREAUS = ["equifax", "experian", "transunion"] as const;
const SECTION = {
  tradeline: "tradelines",
  inquiry: "inquiries",
  public_record: "publicRecords",
  personal_info: "personalInfo",
} as const;

/** The JSON reader supplies defaults, so check the original document too. */
export function coversPreviousSections(previous: NormalizedReport, raw: RawReport): boolean {
  return previous.items.every((item) => Array.isArray(raw.bureaus[item.bureau]?.[SECTION[item.category]]));
}

export interface ProviderReport {
  provider: string;
  dueAt?: string;
}

/** Validate coverage before parser defaults turn missing arrays into evidence of removal. */
export function validateReport(raw: unknown, expected?: ProviderReport): NormalizedReport {
  let parsed: NormalizedReport;
  try {
    parsed = parseReport(raw);
  } catch {
    throw new ReportImportError("invalid_report");
  }
  const timestamp = Date.parse(parsed.pulledAt);
  if (isSampleReportSource(parsed.source)) throw new ReportImportError("sample_report");
  if (!Number.isFinite(timestamp) || timestamp > Date.now()) throw new ReportImportError("invalid_report_date");
  if (!parsed.items.length) throw new ReportImportError("empty_report");
  const { bureaus } = raw as RawReport;
  for (const bureau of BUREAUS) {
    const section = bureaus[bureau];
    if (!section && !expected) continue;
    if (!section || !parsed.items.some((item) => item.bureau === bureau) ||
        (expected && Object.values(SECTION).some((key) => !Array.isArray(section[key])))) {
      throw new ReportImportError("incomplete_report");
    }
  }
  if (expected) {
    if (parsed.source !== expected.provider) throw new ReportImportError("provider_mismatch");
    if (!monitoringState({ subscriptionStatus: null, lastPulledAt: parsed.pulledAt }).active ||
        (expected.dueAt && !(timestamp >= Date.parse(expected.dueAt)))) {
      throw new ReportImportError("stale_report");
    }
  }
  return parsed;
}

export interface ImportResult {
  pullId: string;
  itemCount: number;
  summary: { deletedCount: number; remainingNegative: number } | null;
}

export async function importReportForUser(
  db: SupabaseClient,
  userId: string,
  rawReport: unknown,
  expected?: ProviderReport,
): Promise<ImportResult> {
  // Checked before anything is read or written: a report that is not one is refused here.
  const incoming = validateReport(rawReport, expected);

  const { data: prevPull, error: prevError } = await db
    .from("report_pulls")
    .select("id, raw, source, reconciled")
    .eq("user_id", userId)
    .order("pulled_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (prevError) throw new Error("Could not verify the previous report.");
  // An untrusted snapshot already on file needs a person to reconcile it.
  // It must never silently become the baseline for results or billing.
  if (prevPull && (prevPull.reconciled !== true || isSampleReportSource(prevPull.source))) throw new ReportImportError("unverified_baseline");
  const previous = prevPull ? validateReport(prevPull.raw) : null;
  if (previous) {
    if (Date.parse(incoming.pulledAt) <= Date.parse(previous.pulledAt)) throw new ReportImportError("not_newer");
    if (!coversPreviousSections(previous, rawReport as RawReport)) throw new ReportImportError("incomplete_report");
  }

  // Repeated personal information keeps its original spelling and fingerprint.
  const deduped = dedupePersonalInfo(rawReport as RawReport, previous);
  const stored: unknown = deduped.skipped > 0 ? deduped.raw : rawReport;
  const normalized = parseReport(stored);
  if (new Set(normalized.items.map((item) => item.fingerprint)).size !== normalized.items.length) {
    throw new ReportImportError("duplicate_items");
  }
  const firstDiff = previous ? diffReports(previous, normalized) : null;
  // The Reports tab's counts for a report that came in by itself (a staff import writes its own, fuller one).
  const importSummary = {
    itemCount: normalized.items.length,
    removed: firstDiff?.deleted.length ?? 0,
    added: firstDiff?.added.length ?? 0,
    changed: firstDiff?.changed.length ?? 0,
    closedRound: null,
    skippedPersonalInfo: deduped.skipped,
  };

  const summary = firstDiff ? diffSummary(firstDiff) : null;
  const deletedFingerprints = firstDiff?.deleted.map((i) => i.fingerprint) ?? [];
  const { data: pullId, error: applyError } = await db.rpc("apply_report_snapshot", {
    p_user: userId,
    p_previous: prevPull?.id ?? null,
    p_snapshot: JSON.stringify({
      source: normalized.source, pulledAt: normalized.pulledAt, raw: stored, items: normalized.items,
      summary: importSummary, changes: summary, deleted: deletedFingerprints,
      changed: firstDiff?.changed.map((i) => i.fingerprint) ?? [],
    }),
  });
  if (applyError?.message === "report_baseline_changed") throw new ReportImportError("not_newer");
  if (applyError || typeof pullId !== "string") throw new Error("The report could not be saved as a complete record.");

  // A report after an earlier one: tell the client it arrived and, only as a
  // fact, how many of the items they disputed it no longer lists. Through the
  // autopilot's outbound log, so opt-out, quiet hours and the daily cap apply
  // (autopilot/status.ts). Never a score, never a promise.
  if (prevPull) {
    await queueStatus(db, userId, { kind: "report_changes", pullId, goneCount: await disputedGone(db, userId, deletedFingerprints) });
  }

  await recordReportAsProof(db, userId, normalized.source, normalized.pulledAt);

  return { pullId, itemCount: normalized.items.length, summary };
}

/** How many of these items the client had confirmed as inaccurate (attested): the ones they disputed. */
async function disputedGone(db: SupabaseClient, userId: string, fingerprints: string[]): Promise<number> {
  if (fingerprints.length === 0) return 0;
  const { data: items } = await db.from("report_items").select("id").eq("user_id", userId).in("fingerprint", fingerprints);
  const ids = ((items as Array<{ id: string }> | null) ?? []).map((i) => i.id);
  if (ids.length === 0) return 0;
  const { data: flags } = await db.from("item_flags").select("item_id").eq("user_id", userId).eq("attested", true).in("item_id", ids);
  return new Set(((flags as Array<{ item_id: string }> | null) ?? []).map((f) => f.item_id)).size;
}
