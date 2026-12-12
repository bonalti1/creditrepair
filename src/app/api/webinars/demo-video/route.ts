import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { reportError } from "@/lib/observability/errors";
import { rateLimit } from "@/lib/security/rateLimit";
import { isDemoMode } from "@/lib/supabase/config";
import { demoHostPass, demoRecording, demoRecordingLink, demoRecordings, demoVideoReady, hostCodeMatches } from "@/lib/webinars/demoVideo";

// The demo's live room, host side (src/lib/webinars/demoVideo.ts). Only on a
// site without the database; everything but GET needs the host code.
//
//   GET                               { ready }: whether the demo's live video is set up
//   POST { code, action: "pass", name }       the host's pass
//   POST { code, action: "record", on }       start or stop the recording
//   POST { code, action: "recordings" }       the room's recordings
//   POST { code, action: "download", id }     a download link

const PRIVATE = { "Cache-Control": "private, no-store" };
const body = z.discriminatedUnion("action", [
  z.object({ action: z.literal("pass"), code: z.string().max(200), name: z.string().max(60).optional() }),
  z.object({ action: z.literal("record"), code: z.string().max(200), on: z.boolean() }),
  z.object({ action: z.literal("recordings"), code: z.string().max(200) }),
  z.object({ action: z.literal("download"), code: z.string().max(200), id: z.string().max(80) }),
]);

export async function GET() {
  if (!isDemoMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ready: demoVideoReady() }, { headers: PRIVATE });
}

export async function POST(req: NextRequest) {
  if (!isDemoMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const limited = rateLimit(req, "demo-video", { limit: 12, windowMs: 60_000 });
  if (limited) return limited;
  if (!demoVideoReady()) return NextResponse.json({ ready: false }, { status: 503, headers: PRIVATE });
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Bad request" }, { status: 400 });
  const input = parsed.data;
  if (!hostCodeMatches(input.code)) return NextResponse.json({ error: "That host code isn't right.", code: "wrong_code" }, { status: 403, headers: PRIVATE });
  try {
    if (input.action === "pass") {
      const pass = await demoHostPass(input.name ?? "Host");
      if (!pass.ok) {
        await reportError(new Error(`daily ${pass.code} ${pass.status ?? ""} ${pass.detail ?? ""}`), { where: "api/webinars/demo-video:pass" });
        return NextResponse.json({ error: "Daily did not give a pass.", code: pass.code }, { status: 502, headers: PRIVATE });
      }
      return NextResponse.json({ url: pass.value.url, token: pass.value.token, role: pass.value.role }, { headers: PRIVATE });
    }
    if (input.action === "record") {
      const out = await demoRecording(input.on);
      return NextResponse.json({ recording: out.ok ? out.value : `failed:${out.code}` }, { headers: PRIVATE });
    }
    if (input.action === "recordings") {
      const list = await demoRecordings();
      return list.ok ? NextResponse.json({ recordings: list.value }, { headers: PRIVATE }) : NextResponse.json({ error: "Daily did not answer.", code: list.code }, { status: 502, headers: PRIVATE });
    }
    const link = await demoRecordingLink(input.id);
    return link.ok ? NextResponse.json({ url: link.value }, { headers: PRIVATE }) : NextResponse.json({ error: "That recording is not available.", code: link.code }, { status: link.code === "not_found" ? 404 : 502, headers: PRIVATE });
  } catch (error) {
    await reportError(error, { where: "api/webinars/demo-video" });
    return NextResponse.json({ error: "The video could not be set up right now." }, { status: 500 });
  }
}
