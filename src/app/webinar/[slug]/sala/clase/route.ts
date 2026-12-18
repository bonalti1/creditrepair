import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { askAltiReply } from "@/lib/site/askAltiServer";
import { getAdminClient } from "@/lib/supabase/admin";
import { draftAltiAnswer, loadPrivateThread, markSeen, personFromCookie, postLine, privateChat, raiseHand, recordTap, viewerCache, vote } from "@/lib/webinars/classServer";
import { TAP_KINDS } from "@/lib/webinars/room/classRoom";
import { recordVideoPresence } from "@/lib/webinars/roomServer";
import { doorOpen, doorPhase, readPass, ROOM_COOKIE } from "@/lib/webinars/room/door";
import { notModified } from "@/lib/webinars/room/snapshot";
import { loadRoomWebinar } from "../load";

// The class for the people watching it (docs/WEBINAR-STEP2.md). Only someone
// who came through the door has the room's cookie for this class; the cookie
// names their room entry, never their phone.
//
//   GET  ?rev=<n>   the shared snapshot (step, on air, chat, questions), or
//                   204 when nothing changed since revision n. Phones ask every
//                   few seconds; the server rebuilds once per change (SnapshotCache).
//   GET  ?mine=1    their own private chat with Alti and the team.
//   POST            { action: "line", channel: "public" | "question", text }
//                   { action: "private", text }        Alti answers at once
//                   { action: "vote", id, on }
//                   { action: "hand", raise }
//                   { action: "tap", kind }             a next-step button, for the report
//
// Every line passes the personal-info filter first: a held line is stored for
// the team only. Alti drafts its answer to a question AFTER the response is
// sent (next/server after), so the person never waits for it.

type Params = { params: Promise<{ slug: string }> };

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("presence"), playing: z.boolean() }).strict(),
  z.object({ action: z.literal("line"), channel: z.enum(["public", "question"]), text: z.string().max(600) }).strict(),
  z.object({ action: z.literal("private"), text: z.string().max(600) }).strict(),
  z.object({ action: z.literal("vote"), id: z.string().uuid(), on: z.boolean() }).strict(),
  z.object({ action: z.literal("hand"), raise: z.boolean() }).strict(),
  z.object({ action: z.literal("tap"), kind: z.enum(TAP_KINDS as [string, ...string[]]) }).strict(),
]);

type Ctx = { error: NextResponse } | { webinar: NonNullable<Awaited<ReturnType<typeof loadRoomWebinar>>["webinar"]>; db: NonNullable<ReturnType<typeof getAdminClient>>; person: NonNullable<Awaited<ReturnType<typeof personFromCookie>>> };

// Cache only the public event for one second. A signed entry is immutable,
// bound to the event, and sufficient for the shared, non-private snapshot.
// Private chat and every write always re-read the person and the event.
const events = new Map<string, { until: number; result: ReturnType<typeof loadRoomWebinar> }>();
function sharedEvent(slug: string, now: Date) {
  const existing = events.get(slug);
  if (existing && existing.until > now.getTime()) return existing.result;
  if (events.size >= 250) events.clear();
  const result = loadRoomWebinar(slug, now);
  events.set(slug, { until: now.getTime() + 1000, result });
  return result;
}

async function context(req: NextRequest, slug: string, shared = false): Promise<Ctx> {
  const now = new Date();
  const { webinar, demo } = await (shared ? sharedEvent(slug, now) : loadRoomWebinar(slug, now));
  if (!webinar || demo || doorPhase(webinar, now) === "not_room") return { error: NextResponse.json({ error: "Not found" }, { status: 404 }) };
  const db = getAdminClient();
  if (!db) return { error: NextResponse.json({ error: "Not configured" }, { status: 503 }) };
  if (!doorOpen(doorPhase(webinar, now))) return { error: NextResponse.json({ code: "closed" }, { status: 409 }) };
  const cookie = req.cookies.get(ROOM_COOKIE)?.value;
  const pass = shared ? readPass(cookie, webinar.id, process.env.UNSUBSCRIBE_SECRET) : null;
  const person = shared ? pass?.kind === "entry" ? { entryId: pass.id, firstName: "", locale: "en" as const } : null
    : await personFromCookie(db, webinar.id, cookie, process.env.UNSUBSCRIBE_SECRET);
  if (!person) return { error: NextResponse.json({ error: "Come in through the door first.", code: "no_pass" }, { status: 401 }) };
  return { webinar, db, person };
}

const PRIVATE = { "Cache-Control": "private, no-store" };

/** After the response is sent (next/server after); outside a request (tests, scripts) it simply runs. */
function later(task: () => Promise<void>): void {
  try {
    after(task);
  } catch {
    void task();
  }
}

export async function GET(req: NextRequest, { params }: Params) {
  const { slug } = await params;
  try {
    const url = new URL(req.url);
    const mine = url.searchParams.get("mine") === "1";
    const ctx = await context(req, slug, !mine);
    if ("error" in ctx) return ctx.error;
    if (mine) return NextResponse.json({ thread: await loadPrivateThread(ctx.db, ctx.webinar.id, ctx.person.entryId) }, { headers: PRIVATE });
    markSeen(ctx.webinar.id, ctx.person.entryId);
    const snapshot = await viewerCache(ctx.db, ctx.webinar.id).get();
    const rev = url.searchParams.get("rev");
    if (notModified(snapshot, rev !== null && /^\d{1,15}$/.test(rev) ? Number(rev) : null)) return new NextResponse(null, { status: 204, headers: PRIVATE });
    return NextResponse.json(snapshot, { headers: PRIVATE });
  } catch (error) {
    await reportError(error, { where: "webinar class:get" });
    return NextResponse.json({ error: "Could not load the class." }, { status: 500 });
  }
}

export async function POST(req: NextRequest, { params }: Params) {
  const { slug } = await params;
  const body = await readJsonBody(req, 4_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const input = parsed.data;
  try {
    const ctx = await context(req, slug);
    if ("error" in ctx) return ctx.error;
    const { db, webinar, person } = ctx;
    const limited = rateLimit(req, "webinar-class", { limit: 60, windowMs: 60_000, subject: person.entryId });
    if (limited) return limited;
    const cache = () => viewerCache(db, webinar.id).invalidate();
    switch (input.action) {
      case "presence":
        return NextResponse.json({ ok: await recordVideoPresence(db, webinar.id, person.entryId, input.playing) }, { headers: PRIVATE });
      case "line": {
        const r = await postLine(db, webinar.id, person, input.channel, input.text);
        if (!r.ok) return NextResponse.json({ error: r.why, code: r.why }, { status: r.why === "too_many" ? 429 : r.why === "ended" ? 409 : 422 });
        cache();
        if (r.altiDue) {
          later(async () => {
            try {
              await draftAltiAnswer(db, webinar, r.id, askAltiReply);
              cache();
            } catch (error) {
              await reportError(error, { where: "webinar class:alti-draft" });
            }
          });
        }
        return NextResponse.json({ ok: true, id: r.id, held: r.held });
      }
      case "private": {
        const r = await privateChat(db, webinar, person, input.text, askAltiReply);
        if (!r.ok) return NextResponse.json({ error: r.why, code: r.why }, { status: r.why === "too_many" ? 429 : 422 });
        return NextResponse.json({ ok: true, thread: r.thread }, { headers: PRIVATE });
      }
      case "vote":
        if (!(await vote(db, webinar.id, person, input.id, input.on))) return NextResponse.json({ error: "Not a question" }, { status: 404 });
        cache();
        return NextResponse.json({ ok: true });
      case "hand":
        await raiseHand(db, webinar.id, person, input.raise);
        cache();
        return NextResponse.json({ ok: true });
      case "tap":
        await recordTap(db, webinar.id, person, input.kind as (typeof TAP_KINDS)[number]);
        return NextResponse.json({ ok: true });
    }
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  } catch (error) {
    await reportError(error, { where: "webinar class:post" });
    return NextResponse.json({ error: "Could not send. Please try again." }, { status: 500 });
  }
}
