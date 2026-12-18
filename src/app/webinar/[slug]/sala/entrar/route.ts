import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { sanitizeAttribution } from "@/lib/ads/capture";
import { reportError } from "@/lib/observability/errors";
import { readJsonBody } from "@/lib/security/body";
import { clientIp, rateLimit } from "@/lib/security/rateLimit";
import { getAdminClient } from "@/lib/supabase/admin";
import { cleanEntry, doorOpen, doorPhase, entryBodySchema, FOLLOWUP_CONSENT, makePass, readPass, ROOM_COOKIE, roomCookie } from "@/lib/webinars/room/door";
import { enterRoom, personForPass, RoomClosed } from "@/lib/webinars/roomServer";
import { loadRoomWebinar } from "../load";

// The door of a live class (docs/WEBINAR-PLAN.md §5, room/door.ts).
//
//   POST  a first name and a phone, or "Continue as Rosa" for the person a
//         reminder link's pass or this device's cookie names; the door's own
//         unticked follow-up box (its version is checked). Public,
//         rate-limited, a strict schema. Open from 30 minutes before the
//         start to the end. The answer never holds the phone. The device gets
//         a signed, http-only cookie for this class's room only.
//         In the demo (no database): checked, nothing stored, no cookie.

export async function POST(req: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const limited = rateLimit(req, "webinar-door", { limit: 20, windowMs: 60_000 });
  if (limited) return limited;
  const { slug } = await params;
  const body = await readJsonBody(req, 4_000);
  if (!body.ok) return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  const parsed = entryBodySchema.safeParse(body.data);
  if (!parsed.success) return NextResponse.json({ error: z.flattenError(parsed.error) }, { status: 400 });
  const input = parsed.data;
  if (input.followupConsent && input.consentVersion !== FOLLOWUP_CONSENT.version) return NextResponse.json({ error: "The consent text changed.", code: "consent_changed" }, { status: 409 });

  const now = new Date();
  try {
    const { webinar, demo } = await loadRoomWebinar(slug, now);
    const phase = webinar ? doorPhase(webinar, now) : "not_room";
    if (!webinar || phase === "not_room") return NextResponse.json({ error: "Not found", code: "not_found" }, { status: 404 });
    if (!doorOpen(phase)) return NextResponse.json({ error: "The door is not open.", code: phase }, { status: 409 });

    const db = demo ? null : getAdminClient();
    const secret = process.env.UNSUBSCRIBE_SECRET;
    if (!demo && (!db || !secret?.trim())) return NextResponse.json({ error: "Room access is unavailable.", code: "unavailable" }, { status: 503 });
    let who: { firstName: string; phone: string } | null = null;
    if (input.known) {
      const pass = readPass(input.pass, webinar.id, secret) ?? readPass(req.cookies.get(ROOM_COOKIE)?.value, webinar.id, secret);
      const person = db && pass ? await personForPass(db, webinar.id, pass) : null;
      if (!person) return NextResponse.json({ error: "Type your name and phone.", code: "unknown" }, { status: 422 });
      who = person;
    } else {
      const clean = cleanEntry(input.firstName, input.phone);
      if (!clean.ok) return NextResponse.json({ error: "Some answers need a fix.", code: "invalid", problems: clean.problems }, { status: 422 });
      who = clean;
    }
    if (!db) return NextResponse.json({ ok: true, live: false, firstName: who.firstName, phase });

    const result = await enterRoom(db, webinar, { firstName: who.firstName, phone: who.phone, locale: input.locale, followupConsent: input.followupConsent, attribution: sanitizeAttribution(input.attribution) }, { ip: clientIp(req), userAgent: req.headers.get("user-agent") }, now);
    const res = NextResponse.json({ ok: true, live: true, firstName: result.firstName, returning: result.returning, phase });
    if (secret) res.cookies.set(roomCookie(webinar, makePass("entry", result.entryId, webinar.id, secret), now, process.env.NODE_ENV === "production"));
    return res;
  } catch (error) {
    if (error instanceof RoomClosed) return NextResponse.json({ error: "The class has ended.", code: "ended" }, { status: 409 });
    await reportError(error, { where: "webinar door" });
    return NextResponse.json({ error: "Could not let you in. Please try again." }, { status: 500 });
  }
}
