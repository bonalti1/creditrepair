import { describe, expect, it } from "vitest";
import { adSnapshot, configuration, followUpCounts } from "../control/acquisition";
import { demoAdsSummary } from "../ads/data";
import { demoLaunchFacts } from "../launch/demo";
import { launchReport } from "../launch/status";
import { buildDemoLeads } from "../leads/demo";
import { priorityLeads } from "../leads/followUp";

const now = new Date("2026-12-10T17:00:00Z");
describe("Control acquisition view", () => {
  it("distinguishes unreadable leads from an empty queue and follows inbox rules", () => {
    expect(followUpCounts(null, now)).toBeNull();
    expect(followUpCounts([], now)?.total).toBe(0);
    const leads = buildDemoLeads(now);
    expect(followUpCounts(leads, now)?.total).toEqual(priorityLeads(leads, now).length);
    const open = { ...leads[0]!, stage: "new" as const, signedAt: null, optedOutAt: null, salesperson: null, handoff: { at: now.toISOString(), reason: "wants_person" as const } };
    expect(followUpCounts([open, { ...open, optedOutAt: now.toISOString() }, { ...open, signedAt: now.toISOString() }], now)).toEqual({ total: 1, unassigned: 1, handoffs: 1 });
  });
  it("never reports stale, incomplete, disconnected or sample Meta data as current", () => {
    const sample = demoAdsSummary(now);
    expect(adSnapshot(sample, now, true)).toBe("sample");
    expect(adSnapshot(sample, now, false)).toBe("unknown");
    const live = { ...sample, connected: true, sample: false, syncedAt: now.toISOString() };
    expect(adSnapshot(live, now, false)).toBe("current");
    expect(adSnapshot({ ...live, payers7d: null }, now, false)).toBe("unknown");
    expect(adSnapshot({ ...live, connected: false }, now, false)).toBe("disconnected");
    expect(adSnapshot({ ...live, syncedAt: "2026-12-09T16:59:00Z" }, now, false)).toBe("stale");
  });
  it("reports only known configuration, including dependencies", () => {
    const facts = demoLaunchFacts(now);
    expect(configuration(launchReport(facts, { sample: true }), ["anthropic"])).toBe("unknown");
    const report = launchReport(facts);
    expect(configuration(report, ["anthropic"])).toBe("configured");
    expect(configuration(report, ["whatsapp", "absent"])).toBe("unknown");
    expect(configuration(report, ["meta_ads"])).toBe("missing");
    report.items.find(i => i.key === "whatsapp_webhook")!.waitingOn = ["whatsapp"];
    expect(configuration(report, ["whatsapp", "whatsapp_webhook"])).toBe("unknown");
  });
});
