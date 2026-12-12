import { cache } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { listPlans } from "../billing/planStore";
import { planOption } from "../billing/plans";
import { getAdminClient } from "../supabase/admin";
import { isDemoMode } from "../supabase/config";
import { DIY_DEMO_COOKIE, DIY_LAUNCH_OFF, diyAgreementApproved, diyLaunchState, parseDemoDiyCookie, type DiyGate, type DiyLaunchState } from "./diyLaunch";

// «Offer Credalti DIY to the public» on the server (migration 0049,
// src/lib/service/diyLaunch.ts). Read at request time, so turning it on or off
// on /equipo/planes changes every page at once, with no rebuild:
//
//   - with a database: the newest diy_launch_changes row (service role);
//   - in the demo: this browser's cookie (DIY_DEMO_COOKIE), set by the demo's
//     /equipo/planes, like the rest of the demo's per-browser state.
//
// Anything that cannot be read is OFF: DIY is never shown by accident.

type Row = Record<string, unknown>;

const iso = (v: unknown): string => (v instanceof Date ? v.toISOString() : new Date(String(v)).toISOString());

export async function loadDiyLaunch(db: SupabaseClient): Promise<DiyLaunchState> {
  const { data, error } = await db.from("diy_launch_changes").select("offered, changed_by_name, changed_at").order("seq", { ascending: false }).limit(20);
  if (error) throw new Error(`diy_launch_changes: ${error.message}`);
  return diyLaunchState(((data as Row[] | null) ?? []).map((r) => ({ offered: r.offered === true, at: iso(r.changed_at), by: String(r.changed_by_name ?? "") || "—" })));
}

/** Turns DIY on or off for the public (a new record each time: the history is kept). Returns the state after. */
export async function setDiyLaunch(db: SupabaseClient, offered: boolean, actor: { userId: string; name: string }, now: Date = new Date()): Promise<DiyLaunchState> {
  const { error } = await db.from("diy_launch_changes").insert({ offered, changed_by: actor.userId, changed_by_name: actor.name.trim().slice(0, 80) || "Equipo", changed_at: now.toISOString() });
  if (error) throw new Error(`diy_launch_changes: ${error.message}`);
  memo = null;
  return loadDiyLaunch(db);
}

// A few seconds of memory per server, so a busy home page does not read the
// table on every request. A change made on this server clears it at once.
const MEMO_MS = 10_000;
let memo: { at: number; state: DiyLaunchState } | null = null;

async function readDemoCookie(): Promise<DiyLaunchState> {
  try {
    const { cookies } = await import("next/headers");
    return parseDemoDiyCookie((await cookies()).get(DIY_DEMO_COOKIE)?.value);
  } catch {
    // Outside a request (a script, a test): off.
    return DIY_LAUNCH_OFF;
  }
}

/** The switch's state for this request. Off when it cannot be read. */
export const diyLaunchNow = cache(async (): Promise<DiyLaunchState> => {
  if (isDemoMode()) return readDemoCookie();
  const db = getAdminClient();
  if (!db) return DIY_LAUNCH_OFF;
  if (memo && Date.now() - memo.at < MEMO_MS) return memo.state;
  try {
    const state = await loadDiyLaunch(db);
    memo = { at: Date.now(), state };
    return state;
  } catch {
    return DIY_LAUNCH_OFF;
  }
});

/** Is Credalti DIY offered to the public right now? */
export async function diyOffered(): Promise<boolean> {
  return (await diyLaunchNow()).offered;
}

/** For tests: forget the memory. */
export function resetDiyLaunchMemo(): void {
  memo = null;
}

/** The attorney gate (diyLaunch.ts DiyGate): the DIY agreement's approval and an approved, offered DIY plan. */
export async function loadDiyGate(db: SupabaseClient | null, env: Record<string, string | undefined> = process.env): Promise<DiyGate> {
  const agreementApproved = diyAgreementApproved(env.NEXT_PUBLIC_DIY_AGREEMENT_APPROVED_VERSION);
  if (!db) return { agreementApproved, planApproved: false };
  try {
    const plans = await listPlans(db);
    return { agreementApproved, planApproved: plans.some((p) => p.status === "active" && p.attorney !== null && planOption(p.terms) === "diy") };
  } catch {
    return { agreementApproved, planApproved: null };
  }
}
