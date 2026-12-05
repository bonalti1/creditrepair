import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import SiteShell from "@/components/site/SiteShell";
import { Container } from "@/components/site/ui";

import RoomClass from "@/components/site/RoomClass";
import { humanHelpHref } from "@/lib/ux/humanHelp";
import { AFFILIATE_DISCLOSURE, MONITORING_OFFER } from "@/lib/monitoring/offer";
import { BRAND } from "@/lib/brand";
import { requestLocale } from "@/lib/i18n/server";
import { getAdminClient } from "@/lib/supabase/admin";
import { doorPhase, maskPhone, readPass, ROOM_COOKIE } from "@/lib/webinars/room/door";
import { DOOR_COPY } from "@/lib/webinars/room/doorCopy";
import { personForPass } from "@/lib/webinars/roomServer";
import { endsAt, webinarTime, webinarWhen } from "@/lib/webinars/time";
import { loadRoomWebinar } from "./load";

// The one link of a live class (docs/WEBINAR-PLAN.md §5): /webinar/<slug>/sala.
// The door asks for a first name and a phone; a reminder link's pass (?r=) or
// this device's cookie lets a known person tap "Continue as Rosa (•••• 0142)"
// instead, and the full phone never reaches the page. Before the door opens:
// a countdown and "add to calendar"; inside: the lobby until the start, then
// the class (the video comes in step 2). Never indexed.

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await requestLocale();
  return { title: { absolute: `${DOOR_COPY[locale].eyebrow} · ${BRAND.name}` }, robots: { index: false, follow: false } };
}

export default async function RoomPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ r?: string | string[] }> }) {
  const [{ slug }, sp, { locale }] = await Promise.all([params, searchParams, requestLocale()]);
  const c = DOOR_COPY[locale];
  const now = new Date();
  const { webinar, demo } = await loadRoomWebinar(slug, now);

  if (!webinar || doorPhase(webinar, now) === "not_room") {
    return (
      <SiteShell>
        <main>
          <Container narrow className="py-20">
            <p className="text-[18px] text-slate-700" data-testid="room-not-found">{c.notFound}</p>
            <Link href="/" className="mt-4 inline-flex min-h-11 items-center font-semibold text-blue-700 hover:underline">
              {BRAND.name}
            </Link>
          </Container>
        </main>
      </SiteShell>
    );
  }

  // Who the link or this device already knows: a first name and the last 4 digits, nothing more.
  const secret = process.env.UNSUBSCRIBE_SECRET;
  const linkPass = typeof sp.r === "string" ? sp.r : null;
  const pass = readPass(linkPass, webinar.id, secret) ?? readPass((await cookies()).get(ROOM_COOKIE)?.value, webinar.id, secret);
  const db = demo ? null : getAdminClient();
  let known: { firstName: string; masked: string } | null = null;
  if (db && pass) {
    try {
      const person = await personForPass(db, webinar.id, pass);
      if (person) known = { firstName: person.firstName, masked: maskPhone(person.phone) };
    } catch {
      known = null;
    }
  }

  return (
    <main data-testid="room-page">
        <RoomClass
          slug={webinar.slug}
          locale={locale}
          title={(locale === "es" ? webinar.title.es : webinar.title.en) || webinar.title.en}
          host={webinar.host}
          when={webinarWhen(webinar.startsAt, locale)}
          startsAt={webinar.startsAt}
          endsAt={endsAt(webinar)}
          serverNow={now.toISOString()}
          initialPhase={doorPhase(webinar, now)}
          known={known}
          pass={known && linkPass ? linkPass : null}
          demo={demo}
          time={webinarTime(webinar.startsAt, locale)}
          classProps={{
            host: webinar.host,
            demo,
            links: {
              upload: `/live?src=webinar&kw=${encodeURIComponent(webinar.keyword)}&c=${encodeURIComponent(webinar.campaignTag ?? webinar.slug)}`,
              report: MONITORING_OFFER.signupUrl,
              reportProvider: MONITORING_OFFER.providerName,
              call: humanHelpHref(locale),
              signup: `/registro?utm_source=webinar&utm_medium=room&utm_campaign=${encodeURIComponent(webinar.campaignTag ?? webinar.slug)}`,
              disclosure: AFFILIATE_DISCLOSURE[locale],
            },
          }}
        />
    </main>
  );
}
