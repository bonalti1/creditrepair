import { NextResponse } from "next/server";
import { reportError } from "@/lib/observability/errors";
import { getAdminClient } from "@/lib/supabase/admin";
import { loadOfferState } from "@/lib/webinars/offerServer";
import { loadPublicWebinar } from "@/lib/webinars/server";

// Is the host showing the offer now? (docs/WEBINARS.md, «The Fix my credit
// button»). The class page asks every few seconds while it is live; the answer
// is one yes or no, nothing about who switched it. Public, so it is cached for
// a few seconds here and at the edge: a class watched by many phones costs the
// database one read per slug every few seconds. In the demo (no database) the
// page reads the switch from the browser instead, and this says "off".

const TTL_MS = 4_000;
const cache = new Map<string, { at: number; shown: boolean }>();

export async function GET(req: Request) {
  const slug = new URL(req.url).searchParams.get("slug") ?? "";
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const headers = { "cache-control": "public, max-age=3, s-maxage=3" };
  const db = getAdminClient();
  if (!db) return NextResponse.json({ shown: false, demo: true }, { headers });
  const hit = cache.get(slug);
  if (hit && Date.now() - hit.at < TTL_MS) return NextResponse.json({ shown: hit.shown }, { headers });
  try {
    const webinar = await loadPublicWebinar(db, slug);
    if (!webinar) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const shown = (await loadOfferState(db, webinar.id)).shown;
    if (cache.size > 500) cache.clear();
    cache.set(slug, { at: Date.now(), shown });
    return NextResponse.json({ shown }, { headers });
  } catch (error) {
    await reportError(error, { where: "api/webinars/offer" });
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
