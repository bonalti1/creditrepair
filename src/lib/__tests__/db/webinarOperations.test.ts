import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { forgetRooms, joinPass, type Fetch } from "../../webinars/daily";
import { loadWebinarDesk, loadWebinarOperations } from "../../webinars/operations";
import { enterRoom, recordVideoPresence } from "../../webinars/roomServer";
import { loadRegistrations, loadSummaries } from "../../webinars/server";
import { startHarness, type Harness } from "./pg";
import { addStaff } from "./seed";

// Local, synthetic PostgreSQL data. No external provider or phone calls.
let h: Harness;
let event: { id: string };
let admin: string;
let sales: string;
const date = (seconds: number) => new Date(Date.parse("2030-01-08T19:00:00Z") + seconds * 1000);
const phone = (index: number) => "+1555" + String(index).padStart(7, "0");
const enter = (index: number, followupConsent = false) => enterRoom(h.service, event,
  { firstName: "Rosa", locale: "es", phone: phone(index), followupConsent, attribution: null },
  { ip: null, userAgent: null }, date(-300));

beforeAll(async () => {
  h = await startHarness();
  admin = (await addStaff(h, "admin", "carmen")).userId;
  sales = (await addStaff(h, "sales", "ana")).userId;
  event = (await h.sql<{id: string}>(`insert into public.webinars
    (slug,title_en,title_es,host_name,starts_at,duration_minutes,live_room,status)
    values ('enero','January class','Clase de enero','Itzel',$1,60,true,'published') returning id`, [date(0).toISOString()]))[0]!;
  await h.sql("insert into public.webinar_class_state (webinar_id,started_at) values ($1,$2)", [event.id,date(0).toISOString()]);
});
afterAll(async () => { await h?.pg.close(); });

describe("live class operations", () => {
  it("counts every registration beyond a REST page and deduplicates concurrent arrivals", async () => {
    const start = performance.now();
    await h.sql(`insert into public.webinar_registrations
      (webinar_id,first_name,phone_e164,state,served,locale,goal,timeline,reminders_consent)
      select $1,'Rosa','+1555'||lpad(i::text,7,'0'),'TX','texas','es','home','learning',false
      from generate_series(1,1250) i`, [event.id]);
    const enrolled = performance.now();
    for (let batch = 0; batch < 50; batch++) {
      const arrivals = await Promise.all(Array.from({ length: 25 }, (_,i) => enter(batch * 25 + i + 1)));
      expect(arrivals.every(a => a.registered && !a.returning)).toBe(true);
    }
    const repeats = await Promise.all(Array.from({ length: 50 }, () => enter(1)));
    expect(repeats.every(a => a.returning && a.entryId === repeats[0]!.entryId)).toBe(true);
    const arrived = performance.now();
    expect(await loadRegistrations(h.service, [event.id])).toHaveLength(1250);
    expect(await h.sql("select entries from public.webinar_room_entries where id=$1", [repeats[0]!.entryId])).toEqual([{entries: 51}]);
    const list = await loadSummaries(h.service,h.service,false,date(0));
    expect(list[0]).toMatchObject({ registered: 1250, entered: 1250, joined: 0, attended: 0, failed: 0 });
    expect((await loadWebinarDesk(h.service,date(0),admin)).rooms[0]!.missing).toContain("capacity");
    console.info("Synthetic local PGlite (ms), 1250 enrollment rows / 1300 entry RPCs in batches / readback + summaries",
      Math.round(enrolled-start), Math.round(arrived-enrolled), Math.round(performance.now()-arrived));
  }, 60_000);

  it("requires playback, excludes gaps, tracks failure and recovery, and rejects another class", async () => {
    const { entryId } = await enter(1);
    const signal = (sec: number, playing = true) => recordVideoPresence(h.service,event.id,entryId,playing,date(sec));
    expect(await signal(-1)).toBe(false);
    expect(await recordVideoPresence(h.service,admin,entryId,true,date(0))).toBe(false);
    expect(await signal(0,false)).toBe(true);
    expect((await loadWebinarOperations(h.service,date(0))).failedJoins).toBe(1);
    for (const sec of [15, 180, 240, 300, 360, 420]) expect(await signal(sec)).toBe(true);
    expect((await loadSummaries(h.service,h.service,true,date(420)))[0]).toMatchObject({ joined: 1, attended: 0, failed: 0 });
    expect(await signal(480)).toBe(true);
    expect(await signal(3600)).toBe(false);
    expect(await h.sql("select attended,attended_minutes,attendance_source from public.webinar_registrations where phone_e164=$1", [phone(1)]))
      .toEqual([{ attended: true, attended_minutes: 5, attendance_source: "room" }]);
  });

  it("reconciles the same guest when registration follows playback", async () => {
    const { entryId } = await enter(1299,true);
    for (const sec of [0,60,120,180,240,300]) {
      expect(await recordVideoPresence(h.service,event.id,entryId,true,date(sec))).toBe(true);
    }
    await h.sql(`insert into public.webinar_registrations
      (webinar_id,first_name,phone_e164,state,served,locale,goal,timeline,reminders_consent)
      values ($1,'Rosa',$2,'TX','texas','es','home','learning',false)`, [event.id,phone(1299)]);
    expect(await h.sql(`select r.attended, r.attended_minutes from public.webinar_registrations r
      join public.webinar_room_entries e on e.registration_id=r.id where e.id=$1`, [entryId]))
      .toEqual([{attended:true, attended_minutes:5}]);
  });

  it("allows a single staff claim after class, checks STOP again at contact time and audits manual close", async () => {
    const one = await enter(1301,true);
    const two = await enter(1302,true);
    await enter(1303,false);
    await enter(2,true); // registered
    const later = date(3601);
    expect((await loadWebinarOperations(h.service,date(0))).open).toBe(0);
    const desk = await loadWebinarDesk(h.service,later,admin);
    expect(desk).toMatchObject({ open: 2, claimed: 0 });
    expect(JSON.stringify(desk.tasks)).not.toContain(phone(1301));
    const args = (id: string, actor: string, action: string) => ({ p_id:id, p_actor:actor, p_action:action, p_now:later.toISOString() });
    const task = async (id: string, actor: string, action: string) => {
      const { data, error } = await h.service.rpc("webinar_task_action", args(id,actor,action));
      expect(error).toBeNull();
      return data;
    };
    expect((await h.as(sales).rpc("webinar_task_action", args(one.entryId,sales,"open"))).error).not.toBeNull();
    expect(await task(one.entryId,sales,"open")).toBeNull();
    expect(await task(one.entryId,sales,"claim")).toMatchObject({ok:true});
    expect(await task(one.entryId,admin,"claim")).toBeNull();
    expect(await task(one.entryId,sales,"open")).toEqual({ok:true,phone:phone(1301)});
    await h.sql("insert into public.message_opt_outs(phone_e164,kind,channel,keyword) values ($1,'opt_out','whatsapp','STOP')",[phone(1301)]);
    expect(await task(one.entryId,sales,"open")).toBeNull();
    expect(await task(two.entryId,admin,"claim")).toMatchObject({ok:true});
    expect(await task(two.entryId,admin,"sent")).toMatchObject({ok:true});
    expect(await task(two.entryId,admin,"sent")).toBeNull();
    expect(await loadWebinarOperations(h.service,later)).toMatchObject({open:0, claimed:0});
    expect(await h.sql("select kind from public.webinar_audit where kind='walkin_sent'")).toEqual([{kind:"walkin_sent"}]);
  });

  it("coalesces concurrent room creation while keeping all 200 mock tokens isolated", async () => {
    forgetRooms();
    let lookups=0, creates=0, tokens=0;
    const provider: Fetch = async url => {
      if (url.endsWith("/meeting-tokens")) return Response.json({ token: "pass-" + ++tokens });
      if (url.endsWith("/rooms")) { creates++; return Response.json({url:"https://example.invalid/room"}); }
      lookups++;
      return new Response("missing", {status:404});
    };
    const passes = await Promise.all(Array.from({ length: 200 }, (_, index) => joinPass(
      { id:event.id, startsAt:date(0).toISOString(), durationMinutes:60 },
      { role:"attendee",personId:String(index),firstName:"Rosa",lastName:null },
      date(0), {DAILY_API_KEY:"test-only-mock"}, provider)));
    expect([lookups,creates,tokens]).toEqual([1,1,200]);
    expect(new Set(passes.map(p => p.ok ? p.value.token : null)).size).toBe(200);
    forgetRooms();
  });
});
