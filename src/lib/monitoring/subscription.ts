import type { SupabaseClient } from "@supabase/supabase-js";

// Is this customer's monitoring subscription active?
//
// The letter builder requires it: the subscription is the data source, the
// report the letters are prepared from. (The client pays it to the monitoring
// provider; it is separate from the service fee.) With IdentityIQ there is no status call available to us
// yet, so the rule is evidence-based: a report dated within the last 45 days
// proves the customer has working access to their monitoring account. Monthly
// plans refresh every 30 days; 45 leaves room for a late refresh without
// letting a cancelled subscription ride for long.
//
// An explicit "canceled" or "past_due" from the provider always wins. If IDIQ
// later offers a status call, the adapter reports it and this rule becomes the
// fallback rather than the source.

export const FRESH_REPORT_DAYS = 45;

/** A demo, blank template or sample can never establish monitoring access. */
export function isSampleReportSource(source: unknown): boolean {
  return typeof source !== "string" || !source.trim() ||
    /(?:^|[^a-z0-9])(?:demo|sample|test|template|plantilla|example|ejemplo|muestra|fixture|mock)(?:[^a-z0-9]|$)/i.test(source);
}

export type MonitoringReason = "fresh_report" | "no_report" | "stale_report" | "canceled" | "past_due";

export interface MonitoringState {
  active: boolean;
  reason: MonitoringReason;
  /** Days since the newest report, when there is one. */
  reportAgeDays: number | null;
}

export function monitoringState(input: {
  subscriptionStatus: string | null;
  lastPulledAt: string | null;
  now?: Date;
}): MonitoringState {
  const now = input.now ?? new Date();
  const age =
    input.lastPulledAt === null
      ? null
      : Math.floor((now.getTime() - new Date(input.lastPulledAt).getTime()) / (24 * 60 * 60 * 1000));

  if (input.subscriptionStatus === "canceled") return { active: false, reason: "canceled", reportAgeDays: age };
  if (input.subscriptionStatus === "past_due") return { active: false, reason: "past_due", reportAgeDays: age };
  if (age === null || !Number.isFinite(age) || age < 0) return { active: false, reason: "no_report", reportAgeDays: null };
  if (age > FRESH_REPORT_DAYS) return { active: false, reason: "stale_report", reportAgeDays: age };
  return { active: true, reason: "fresh_report", reportAgeDays: age };
}

/** Customer-facing explanation in Spanish (server error lines; staff read them). Passes the claim rules. */
export function monitoringMessageEs(state: MonitoringState): string {
  switch (state.reason) {
    case "fresh_report":
      return "Tu monitoreo está activo.";
    case "no_report":
      return "Todavía no tenemos tu reporte. Activa tu monitoreo de crédito para que podamos verlo: sin tu reporte no se pueden preparar tus cartas.";
    case "stale_report":
      return `Tu último reporte tiene ${state.reportAgeDays} días. Revisa que tu monitoreo de crédito siga activo: tus cartas se preparan con información al día.`;
    case "canceled":
      return "Tu suscripción de monitoreo aparece cancelada. Reactívala: sin ella no se pueden preparar tus cartas.";
    case "past_due":
      return "Tu suscripción de monitoreo tiene un pago pendiente. Ponla al corriente: sin ella no se pueden preparar tus cartas.";
  }
}

export async function loadMonitoringState(db: SupabaseClient, userId: string): Promise<MonitoringState> {
  const [{ data: sub, error: subError }, { data: pull, error: pullError }] = await Promise.all([
    db.from("monitoring_subscriptions").select("status").eq("user_id", userId).order("updated_at", { ascending: false }).limit(1).maybeSingle(),
    db.from("report_pulls").select("pulled_at, source, reconciled").eq("user_id", userId).order("pulled_at", { ascending: false }).limit(1).maybeSingle(),
  ]);
  return monitoringState({
    subscriptionStatus: (sub?.status as string | undefined) ?? null,
    lastPulledAt: subError || pullError || pull?.reconciled !== true || isSampleReportSource(pull.source) ? null : pull?.pulled_at ?? null,
  });
}

/** Only a fresh report counts as proof. Explicit provider holds always win. */
export async function recordReportAsProof(db: SupabaseClient, userId: string, provider: string, pulledAt: string): Promise<void> {
  if (isSampleReportSource(provider) || !monitoringState({ subscriptionStatus: null, lastPulledAt: pulledAt }).active) return;
  const { data: existing, error } = await db
    .from("monitoring_subscriptions")
    .select("id, status")
    .eq("user_id", userId)
    .order("updated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw new Error("Could not verify the monitoring subscription.");
  if (existing && existing.status !== "pending") return;
  const result = existing
    ? await db.from("monitoring_subscriptions").update({ status: "active", updated_at: new Date().toISOString() })
        .eq("id", existing.id).eq("status", "pending")
    : await db.from("monitoring_subscriptions").insert({ user_id: userId, provider, status: "active" });
  if (result.error) throw new Error("Could not record the monitoring subscription.");
}
