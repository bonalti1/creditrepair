import { NextResponse } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { requireCapability } from "@/lib/staff/access";
import { can } from "@/lib/staff/permissions";
import { roomPresence } from "@/lib/webinars/daily";
import { doorOpen, doorPhase } from "@/lib/webinars/room/door";
import { syncRecording } from "@/lib/webinars/classVideo";
import { ADMIN_ONLY, invalidateViewers, loadStaffView, staffAction, type StaffAction } from "@/lib/webinars/classServer";
import { loadWebinarById } from "@/lib/webinars/server";

// The class, for the team running it (docs/WEBINAR-STEP2.md): the host studio
// and Itzel's screen with Alti's inbox. Any number of teammates can have it
// open at once; each screen asks every 2 seconds and gets the same state.
//
//   GET ?rev=<n>  everything (drafts, needs a person, held lines, chat,
//                 questions, hands, counts), or 204 when nothing changed.  webinars.view
//   POST          one action (classServer.ts StaffAction): approve, edit, skip,
//                 hide, answer, reply, put on air, post, start, end, steps, the
//                 next-step card, the stage, recording. webinars.view. Alti's
//                 autopilot (one switch for every class): webinars.manage.

type Params = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();
const text = z.string().max(1200);

const actionSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("approve"), id: uuid, text: text.optional() }),
  z.object({ action: z.literal("skip"), id: uuid }),
  z.object({ action: z.literal("hide"), id: uuid }),
  z.object({ action: z.literal("answered"), ids: z.array(uuid).max(200), value: z.boolean() }),
  z.object({ action: z.literal("on_air"), text: z.string().max(500).nullable(), count: z.number().int().min(0).max(100000).optional() }),
  z.object({ action: z.literal("step"), step: z.number().int().min(0).max(50) }),
  z.object({ action: z.literal("next_step"), show: z.boolean() }),
  z.object({ action: z.literal("hand"), entryId: uuid, state: z.enum(["raised", "on_stage", "down"]) }),
  z.object({ action: z.literal("reply"), entryId: uuid, text }),
  z.object({ action: z.literal("handled"), entryId: uuid }),
  z.object({ action: z.literal("post"), text }),
  z.object({ action: z.literal("autopilot"), on: z.boolean() }),
  z.object({ action: z.literal("record_class"), on: z.boolean() }),
  z.object({ action: z.literal("start") }),
  z.object({ action: z.literal("end") }),
]);

export async function GET(req: Request, { params }: Params) {
  const allowed = await requireCapability("webinars.view");
  if (!allowed.ok) return allowed.response;
  const { id } = await params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const webinar = await loadWebinarById(allowed.db, id);
    if (!webinar || !webinar.liveRoom) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const view = await loadStaffView(allowed.db, webinar);
    const rev = new URL(req.url).searchParams.get("rev");
    const headers = { "Cache-Control": "private, no-store" };
    // The viewers count and the autopilot switch live outside the revision: send them when either moved.
    const tag = `${view.revision}.${view.viewers}.${view.autopilot.on ? 1 : 0}.${view.recordClass ? 1 : 0}`;
    if (rev === tag) return new NextResponse(null, { status: 204, headers });
    return NextResponse.json({ ...view, tag, admin: can(allowed.member.role, "webinars.manage"), me: allowed.member.name }, { headers });
  } catch (error) {
    await reportError(error, { where: "api/staff/webinars/class:get", userId: allowed.member.userId });
    return NextResponse.json({ error: "The class could not be read right now." }, { status: 500 });
  }
}

export async function POST(req: Request, { params }: Params) {
  const allowed = await requireCapability("webinars.view");
  if (!allowed.ok) return allowed.response;
  const { id } = await params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await readJsonBody(req, 8_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = actionSchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  const action = parsed.data as StaffAction;
  const admin = can(allowed.member.role, "webinars.manage");
  if (ADMIN_ONLY.has(action.action) && !admin) return NextResponse.json({ error: "Only an administrator can switch this.", code: "admin_only" }, { status: 403 });
  try {
    const webinar = await loadWebinarById(allowed.db, id);
    if (!webinar || !webinar.liveRoom) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (action.action === "start") {
      // Check the exact room, not merely whether a provider key exists. A
      // moderator may start on behalf of a teammate already presenting.
      if (!doorOpen(doorPhase(webinar, new Date()))) return NextResponse.json({ code: "closed" }, { status: 409 });
      if (!process.env.UNSUBSCRIBE_SECRET?.trim()) return NextResponse.json({ code: "no_pass" }, { status: 503 });
      const presence = await roomPresence(webinar.id);
      if (!presence.ok) return NextResponse.json({ code: "video_offline" }, { status: 503 });
      const ids = new Set(presence.value.ids);
      const { data: team, error } = await allowed.db.from("staff_members").select("user_id").eq("active", true);
      if (error || !team?.some(staff => ids.has(staff.user_id))) return NextResponse.json({ code: "no_host" }, { status: 409 });
    }
    const result = await staffAction(allowed.db, webinar, { name: allowed.member.name, admin }, action);
    if (!result.ok) return NextResponse.json({ error: result.code, code: result.code }, { status: result.status });
    invalidateViewers(webinar.id);
    // The video room's recording follows the class: start, end and "Record the class" (docs/WEBINAR-STEP3.md).
    let recording: string | undefined;
    if (action.action === "start" || action.action === "end" || action.action === "record_class") {
      const out = await syncRecording(allowed.db, webinar.id).catch(() => null);
      recording = out ? out.ok ? out.value : `failed:${out.code}` : "unconfirmed";
      if (out && !out.ok) await reportError(new Error(`daily recording ${out.code} ${out.status ?? ""} ${out.detail ?? ""}`), { where: "api/staff/webinars/class:recording", userId: allowed.member.userId });
    }
    return NextResponse.json({ ok: true, recording });
  } catch (error) {
    await reportError(error, { where: "api/staff/webinars/class:post", userId: allowed.member.userId });
    return NextResponse.json({ error: "That did not go through. Try again." }, { status: 500 });
  }
}
