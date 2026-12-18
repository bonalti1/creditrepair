import { describe, expect, it } from "vitest";
import { startHarness } from "./pg";
import { addStaff } from "./seed";
import { loadControlExtras, openEscalations } from "../../control/server";
import { loadOperations } from "../../control/operationsServer";
import { channelStatus, consultantSnapshot, coverage, jobStatus, staffingPlan } from "../../control/operations";
import { beat } from "../../control/heartbeat";
import { morningSummary } from "../../staff/digest";
import { todayList } from "../../control/today";
import { buildDemoLeads } from "../../leads/demo";
import { DEFAULT_AUTOPILOT } from "../../autopilot/types";

describe("operating a Complete event", () => {
  it("uses only accepted activity, keeps last success apart from failures, pages unresolved work and exposes no records in the consultant file", async () => {
    const h = await startHarness();
    try {
      const now = new Date();
      const admin = await addStaff(h, "admin", "owner");
      const sales = await addStaff(h, "sales", "rep");
      const reader = h.as(admin.userId);
      await h.sql("insert into public.control_escalations (by_user, item_key, title) select $1,'issue-'||i,'private escalation' from generate_series(1,435) i", [admin.userId]);
      expect(await openEscalations(reader)).toHaveLength(435);
      expect(await openEscalations(h.as(sales.userId))).toHaveLength(0);
      expect((await reader.rpc("control_operations")).error).toBeTruthy();
      const env: NodeJS.ProcessEnv = { NODE_ENV: "test", HIGHLEVEL_WEBHOOK_SECRET: "test-private", HIGHLEVEL_INBOUND_WEBHOOK_URL: "https://example.org/test-private", DAILY_API_KEY: "test-private" };
      const before = await loadOperations(h.service, env);
      expect(before?.sales).toBe(1);
      expect(channelStatus(before, "inbound", now)).toBe("rehearse");
      expect(channelStatus(before, "video", now)).toBe("setup");
      expect(jobStatus(before, "leads", now)).toBe("rehearse");
      await h.sql("insert into public.webhook_receipts(source,delivery_key,outcome) values('highlevel',repeat('a',64),'rejected')");
      const ok = new Date(now.getTime() - 5 * 60000);
      await beat(h.service, "leads", ok, {ok:true});
      await beat(h.service, "leads", now, {ok:false,error:"private failure"});
      const ops = await loadOperations(h.service, env);
      expect(ops?.inbound).toBeNull();
      expect(channelStatus(ops, "inbound", now)).toBe("failed");
      expect(jobStatus(ops, "leads", now)).toBe("failed");
      expect(Date.parse(ops!.jobs.leads!.okAt!)).toBe(ok.getTime());
      const extras = await loadControlExtras(h.as(sales.userId), h.service, sales, now);
      expect(extras.operations).toBeNull();
      expect(extras.escalations).toBeNull();
      expect(extras.webinars).toMatchObject({open:0,claimed:0});
      const exportData = consultantSnapshot(ops, coverage(buildDemoLeads(now), [], [], now), extras.webinars!, now, false);
      expect(JSON.stringify(exportData)).not.toMatch(/private|\+1\d{10}|@|owner|\.org|\bnote\b|handle/);
      await beat(h.service, "leads", now, {ok:true});
      const recovered = await loadOperations(h.service, env);
      expect(jobStatus(recovered, "leads", now)).toBe("seen");
      expect(jobStatus(recovered, "leads", new Date(+now + 16*60000))).toBe("old");
    } finally { await h.pg.close(); }
  }, 60000);

  it("keeps complaints and escalations on Today and in the digest without disclosing notes or another rep's work", () => {
    const now = new Date();
    const at = now.toISOString();
    const complaint = { ...buildDemoLeads(now)[0]!, optedOutAt:null, signedAt:null, stage:"new" as const, salesperson:"rep", handoff:{at, reason:"complaint" as const} };
    const extra = { leads: [complaint], escalations:[{id:"event",key:"issue",title:"Private subject",note:"Private text",by:"rep",at}] };
    const context = {autopilot: {settings:DEFAULT_AUTOPILOT,channels:{email:false,whatsapp:false,approvedTemplates:[],simulated:true}}};
    const tasks = todayList({...extra,queue:[],now,locale:"en"});
    expect(tasks.map(i=>i.kind)).toEqual(["escalation","lead_handoff"]);
    const summary = (role: "sales" | "admin", handle:string) => morningSummary({role,handle,name:"Team"},[],now,context,"","en",extra);
    expect(summary("admin","ops").count).toBe(tasks.length);
    expect(summary("sales","rep").count).toBe(1);
    expect(summary("sales","another").count).toBe(0);
    expect(summary("admin","ops").text).not.toContain("Private");
    expect(summary("admin","ops").text).not.toContain(complaint.phone);
    const events = todayList({queue:[],leads:[],webinars:{open:3,claimed:1,failedJoins:1,roomsAtRisk:0},now,locale:"en"});
    expect(events[0]).toMatchObject({kind:"webinar",minutes:14,href:"/equipo/webinars?vista=seguimiento"});
  });

  it("estimates a shift with existing work, even if no rep is available", () => {
    expect(staffingPlan(0,30,5,60,1)).toEqual({work:150, required:3, extra:2, remaining:12});
    expect(staffingPlan(20,0,4,60,0)?.extra).toBe(1);
    expect(staffingPlan(0,100,4,0,1)).toBeNull();
    expect(staffingPlan(5,50,-1,10,2)).toBeNull();
  });
});
