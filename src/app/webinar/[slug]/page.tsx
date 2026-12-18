import type { Metadata } from "next";
import { cookies } from "next/headers";
import Link from "next/link";
import SiteShell from "@/components/site/SiteShell";
import { Container } from "@/components/site/ui";
import WebinarOffer from "@/components/site/WebinarOffer";
import WebinarRegistration from "@/components/site/WebinarRegistration";
import HostDuo from "@/components/site/HostDuo";
import { stateLaw } from "@/lib/compliance/states";
import { PAGE_COPY } from "@/lib/webinars/pageCopy";
import { BRAND } from "@/lib/brand";
import { requestLocale } from "@/lib/i18n/server";
import { siteUrl } from "@/lib/site/routes";
import { isDemoMode } from "@/lib/supabase/config";
import { getAdminClient } from "@/lib/supabase/admin";
import { demoWebinars } from "@/lib/webinars/demo";
import { PLATFORM_NAMES, WEBINAR_PUBLIC_COPY } from "@/lib/webinars/publicCopy";
import { offerFor, offerPhase, platformParam, REGISTRANT_COOKIE, startPath } from "@/lib/webinars/offer";
import { loadOfferState, resolveRegistrant } from "@/lib/webinars/offerServer";
import { loadPublicWebinar } from "@/lib/webinars/server";
import { endsAt, phaseOf, webinarDay, webinarTime } from "@/lib/webinars/time";
import { PLATFORMS, type Webinar } from "@/lib/webinars/types";

// A webinar's public registration page (docs/WEBINARS.md, «Before»). Phone
// first, English and Spanish (the site's language system: ?lang=), the
// website's look with Alti, labelled as the AI assistant. Never "free":
// "Live class · 45 minutes · Register". While the class is live it shows
// where to watch; afterwards, the replay. A draft is never shown. In the demo
// (no database) the sample webinars are shown, and registering stores nothing.
// While live and under the replay: «Fix my credit» (WebinarOffer), which a
// Texas registrant or anyone we don't know sees; a registrant from another
// state sees why not. Who registered comes from the httpOnly cookie set at
// registration or the signed ?r= of their reminder's link, never from a name
// or number in the URL.

export const dynamic = "force-dynamic";

async function findWebinar(slug: string): Promise<{ webinar: Webinar | null; demo: boolean }> {
  const db = getAdminClient();
  if (!db && !isDemoMode()) return { webinar: null, demo: false };
  if (!db) return { webinar: demoWebinars(new Date()).find((w) => w.slug === slug && w.status !== "draft") ?? null, demo: true };
  try {
    return { webinar: await loadPublicWebinar(db, slug), demo: false };
  } catch {
    return { webinar: null, demo: false };
  }
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const { locale } = await requestLocale();
  const { webinar } = await findWebinar(slug);
  const c = WEBINAR_PUBLIC_COPY[locale];
  const title = webinar ? `${locale === "es" ? webinar.title.es : webinar.title.en} · ${BRAND.name}` : `${c.eyebrow} · ${BRAND.name}`;
  return {
    title: { absolute: title },
    description: c.badge(webinar?.durationMinutes ?? 45),
    alternates: { canonical: `${siteUrl()}/webinar/${slug}?lang=${locale}`, languages: { en: `${siteUrl()}/webinar/${slug}?lang=en`, es: `${siteUrl()}/webinar/${slug}?lang=es`, "x-default": `${siteUrl()}/webinar/${slug}` } },
  };
}

export default async function WebinarPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { slug } = await params;
  const sp = await searchParams;
  const { locale } = await requestLocale();
  const c = WEBINAR_PUBLIC_COPY[locale];
  const { webinar, demo } = await findWebinar(slug);

  if (!webinar) {
    return (
      <SiteShell>
        <main>
          <Container narrow className="py-20">
            <p className="text-[18px] text-slate-700" data-testid="webinar-not-found">{c.notFound}</p>
            <Link href="/" className="mt-4 inline-flex min-h-11 items-center font-semibold text-blue-700 hover:underline">
              {BRAND.name}
            </Link>
          </Container>
        </main>
      </SiteShell>
    );
  }

  const phase = phaseOf(webinar, new Date());
  const p = PAGE_COPY[locale];
  const title = (locale === "es" ? webinar.title.es : webinar.title.en) || webinar.title.en;
  const platforms = PLATFORMS.filter((x) => webinar.links[x]);
  const hostFirst = webinar.host.trim().split(/\s+/)[0] ?? webinar.host;
  const withItzel = hostFirst.toLowerCase() === "itzel";
  const lines: Array<readonly [string, string]> = withItzel ? p.talk(hostFirst).map((l) => [l[0]!, l[1]!] as const) : [[p.talkAlone[0], p.talkAlone[1]]];
  const pageLink = `${siteUrl()}/webinar/${webinar.slug}`;
  const seg = (on: boolean) => `flex min-h-[34px] items-center rounded-full px-3.5 py-[7px] text-[13px] font-semibold no-underline ${on ? "bg-white text-[#12213A]" : "text-[#C3CDDB]"}`;
  const open = phase === "upcoming" || phase === "live";

  // «Fix my credit»: live and under the replay.
  const offerAt = offerPhase(phase);
  const db = getAdminClient();
  const fromLink = typeof sp.r === "string" ? sp.r.slice(0, 600) : null;
  const platform = platformParam(typeof sp.p === "string" ? sp.p : null);
  const registrant = offerAt ? await resolveRegistrant(db, fromLink ?? (await cookies()).get(REGISTRANT_COOKIE)?.value ?? null).catch(() => null) : null;
  const offer = offerAt ? offerFor(registrant?.served ?? null) : null;
  const initialShown = offerAt && db ? await loadOfferState(db, webinar.id).then((o) => o.shown).catch(() => false) : false;
  const offerBlock =
    offerAt === null ? null : offer === "out_of_state" ? (
      <p id="offer" className="mt-6 rounded-2xl bg-blue-50 px-4 py-3 text-[15px] leading-snug text-blue-900" data-testid="webinar-offer-out-of-state">
        {c.outOfState(stateLaw(registrant?.known.state ?? "")?.name ?? registrant?.known.state ?? "")}
      </p>
    ) : (
      <WebinarOffer
        slug={webinar.slug}
        webinarId={webinar.id}
        href={startPath(webinar.slug, platform, registrant && fromLink ? fromLink : null)}
        phase={offerAt}
        locale={locale}
        initialShown={initialShown}
        demo={demo}
        knownName={registrant?.known.firstName ?? null}
        platform={platform}
      />
    );

  return (
    <main data-testid="webinar-public" className="min-h-screen bg-[#F5F6F8] text-[#12213A]">
      <section className="relative flex flex-col overflow-hidden text-white lg:min-h-[860px]" style={{ background: "radial-gradient(900px 600px at 78% 45%,#2E3C52 0%,#12213A 62%)" }}>
        <nav className="flex items-center gap-3 px-5 py-[22px] sm:gap-5 lg:px-14">
          <Link href="/" aria-label={BRAND.name}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo/credalti-logo-white.svg" alt={BRAND.name} className="h-[26px] w-auto lg:h-[30px]" />
          </Link>
          <div role="group" aria-label={locale === "es" ? "Idioma" : "Language"} className="ml-auto flex rounded-full border border-white/[0.14] bg-white/[0.08] p-1">
            <a href={`/webinar/${webinar.slug}?lang=en`} className={seg(locale === "en")} aria-current={locale === "en" ? "true" : undefined}>
              EN
            </a>
            <a href={`/webinar/${webinar.slug}?lang=es`} className={seg(locale === "es")} aria-current={locale === "es" ? "true" : undefined}>
              ES
            </a>
          </div>
          {open && (
            <a href="#form" className="hidden rounded-full bg-[#EFB537] px-5 py-[11px] text-[14px] font-semibold text-[#12213A] no-underline sm:inline-flex">
              {p.seat}
            </a>
          )}
        </nav>
        <div className="flex flex-1 flex-col items-center gap-6 px-5 pb-10 lg:flex-row lg:px-14">
          <div className="room-rise flex min-w-0 flex-1 flex-col gap-[22px]">
            <span className="flex items-center gap-2.5 text-[12px] font-semibold tracking-[0.16em] text-[#C3CDDB]" data-testid="webinar-badge">
              <span className="room-dot h-[9px] w-[9px] shrink-0 rounded-full bg-[#EFB537]" />
              {p.kicker(webinar.durationMinutes)}
            </span>
            <h1 className="m-0 font-display text-[38px] font-bold leading-[1.04] tracking-[-0.025em] [text-wrap:balance] sm:text-[48px] lg:text-[58px]">{title}</h1>
            <p className="m-0 max-w-[460px] text-[18px] leading-normal text-[#C3CDDB] lg:text-[20px]">{p.sub}</p>
            <div className="flex flex-wrap gap-2.5">
              {[webinarDay(webinar.startsAt, locale), `${webinarTime(webinar.startsAt, locale)} ${p.texasTime}`, p.languages[webinar.language]].map((chip) => (
                <span key={chip} className="rounded-full border border-white/[0.14] bg-white/[0.08] px-4 py-[9px] text-[14px] font-medium">
                  {chip}
                </span>
              ))}
            </div>
            <div className="mt-1.5 flex flex-wrap gap-3">
              {open && (
                <a href="#form" className="rounded-full bg-[#EFB537] px-[30px] py-4 text-[16px] font-semibold text-[#12213A] no-underline">
                  {p.seat}
                </a>
              )}
              <a href="#learn" className="rounded-full border border-white/20 bg-white/[0.08] px-[26px] py-4 text-[16px] font-semibold text-white no-underline">
                {p.what}
              </a>
            </div>
            <p className="m-0 max-w-[500px] text-[13px] leading-normal text-[#9AA9BE]">{p.fine}</p>
          </div>
          <HostDuo
            lines={lines}
            withItzel={withItzel}
            itzelAlt={locale === "es" ? "Itzel, del equipo de Credalti, con un sobre dorado" : "Itzel, Credalti team, holding a gold envelope"}
            altiTag={`Alti · ${p.ai2}`}
            hostTag={p.hostTag(hostFirst)}
            nextLabel={p.nextLine}
          />
        </div>
      </section>

      {(phase === "live" || phase === "ended" || phase === "cancelled") && (
        <section className="border-b border-[#DFE5EE] bg-white px-5 py-8 lg:px-14" aria-live="polite">
          {phase === "live" && webinar.liveRoom && (
            <div data-testid="webinar-live-room" className="flex flex-wrap items-center gap-4">
              <p className="m-0 flex items-center gap-2 font-display text-[22px] font-bold text-[#B3262B]">
                <span className="room-ldot h-3 w-3 rounded-full bg-[#E5484D]" aria-hidden="true" />
                {c.liveNow}
              </p>
              <Link href={`/webinar/${webinar.slug}/sala`} className="inline-flex min-h-12 items-center rounded-full bg-[#EFB537] px-6 text-[16px] font-semibold text-[#12213A] no-underline">
                {p.openRoom}
              </Link>
            </div>
          )}
          {phase === "live" && !webinar.liveRoom && (
            <div data-testid="webinar-live" className="flex flex-wrap items-center gap-3">
              <p className="m-0 flex items-center gap-2 font-display text-[22px] font-bold text-[#B3262B]">
                <span className="room-ldot h-3 w-3 rounded-full bg-[#E5484D]" aria-hidden="true" />
                {c.liveNow}
              </p>
              {platforms.map((x) => (
                <a key={x} href={webinar.links[x]} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center rounded-full bg-[#EFB537] px-6 text-[16px] font-semibold text-[#12213A] no-underline">
                  {c.join(PLATFORM_NAMES[x])}
                </a>
              ))}
            </div>
          )}
          {phase === "ended" && (
            <div data-testid="webinar-ended">
              {webinar.replayUrl ? (
                <a href={webinar.replayUrl} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-12 items-center rounded-full bg-[#EFB537] px-6 text-[16px] font-semibold text-[#12213A] no-underline" data-testid="webinar-replay">
                  {c.replay}
                </a>
              ) : (
                <p className="m-0 text-[16px] text-[#3A4A63]">{c.replaySoon}</p>
              )}
            </div>
          )}
          {/* «Fix my credit» (docs/WEBINARS.md): live, whether the class is in Credalti's room or on a platform, and under the replay. */}
          {(phase === "live" || phase === "ended") && offerBlock}
          {phase === "cancelled" && <p className="m-0 text-[16px] text-[#3A4A63]">{c.cancelled}</p>}
        </section>
      )}

      <section id="form" className="flex flex-col gap-12 px-5 pb-14 pt-14 lg:flex-row lg:px-14 lg:pt-[72px]">
        <div id="learn" className="flex min-w-0 flex-1 flex-col gap-2.5">
          <span className="text-[12px] font-semibold tracking-[0.16em] text-[#4D5F7A]">{p.learnK}</span>
          <h2 className="m-0 mb-3.5 font-display text-[32px] font-bold leading-[1.1] tracking-[-0.02em] lg:text-[40px]">{p.what}</h2>
          {p.learn.map((l) => (
            <div key={l.n} className="flex gap-5 border-t border-[#DFE5EE] py-[18px]">
              <span className="w-7 font-display text-[15px] font-semibold tabular-nums text-[#8A5C08]">{l.n}</span>
              <span className="text-[16px] leading-normal">
                <strong>{l.h}</strong>
                <br />
                <span className="text-[#4D5F7A]">{l.p}</span>
              </span>
            </div>
          ))}
          {webinar.topic && <p className="m-0 mt-2 text-[15px] text-[#4D5F7A]">{webinar.topic}</p>}
        </div>
        {open ? (
          <WebinarRegistration
            slug={webinar.slug}
            locale={locale}
            demo={demo}
            liveRoom={webinar.liveRoom}
            calendar={{
              title,
              startsAt: webinar.startsAt,
              endsAt: endsAt(webinar),
              link: webinar.liveRoom ? `${pageLink}/sala` : pageLink,
              ics: `/webinar/${webinar.slug}/sala/calendario?lang=${locale}`,
            }}
          />
        ) : (
          <p className="m-0 w-full rounded-[28px] bg-white p-8 text-[16px] text-[#3A4A63] lg:w-[480px]">{phase === "cancelled" ? c.cancelled : c.ended}</p>
        )}
      </section>

      <footer className="flex flex-wrap items-center gap-4 border-t border-[#DFE5EE] px-5 py-5 text-[13px] text-[#4D5F7A] lg:px-14">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/logo/credalti-logo-navy.svg" alt={BRAND.name} className="h-5 w-auto" />
        <span>{p.foot}</span>
        <span className="ml-auto flex gap-4">
          <Link href="/privacidad" className="text-[#4D5F7A] underline underline-offset-2">
            {locale === "es" ? "Privacidad" : "Privacy"}
          </Link>
          <Link href="/terminos" className="text-[#4D5F7A] underline underline-offset-2">
            {locale === "es" ? "Términos" : "Terms"}
          </Link>
        </span>
      </footer>
    </main>
  );
}
