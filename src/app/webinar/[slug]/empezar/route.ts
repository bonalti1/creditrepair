import { randomUUID } from "crypto";
import { NextResponse } from "next/server";
import { LOCALE_COOKIE, resolveLocale } from "@/lib/i18n/detect";
import { reportError } from "@/lib/observability/errors";
import { rateLimit } from "@/lib/security/rateLimit";
import { getAdminClient } from "@/lib/supabase/admin";
import { demoWebinars } from "@/lib/webinars/demo";
import { isLinkPreview, liveLandingPath, offerPhase, platformParam, REGISTRANT_COOKIE, VISITOR_COOKIE } from "@/lib/webinars/offer";
import { loadOfferState, recordOfferTap, resolveRegistrant } from "@/lib/webinars/offerServer";
import { registrantCookieOptions } from "@/lib/webinars/offerToken";
import { loadPublicWebinar } from "@/lib/webinars/server";
import { phaseOf } from "@/lib/webinars/time";

// «Fix my credit» (docs/WEBINARS.md, «The Fix my credit button»): the
// webinar page's button and the short link the moderator pastes in any stream
// chat (/webinar/<slug>/empezar, ?p=facebook names the platform) both come
// here. It counts the tap (once per browser per webinar; link previews are not
// people), remembers who registered (an httpOnly cookie, from the cookie set
// at registration or the signed ?r= of their reminder's link) and lands on
// /live attributed to the webinar: its id, its campaign tag, utm_source
// webinar and the platform. A registrant from another state goes back to the
// class page, which explains that we serve Texas only. Never a name, a phone
// or an email in a link. In the demo nothing is stored: /live records the tap
// in the browser.

export const dynamic = "force-dynamic";

function cookieOf(req: Request, name: string): string | null {
  for (const part of (req.headers.get("cookie") ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return null;
}

export async function GET(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const url = new URL(req.url);
  const now = new Date();
  const db = getAdminClient();
  const to = (path: string) => {
    const res = NextResponse.redirect(new URL(path, url), 303);
    res.headers.set("cache-control", "no-store");
    res.headers.set("x-robots-tag", "noindex");
    return res;
  };
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return to("/live?src=webinar");
  const webinar = db ? await loadPublicWebinar(db, slug).catch(() => null) : (demoWebinars(now).find((w) => w.slug === slug && w.status !== "draft") ?? null);
  if (!webinar) return to(`/webinar/${slug}`);
  const phase = phaseOf(webinar, now);
  if (phase === "cancelled" || phase === "draft") return to(`/webinar/${slug}`);

  const lang = url.searchParams.get("lang");
  const locale = lang === "es" || lang === "en" ? lang : resolveLocale({ cookie: cookieOf(req, LOCALE_COOKIE), acceptLanguage: req.headers.get("accept-language") }).locale;
  const platform = platformParam(url.searchParams.get("p"));
  const fromLink = url.searchParams.get("r");
  const token = fromLink ?? cookieOf(req, REGISTRANT_COOKIE);
  const registrant = await resolveRegistrant(db, token).catch(async (error) => {
    await reportError(error, { where: "webinar:empezar:registrant" });
    return null;
  });
  const secure = url.protocol === "https:";

  // Another state: the class page says why there is no sign-up (Texas only).
  if (registrant?.served === "out_of_state") {
    const back = to(`/webinar/${slug}?lang=${locale}#offer`);
    if (fromLink) back.cookies.set(REGISTRANT_COOKIE, fromLink, registrantCookieOptions(secure));
    return back;
  }

  const res = to(liveLandingPath(webinar, { platform, locale }));
  if (registrant && token) res.cookies.set(REGISTRANT_COOKIE, token, registrantCookieOptions(secure));

  const visitorId = cookieOf(req, VISITOR_COOKIE);
  const vid = visitorId && /^[0-9a-f-]{36}$/i.test(visitorId) ? visitorId : randomUUID();
  if (vid !== visitorId) res.cookies.set(VISITOR_COOKIE, vid, { httpOnly: true, sameSite: "lax", secure, path: "/", maxAge: 90 * 24 * 3600 });

  // Count the tap: a person, not a link preview, and not a flood from one address.
  if (db && !isLinkPreview(req.headers.get("user-agent")) && !rateLimit(req, "webinar-offer-tap", { limit: 30, windowMs: 60_000 })) {
    try {
      const shown = (await loadOfferState(db, webinar.id)).shown;
      await recordOfferTap(db, { webinarId: webinar.id, visitorId: vid, phase: offerPhase(phase) ?? "before", platform, offerShown: shown, registered: Boolean(registrant), now });
    } catch (error) {
      await reportError(error, { where: "webinar:empezar:tap" });
    }
  }
  return res;
}
