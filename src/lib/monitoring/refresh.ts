import type { SupabaseClient } from "@supabase/supabase-js";
import { workMayStart } from "../agreement/gate";
import { loadAgreement } from "../agreement/server";
import { ReportImportError, validateReport } from "../domain/importReport";
import type { MonitoringAdapter } from "./index";

/** No internal id fallback. A live pull needs the right partner, account and current authority. */
export async function fetchClientReport(
  db: SupabaseClient,
  userId: string,
  adapter: MonitoringAdapter,
  dueAt?: string,
) {
  if (adapter.importReady !== true || adapter.key === "demo") throw new ReportImportError("provider_unavailable");
  const gate = workMayStart(await loadAgreement(db, userId), new Date());
  if (!gate.allowed) throw new ReportImportError(`agreement_${gate.code}`);
  const { data: sub, error } = await db
    .from("monitoring_subscriptions")
    .select("id, provider, external_id, status")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Could not verify the monitoring subscription.");
  const account = sub?.external_id?.trim();
  if (!account || sub?.provider !== adapter.key) throw new ReportImportError("provider_account_required");
  if (sub.status === "canceled" || sub.status === "past_due") throw new ReportImportError("subscription_inactive");
  const status = await adapter.getSubscriptionStatus(account);
  if (status === "canceled" || status === "past_due") {
    const { error } = await db.from("monitoring_subscriptions")
      .update({ status, updated_at: new Date().toISOString() }).eq("id", sub.id);
    if (error) throw new Error("Could not record the monitoring status.");
    throw new ReportImportError("subscription_inactive");
  }
  if (status !== "active") throw new ReportImportError("subscription_unverified");
  const raw = await adapter.fetchReport(account);
  const expected = { provider: adapter.key, dueAt };
  validateReport(raw, expected);
  return { raw, expected, status };
}
