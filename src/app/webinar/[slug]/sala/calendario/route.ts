import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/site/routes";
import { icsFor, roomUrl } from "@/lib/webinars/room/door";
import { loadRoomWebinar } from "../load";

// "Add to calendar" for a live class: an .ics with the class's one link and nothing personal.

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const now = new Date();
  const { webinar } = await loadRoomWebinar(slug, now);
  if (!webinar || webinar.status !== "published") return NextResponse.json({ error: "Not found" }, { status: 404 });
  const locale = new URL(req.url).searchParams.get("lang") === "en" ? "en" : "es";
  // A class in our room links to its room; any other class links to its page.
  const link = webinar.liveRoom ? roomUrl(siteUrl(), webinar.slug) : `${siteUrl().replace(/\/+$/, "")}/webinar/${webinar.slug}`;
  return new NextResponse(icsFor(webinar, link, locale, now), {
    headers: { "content-type": "text/calendar; charset=utf-8", "content-disposition": `attachment; filename="${webinar.slug}.ics"`, "cache-control": "no-store" },
  });
}
