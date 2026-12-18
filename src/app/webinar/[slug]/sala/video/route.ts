import { NextResponse, type NextRequest } from "next/server";
import { reportError } from "@/lib/observability/errors";
import { rateLimit } from "@/lib/security/rateLimit";
import { getAdminClient } from "@/lib/supabase/admin";
import { personFromCookie } from "@/lib/webinars/classServer";
import { recordVideoPresence } from "@/lib/webinars/roomServer";
import { viewerPass } from "@/lib/webinars/classVideo";
import { dailyConfigured } from "@/lib/webinars/daily";
import { demoVideoReady, demoViewerPass } from "@/lib/webinars/demoVideo";
import { doorOpen, doorPhase, ROOM_COOKIE } from "@/lib/webinars/room/door";
import { loadRoomWebinar } from "../load";

// A viewer's pass into the class's video (docs/WEBINAR-STEP3.md). Only
// someone who came through the door (the room's cookie) gets one, and only
// while the door is open. The pass lets them watch; while the team has them
// on stage, it also lets them send their camera and mic. It carries their
// first name and their room entry's id, nothing else.
//
//   GET  →  { url, token, role }   or 204 when the video is not set up (the
//           screen keeps the class's poster and everything else still works)
//
// On the demo (no database) it hands out a watch-only pass to the demo's live
// room (src/lib/webinars/demoVideo.ts) while a host is in it, and 202
// { waiting: true } while none is; 204 when the demo's video isn't set up.

type Params = { params: Promise<{ slug: string }> };
const PRIVATE = { "Cache-Control": "private, no-store" };

export async function GET(req: NextRequest, { params }: Params) {
  const { slug } = await params;
  try {
    const now = new Date();
    const { webinar, demo } = await loadRoomWebinar(slug, now);
    if (!webinar) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (demo) {
      const limited = rateLimit(req, "webinar-video", { limit: 20, windowMs: 60_000 });
      if (limited) return limited;
      if (!demoVideoReady()) return new NextResponse(null, { status: 204, headers: PRIVATE });
      const pass = await demoViewerPass(req.nextUrl.searchParams.get("name") ?? "", now);
      if (!pass.ok) {
        await reportError(new Error(`daily ${pass.code} ${pass.status ?? ""} ${pass.detail ?? ""}`), { where: "webinar video:demo viewer" });
        return NextResponse.json({ error: "The video is not available right now.", code: "video_unavailable" }, { status: 502, headers: PRIVATE });
      }
      if (pass.value === "waiting") return NextResponse.json({ waiting: true }, { status: 202, headers: PRIVATE });
      return NextResponse.json({ url: pass.value.url, token: pass.value.token, role: pass.value.role }, { headers: PRIVATE });
    }
    const phase = doorPhase(webinar, now);
    if (phase === "not_room") return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!doorOpen(phase)) return NextResponse.json({ error: "The room is closed.", code: "closed" }, { status: 409 });
    const db = getAdminClient();
    if (!db) return NextResponse.json({ error: "Not configured" }, { status: 503 });
    const person = await personFromCookie(db, webinar.id, req.cookies.get(ROOM_COOKIE)?.value, process.env.UNSUBSCRIBE_SECRET);
    if (!person) return NextResponse.json({ error: "Come in through the door first.", code: "no_pass" }, { status: 401 });
    const limited = rateLimit(req, "webinar-video", { limit: 20, windowMs: 60_000, subject: person.entryId });
    if (limited) return limited;
    if (!dailyConfigured()) {
      await recordVideoPresence(db, webinar.id, person.entryId, false);
      return new NextResponse(null, { status: 204, headers: PRIVATE });
    }
    const pass = await viewerPass(db, webinar, person, now);
    if (!pass.ok) {
      await recordVideoPresence(db, webinar.id, person.entryId, false);
      await reportError(new Error(`daily ${pass.code} ${pass.status ?? ""} ${pass.detail ?? ""}`), { where: "webinar video:viewer" });
      return NextResponse.json({ error: "The video is not available right now.", code: "video_unavailable" }, { status: 502, headers: PRIVATE });
    }
    return NextResponse.json({ url: pass.value.url, token: pass.value.token, role: pass.value.role }, { headers: PRIVATE });
  } catch (error) {
    await reportError(error, { where: "webinar video:viewer" });
    return NextResponse.json({ error: "The video is not available right now." }, { status: 500 });
  }
}
