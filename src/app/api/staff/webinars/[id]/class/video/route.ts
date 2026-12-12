import { NextResponse } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { requireCapability } from "@/lib/staff/access";
import { can } from "@/lib/staff/permissions";
import { staffPass, syncRecording } from "@/lib/webinars/classVideo";
import { dailyConfigured, listRecordings, recordingLink } from "@/lib/webinars/daily";
import { loadWebinarById } from "@/lib/webinars/server";

// The class's video for the team (docs/WEBINAR-STEP3.md). webinars.view.
//
//   GET                 { configured, url, token, role }: the teammate's pass. Administrators join
//                       as the host, everyone else as a cohost; both can present and move people.
//   GET ?recordings=1   the class's saved recordings
//   GET ?download=<id>  a short-lived download link for one of them
//   POST                makes the recording match the class ("Record the class", started, not
//                       ended). The studio calls it when a teammate joins the room, because Daily
//                       records only while someone is in it.

type Params = { params: Promise<{ id: string }> };
const uuid = z.string().uuid();
const PRIVATE = { "Cache-Control": "private, no-store" };

export async function GET(req: Request, { params }: Params) {
  const allowed = await requireCapability("webinars.view");
  if (!allowed.ok) return allowed.response;
  const { id } = await params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const webinar = await loadWebinarById(allowed.db, id);
    if (!webinar || !webinar.liveRoom) return NextResponse.json({ error: "Not found" }, { status: 404 });
    if (!dailyConfigured()) return NextResponse.json({ configured: false }, { headers: PRIVATE });
    const url = new URL(req.url);
    if (url.searchParams.get("recordings") === "1") {
      const list = await listRecordings(webinar.id);
      return list.ok ? NextResponse.json({ configured: true, recordings: list.value }, { headers: PRIVATE }) : NextResponse.json({ error: "Daily did not answer.", code: list.code }, { status: 502, headers: PRIVATE });
    }
    const download = url.searchParams.get("download");
    if (download) {
      const link = await recordingLink(webinar.id, download);
      return link.ok ? NextResponse.json({ url: link.value }, { headers: PRIVATE }) : NextResponse.json({ error: "That recording is not available.", code: link.code }, { status: link.code === "not_found" ? 404 : 502, headers: PRIVATE });
    }
    const pass = await staffPass(webinar, { userId: allowed.member.userId, name: allowed.member.name, admin: can(allowed.member.role, "webinars.manage") });
    if (!pass.ok) {
      await reportError(new Error(`daily ${pass.code} ${pass.status ?? ""} ${pass.detail ?? ""}`), { where: "api/staff/webinars/class/video", userId: allowed.member.userId });
      return NextResponse.json({ configured: true, error: "Daily did not give a pass.", code: pass.code }, { status: 502, headers: PRIVATE });
    }
    return NextResponse.json({ configured: true, url: pass.value.url, token: pass.value.token, role: pass.value.role }, { headers: PRIVATE });
  } catch (error) {
    await reportError(error, { where: "api/staff/webinars/class/video:get", userId: allowed.member.userId });
    return NextResponse.json({ error: "The video could not be set up right now." }, { status: 500 });
  }
}

export async function POST(_req: Request, { params }: Params) {
  const allowed = await requireCapability("webinars.view");
  if (!allowed.ok) return allowed.response;
  const { id } = await params;
  if (!uuid.safeParse(id).success) return NextResponse.json({ error: "Not found" }, { status: 404 });
  try {
    const webinar = await loadWebinarById(allowed.db, id);
    if (!webinar || !webinar.liveRoom) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const out = await syncRecording(allowed.db, webinar.id);
    if (out && !out.ok) await reportError(new Error(`daily recording ${out.code} ${out.status ?? ""} ${out.detail ?? ""}`), { where: "api/staff/webinars/class/video:post", userId: allowed.member.userId });
    return NextResponse.json({ recording: out ? (out.ok ? out.value : `failed:${out.code}`) : "not_configured" }, { headers: PRIVATE });
  } catch (error) {
    await reportError(error, { where: "api/staff/webinars/class/video:post", userId: allowed.member.userId });
    return NextResponse.json({ error: "The recording could not be changed right now." }, { status: 500 });
  }
}
