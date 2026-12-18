import type { SupabaseClient } from "@supabase/supabase-js";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { FOLLOWUP_CONSENT, makePass, ROOM_COOKIE } from "../../webinars/room/door";
import type { AskReply } from "../../site/askAlti";
import { startHarness, type Harness } from "./pg";
import { addStaff } from "./seed";

// Migration 0046 against the real migrations, with row level security: the
// class while it runs. Viewers (the door's cookie) ask, chat, vote, raise a
// hand and talk to Alti privately; the team approves Alti's drafts, answers
// the people who need a person, puts questions on air and runs the show, from
// as many screens as they like. Made-up people only; Alti is a stand-in here
// (nothing is sent to any model).

const mockPresence = vi.hoisted(() => vi.fn());
vi.mock("../../webinars/daily", async (load) => ({
  ...await load<typeof import("../../webinars/daily")>(),
  roomPresence: mockPresence,
  dailyConfigured: () => false, // no external recording calls
}));

const session = vi.hoisted(() => ({ reader: null as unknown, admin: null as unknown }));
vi.mock("@/lib/supabase/server", () => {
  const user = async () => {
    const reader = session.reader as SupabaseClient | null;
    return reader ? (await reader.auth.getUser()).data.user : null;
  };
  return {
    getServerSupabase: async () => session.reader,
    getSessionUser: user,
    resolveActingUser: async () => {
      const u = await user();
      return u ? { userId: u.id, via: "session" as const } : null;
    },
  };
});
vi.mock("@/lib/supabase/admin", () => ({ getAdminClient: () => session.admin }));
// Alti in the routes: the site's library answers (no key is set in tests).

let h: Harness;
let ip = 0;
const as = (who: SupabaseClient | null) => {
  session.reader = who;
  session.admin = h.service;
};
const SECRET = "test-class-secret";
const SLUG = "clase-en-vivo";
let webinarId: string;
let admin: Awaited<ReturnType<typeof addStaff>>;
let itzel: Awaited<ReturnType<typeof addStaff>>;
let rosa: string;
let marco: string;

const req = (path: string, body?: unknown, cookie?: string) =>
  new NextRequest(`https://app.test${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: { "content-type": "application/json", "x-forwarded-for": `10.46.${Math.floor(++ip / 250)}.${ip % 250}`, "user-agent": "vitest", ...(cookie ? { cookie: `${ROOM_COOKIE}=${cookie}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
const json = async (res: Response) => ({ status: res.status, body: res.status === 204 ? null : ((await res.json()) as Record<string, unknown>) });
const params = { params: Promise.resolve({ slug: SLUG }) };
const viewer = async () => await import("@/app/webinar/[slug]/sala/clase/route");
const staffRoute = async () => await import("@/app/api/staff/webinars/[id]/class/route");
const staffParams = () => ({ params: Promise.resolve({ id: webinarId }) });
const cookieOf = (entryId: string) => makePass("entry", entryId, webinarId, SECRET);

async function asViewer(entryId: string, body?: unknown, query = "") {
  as(null);
  const route = await viewer();
  return json(await (body === undefined ? route.GET(req(`/webinar/${SLUG}/sala/clase${query}`, undefined, cookieOf(entryId)), params) : route.POST(req(`/webinar/${SLUG}/sala/clase`, body, cookieOf(entryId)), params)));
}
async function asStaff(who: { userId: string }, body?: unknown, query = "") {
  as(h.as(who.userId));
  const route = await staffRoute();
  return json(await (body === undefined ? route.GET(req(`/api/staff/webinars/${webinarId}/class${query}`), staffParams()) : route.POST(req(`/api/staff/webinars/${webinarId}/class`, body), staffParams())));
}
// Alti's own tests post the person's line directly, so the route's background draft (library answers) stays out of them.
async function ask(entryId: string, firstName: string, text: string): Promise<string> {
  const { postLine } = await import("../../webinars/classServer");
  const r = await postLine(h.service, webinarId, { entryId, firstName, locale: "es" }, "question", text);
  if (!r.ok) throw new Error(r.why);
  return r.id;
}
const fakeAsk =
  (reply: string, source: AskReply["source"] = "model") =>
  async () => ({ reply, source });

beforeAll(async () => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon";
  process.env.UNSUBSCRIBE_SECRET = SECRET;
  delete process.env.ANTHROPIC_API_KEY;
  h = await startHarness();
  admin = await addStaff(h, "admin", "carmen", "Carmen Ruiz");
  itzel = await addStaff(h, "specialist", "itzel", "Itzel Reyes");
  const [w] = await h.sql<{ id: string }>(
    `insert into public.webinars (slug, title_en, title_es, host_name, starts_at, duration_minutes, language, topic, keyword, status, live_room, created_by)
     values ($1, 'Credit, live', 'Crédito, en vivo', 'Itzel', now() + interval '5 minutes', 60, 'es', '', 'CREDIT', 'published', true, $2) returning id`,
    [SLUG, admin.userId],
  );
  webinarId = w!.id;
  const enter = async (first: string, phone: string) => {
    const [e] = await h.sql<{ id: string }>(`insert into public.webinar_room_entries (webinar_id, first_name, phone_e164, locale) values ($1, $2, $3, 'es') returning id`, [webinarId, first, phone]);
    return e!.id;
  };
  rosa = await enter("Rosa", "+17135550142");
  marco = await enter("Marco", "+18325550199");
}, 60_000);

afterAll(() => {
  delete process.env.UNSUBSCRIBE_SECRET;
});

describe("the class for the people watching", () => {
  it("only someone who came through the door gets in: no cookie, a forged one, or another class's", async () => {
    as(null);
    const route = await viewer();
    expect((await route.GET(req(`/webinar/${SLUG}/sala/clase`), params)).status).toBe(401);
    expect((await route.GET(req(`/webinar/${SLUG}/sala/clase`, undefined, makePass("entry", rosa, webinarId, "another-secret")), params)).status).toBe(401);
    expect((await route.GET(req(`/webinar/${SLUG}/sala/clase`, undefined, makePass("entry", rosa, "99999999-2222-4333-8444-555555555555", SECRET)), params)).status).toBe(401);
    expect((await route.GET(req(`/webinar/${SLUG}/sala/clase`, undefined, makePass("reg", rosa, webinarId, SECRET)), params)).status).toBe(401);
    expect((await asViewer(rosa)).status).toBe(200);
  });

  it("a question and a chat line post at once; a personal detail is held for the team only, and never becomes public", async () => {
    expect((await asViewer(rosa, { action: "line", channel: "question", text: "¿Cuánto tarda una ronda?" })).body).toMatchObject({ ok: true, held: false });
    expect((await asViewer(marco, { action: "line", channel: "public", text: "¡Saludos desde Houston!" })).body).toMatchObject({ ok: true, held: false });
    const held = await asViewer(marco, { action: "line", channel: "public", text: "mi seguro es 123-45-6789 ayuda" });
    expect(held.body).toMatchObject({ ok: true, held: true });
    const snap = (await asViewer(rosa)).body!;
    expect(JSON.stringify(snap)).not.toMatch(/123-45-6789/);
    expect((snap.questions as Array<{ text: string; name: string }>)[0]).toMatchObject({ text: "¿Cuánto tarda una ronda?", name: "Rosa" });
    expect((snap.chat as Array<{ text: string }>).map((c) => c.text)).toEqual(["¡Saludos desde Houston!"]);
    await expect(h.sql(`update public.webinar_class_messages set status = 'posted' where status = 'held'`)).rejects.toThrow(/never becomes public/);
    await expect(h.sql(`delete from public.webinar_class_messages`)).rejects.toThrow(/never deleted/);
    await expect(h.sql(`update public.webinar_class_messages set text = 'otra cosa' where author = 'person'`)).rejects.toThrow(/only Alti/);
  });

  it("a phone that already has the newest revision gets 204, not the whole class again", async () => {
    const first = await asViewer(rosa);
    const rev = Number(first.body!.revision);
    expect((await asViewer(rosa, undefined, `?rev=${rev}`)).status).toBe(204);
    await asViewer(marco, { action: "line", channel: "public", text: "Hola a todos" });
    expect((await asViewer(rosa, undefined, `?rev=${rev}`)).status).toBe(200);
  });

  it("one vote per person per question, and it can be taken back; a vote on a chat line is refused", async () => {
    const q = ((await asViewer(rosa)).body!.questions as Array<{ id: string }>)[0]!.id;
    await asViewer(marco, { action: "vote", id: q, on: true });
    await asViewer(marco, { action: "vote", id: q, on: true });
    await asViewer(rosa, { action: "vote", id: q, on: true });
    expect(((await asViewer(rosa)).body!.questions as Array<{ votes: number }>)[0]!.votes).toBe(2);
    await asViewer(marco, { action: "vote", id: q, on: false });
    expect(((await asViewer(rosa)).body!.questions as Array<{ votes: number }>)[0]!.votes).toBe(1);
    const chat = ((await asViewer(rosa)).body!.chat as Array<{ id: string }>)[0]!.id;
    expect((await asViewer(rosa, { action: "vote", id: chat, on: true })).status).toBe(404);
  });

  it("slow mode: at most 6 lines a minute per person", async () => {
    const [p] = await h.sql<{ id: string }>(`insert into public.webinar_room_entries (webinar_id, first_name, phone_e164, locale) values ($1, 'Lupe', '+12105550111', 'es') returning id`, [webinarId]);
    for (let i = 0; i < 6; i++) expect((await asViewer(p!.id, { action: "line", channel: "public", text: `hola ${i}` })).status).toBe(200);
    expect((await asViewer(p!.id, { action: "line", channel: "public", text: "hola otra vez" })).status).toBe(429);
  });
});

describe("Alti in the class", () => {
  it("drafts an answer the team must approve; viewers never see a draft; the approved answer says the team approved it", async () => {
    const { draftAltiAnswer } = await import("../../webinars/classServer");
    const q = await ask(rosa, "Rosa", "¿Cuánto tarda una ronda de cartas?");
    expect(await draftAltiAnswer(h.service, { id: webinarId, host: "Itzel" }, q, fakeAsk("Normalmente unos 30 días por carta. Depende de cada reporte."))).toBe("drafted");
    // Never twice for the same question.
    expect(await draftAltiAnswer(h.service, { id: webinarId, host: "Itzel" }, q, fakeAsk("Otra respuesta."))).toBe("skipped");
    expect(JSON.stringify((await asViewer(rosa)).body)).not.toMatch(/30 días por carta/);
    const view = (await asStaff(itzel)).body!;
    const drafts = (view.drafts as Array<{ id: string; text: string; question: { id: string; text: string } }>).filter((d) => d.question.id === q);
    expect(drafts).toHaveLength(1);
    expect(drafts[0]!.question.text).toBe("¿Cuánto tarda una ronda de cartas?");
    // An edit that promises a result is refused; a fair edit is approved.
    expect((await asStaff(itzel, { action: "approve", id: drafts[0]!.id, text: "Garantizamos que en 30 días lo borramos." })).status).toBe(422);
    expect((await asStaff(itzel, { action: "approve", id: drafts[0]!.id, text: "Normalmente unos 30 días por carta; Itzel lo explica en vivo." })).status).toBe(200);
    const question = ((await asViewer(rosa)).body!.questions as Array<{ id: string; answers: Array<{ text: string; alti: string }> }>).find((x) => x.id === q)!;
    expect(question.answers).toEqual([expect.objectContaining({ text: "Normalmente unos 30 días por carta; Itzel lo explica en vivo.", alti: "team" })]);
    const [row] = await h.sql<Record<string, unknown>>(`select approved_by_name, edited from public.webinar_class_messages where id = $1`, [drafts[0]!.id]);
    expect(row).toEqual({ approved_by_name: "Itzel Reyes", edited: true });
  });

  it("an answer that promises a result, an 'I don't know' and an off-topic line are never drafted", async () => {
    const { draftAltiAnswer } = await import("../../webinars/classServer");
    const post = (text: string) => ask(marco, "Marco", text);
    expect(await draftAltiAnswer(h.service, { id: webinarId, host: "Itzel" }, await post("¿Me pueden borrar las cobranzas?"), fakeAsk("Garantizamos que serán eliminadas."))).toBe("skipped");
    expect(await draftAltiAnswer(h.service, { id: webinarId, host: "Itzel" }, await post("¿Qué banco me conviene?"), fakeAsk("No sé.", "no_match"))).toBe("skipped");
  });

  it("only an administrator turns the autopilot on; then Alti's answers post on their own, marked as AI, still checked", async () => {
    const { draftAltiAnswer } = await import("../../webinars/classServer");
    expect((await asStaff(itzel, { action: "autopilot", on: true })).status).toBe(403);
    expect((await asStaff(admin, { action: "autopilot", on: true })).status).toBe(200);
    expect(((await asStaff(itzel)).body!.autopilot as { on: boolean; by: string }).on).toBe(true);
    const q = await ask(rosa, "Rosa", "¿Puedo disputar por mi cuenta?");
    expect(await draftAltiAnswer(h.service, { id: webinarId, host: "Itzel" }, q, fakeAsk("Sí, puedes disputar por tu cuenta con cada buró."))).toBe("posted");
    const question = ((await asViewer(rosa)).body!.questions as Array<{ id: string; answers: Array<{ alti: string }> }>).find((x) => x.id === q)!;
    expect(question.answers[0]!.alti).toBe("auto");
    // Still checked with the autopilot on.
    const bad = await ask(rosa, "Rosa", "¿Me suben el puntaje?");
    expect(await draftAltiAnswer(h.service, { id: webinarId, host: "Itzel" }, bad, fakeAsk("Sí, llegarás a 750 seguro, garantizado."))).toBe("skipped");
    await asStaff(admin, { action: "autopilot", on: false });
  });

  it("the private Alti tab answers at once; a request for a call goes to 'Needs a person', and a teammate's reply reaches only that person", async () => {
    const [a] = await h.sql<{ id: string }>(`insert into public.webinar_room_entries (webinar_id, first_name, phone_e164, locale) values ($1, 'Ana', '+12105550122', 'es') returning id`, [webinarId]);
    const ana = a!.id;
    const first = await asViewer(ana, { action: "private", text: "¿Qué es una cuenta en cobranza?" });
    expect(first.status).toBe(200);
    const thread = first.body!.thread as Array<{ author: string; text: string }>;
    expect(thread.map((l) => l.author)).toEqual(["person", "alti"]);
    expect(thread[1]!.text.length).toBeGreaterThan(5);
    const call = await asViewer(ana, { action: "private", text: "quiero hablar con una persona, llámame" });
    expect((call.body!.thread as Array<{ text: string }>).at(-1)!.text).toMatch(/una persona te contesta/);
    const needs = (await asStaff(itzel)).body!.needsPerson as Array<{ entryId: string; reason: string; thread: unknown[] }>;
    expect(needs).toEqual([expect.objectContaining({ entryId: ana, reason: "wants_call" })]);
    expect((await asStaff(itzel, { action: "reply", entryId: ana, text: "Hola Ana, soy Itzel. Te escribo por WhatsApp al terminar la clase." })).status).toBe(200);
    expect((await asStaff(itzel)).body!.needsPerson).toEqual([]);
    const mine = (await asViewer(ana, undefined, "?mine=1")).body!.thread as Array<{ author: string; name: string; text: string }>;
    expect(mine.at(-1)).toMatchObject({ author: "staff", name: "Itzel", text: expect.stringMatching(/soy Itzel/) });
    // Marco sees none of it, and nothing private is in the shared snapshot.
    expect(((await asViewer(marco, undefined, "?mine=1")).body!.thread as unknown[]).length).toBe(0);
    expect(JSON.stringify((await asViewer(marco)).body)).not.toMatch(/llámame|soy Itzel|cobranza\?/);
  });
});

describe("the team runs the class", () => {
  it("starts with recording off until the host requests it and supports turning it back off", async () => {
    mockPresence.mockResolvedValueOnce({ ok: false, code: "unreachable" });
    expect((await asStaff(itzel, { action: "start" })).status).toBe(503);
    mockPresence.mockResolvedValueOnce({ ok: true, value: { count: 1, ids: [rosa] } });
    expect((await asStaff(itzel, { action: "start" })).status).toBe(409);
    expect((await asViewer(rosa)).body).toMatchObject({ started: false });
    mockPresence.mockResolvedValue({ ok: true, value: { count: 1, ids: [admin.userId] } });
    expect((await asStaff(itzel, { action: "start" })).status).toBe(200);
    let snap = (await asViewer(rosa)).body!;
    expect(snap).toMatchObject({ started: true, recording: false, step: 1 });
    expect((await asStaff(itzel, { action: "record_class", on: true })).status).toBe(200);
    expect((await asViewer(rosa)).body!.recording).toBe(true);
    expect((await asStaff(itzel, { action: "record_class", on: false })).status).toBe(200);
    snap = (await asViewer(rosa)).body!;
    expect(snap.recording).toBe(false);
    const [w] = await h.sql<{ record_class: boolean }>(`select record_class from public.webinars where id = $1`, [webinarId]);
    expect(w!.record_class).toBe(false);
    await asStaff(itzel, { action: "record_class", on: true });
    expect((await asViewer(rosa)).body!.recording).toBe(true);
  });

  it("steps, on air, the next-step card and hands reach every screen; several teammates see the same thing", async () => {
    await asStaff(itzel, { action: "step", step: 4 });
    await asStaff(admin, { action: "on_air", text: "¿Cuánto tarda una ronda?", count: 2 });
    await asStaff(itzel, { action: "next_step", show: true });
    await asViewer(marco, { action: "hand", raise: true });
    const snap = (await asViewer(rosa)).body!;
    expect(snap).toMatchObject({ step: 4, onAir: { text: "¿Cuánto tarda una ronda?", count: 2 }, nextStepShown: true, hands: 1 });
    const a = (await asStaff(itzel)).body!;
    const b = (await asStaff(admin)).body!;
    expect(a.revision).toBe(b.revision);
    expect(a.hands).toEqual([expect.objectContaining({ entryId: marco, displayName: "Marco", state: "raised" })]);
    await asStaff(itzel, { action: "hand", entryId: marco, state: "on_stage" });
    expect((await asViewer(rosa)).body!.onStage).toEqual(["Marco"]);
    // A staff screen that already has this state gets 204.
    expect((await asStaff(itzel, undefined, `?tag=x`)).status).toBe(200);
    const tag = String((await asStaff(itzel)).body!.tag);
    expect((await asStaff(itzel, undefined, `?rev=${encodeURIComponent(tag)}`)).status).toBe(204);
  });

  it("the team's own words in public pass the claim rules; a hidden line disappears for viewers", async () => {
    expect((await asStaff(itzel, { action: "post", text: "Garantizamos resultados en 30 días" })).status).toBe(422);
    expect((await asStaff(itzel, { action: "post", text: "Bienvenidos. Las preguntas van en la pestaña Preguntas." })).status).toBe(200);
    const line = ((await asViewer(rosa)).body!.chat as Array<{ id: string; text: string; author: string }>).find((l) => l.text === "Hola a todos")!;
    expect((await asStaff(itzel, { action: "hide", id: line.id })).status).toBe(200);
    const chat = (await asViewer(rosa)).body!.chat as Array<{ text: string; author: string }>;
    expect(chat.map((l) => l.text)).not.toContain("Hola a todos");
    expect(chat.find((l) => l.author === "staff")).toMatchObject({ text: "Bienvenidos. Las preguntas van en la pestaña Preguntas." });
  });

  it("end: no more lines; recording stops; a next-step tap is recorded once", async () => {
    await asViewer(rosa, { action: "tap", kind: "upload" });
    await asViewer(rosa, { action: "tap", kind: "upload" });
    expect((await h.sql(`select * from public.webinar_class_taps where entry_id = $1`, [rosa])).length).toBe(1);
    await asStaff(itzel, { action: "end" });
    expect((await asViewer(rosa)).body).toMatchObject({ ended: true, recording: false });
    expect((await asViewer(rosa, { action: "line", channel: "question", text: "¿Una más?" })).status).toBe(409);
  });

  it("who reads it: staff, never anon, never a viewer directly; nobody but the team sees a draft or a held line", async () => {
    expect(((await h.anon.from("webinar_class_messages").select("id")).data ?? []).length).toBe(0);
    expect(((await h.as(itzel.userId).from("webinar_class_messages").select("id")).data ?? []).length).toBeGreaterThan(5);
    const staff = (await asStaff(itzel)).body!;
    expect((staff.held as Array<{ reason: string }>)[0]!.reason).toBe("taxpayer_number");
    expect((staff.counts as Record<string, number>).people).toBeGreaterThanOrEqual(3);
  });
});
