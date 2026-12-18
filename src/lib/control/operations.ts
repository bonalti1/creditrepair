import { effectiveStage, isClosed, needsHumanReply, waitingMinutes } from "../leads/inbox";
import type { Lead } from "../leads/types";
import type { StaffClient } from "../staff/types";
import type { TodayItem } from "./today";

export type EventWork = { open: number; claimed: number; failedJoins: number; roomsAtRisk: number };
export type JobKey = "leads" | "highlevel" | "webinars" | "live" | "autopilot" | "billing" | "rounds" | "staff-digest";
export const JOB_MAX_MINUTES: Record<JobKey, number> = {
  leads: 15, highlevel: 90, webinars: 30, live: 180, autopilot: 180, billing: 180, rounds: 180, "staff-digest": 45,
};
export interface Operations {
  inbound: string | null; outbound: string | null; keyword: string | null; comment: string | null;
  registration: string | null; video: string | null; reminder: string | null; stop: string | null;
  rejected: number; overdue: number; abandoned: number; keywordErrors: number; reminderErrors: number;
  sales: number; specialists: number;
  jobs: Partial<Record<JobKey, { okAt: string | null; failed: boolean }>>;
  configured: Record<"inbound" | "outbound" | "keyword" | "comment" | "registration" | "video" | "reminder" | "stop", boolean>;
  reminderPath: "highlevel" | "direct" | "email" | "none";
}
export type SignalStatus = "unavailable" | "setup" | "failed" | "rehearse" | "seen" | "old";
export type ChannelKey = keyof Operations["configured"];
export const CHANNELS: ChannelKey[] = ["inbound", "outbound", "comment", "keyword", "registration", "reminder", "video", "stop"];

export function jobStatus(ops: Operations | null, job: JobKey, now: Date): SignalStatus {
  if (!ops) return "unavailable";
  const run = ops.jobs[job];
  if (run?.failed) return "failed";
  if (!run?.okAt) return "rehearse";
  const age = now.getTime() - Date.parse(run.okAt);
  return Number.isFinite(age) && age >= -60_000 && age <= JOB_MAX_MINUTES[job] * 60_000 ? "seen" : "old";
}

export function channelStatus(ops: Operations | null, key: ChannelKey, now: Date): SignalStatus {
  if (!ops) return "unavailable";
  if (!ops.configured[key]) return "setup";
  if ((key === "inbound" && ops.rejected) || (key === "outbound" && (ops.overdue || ops.abandoned))
    || (key === "keyword" && ops.keywordErrors) || (key === "reminder" && ops.reminderErrors)) return "failed";
  const event = ops[key];
  if (!event) return "rehearse";
  const age = now.getTime() - Date.parse(event);
  return age >= -60_000 && age <= 7 * 86400_000 ? "seen" : "old";
}

// Unowned or overdue are subsets of the open population, never additional leads.
export function coverage(leads: readonly Lead[] | null, clients: readonly StaffClient[], items: TodayItem[], now: Date) {
  const open = leads?.filter(l => !l.optedOutAt && !isClosed(effectiveStage(l)));
  const active = clients.filter(c => c.signedUpAt && c.agreementSignedAt && !c.agreementCancelledAt && !c.serviceEndRequestedAt && !c.graduation);
  const waits = open?.map(l => waitingMinutes(l, now)).filter((v): v is number => v !== null);
  return {
    open: open?.length ?? null, unowned: open?.filter(l => !l.salesperson).length ?? null,
    waiting: open?.filter(needsHumanReply).length ?? null, oldest: waits?.length ? waits.reduce((a, b) => Math.max(a, b), 0) : null,
    active: active.length, unassigned: active.filter(c => !c.assignedTo).length,
    overdue: items.filter(i => i.overdue).length,
    leadMinutes: items.filter(i => i.leadId).reduce((sum,i) => sum + (i.minutes ?? 0), 0),
  };
}

// Planning estimates only. No promises of simultaneous video or provider throughput.
export function staffingPlan(queuedMinutes: number, additional: number, minutes: number, window: number, staffed: number) {
  if (![queuedMinutes,additional,minutes,window,staffed].every(Number.isSafeInteger) ||
    queuedMinutes < 0 || additional < 0 || additional > 100000 || minutes < 1 || minutes > 120 ||
    window < 1 || window > 1440 || staffed < 0 || staffed > 10000) return null;
  const work = queuedMinutes + additional * minutes;
  const required = Math.ceil(work / window);
  return { work, required, extra: Math.max(0, required - staffed), remaining: Math.max(0, Math.floor((window * staffed - queuedMinutes) / minutes)) };
}

// Deliberately construct the export from safe primitives. Do not serialize an API
// object or a task row. The file stays on the administrator's device.
export function consultantSnapshot(ops: Operations | null, work: ReturnType<typeof coverage>, events: EventWork | null, now: Date, demo: boolean) {
  return {
    product: "Credalti Complete", sample: demo, asOf: now.toISOString(),
    openLeads: work.open, waiting: work.waiting, unownedLeads: work.unowned,
    activeCases: work.active, casesWithoutOwner: work.unassigned, overdueTasks: work.overdue,
    webinarRequests: events?.open ?? null, failedJoins: events?.failedJoins ?? null, roomsAtRisk: events?.roomsAtRisk ?? null,
    connections: Object.fromEntries(CHANNELS.map(key => [key, channelStatus(ops, key, now)])),
    jobs: Object.fromEntries((Object.keys(JOB_MAX_MINUTES) as JobKey[]).map(key => [key, jobStatus(ops, key, now)])),
  };
}
