"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icon";
import { OFFER_POLL_MS } from "@/lib/webinars/offer";
import { demoOfferState, OFFER_CHANGED_EVENT, recordDemoTap } from "@/lib/webinars/offerDemo";
import { WEBINAR_PUBLIC_COPY } from "@/lib/webinars/publicCopy";
import type { WebinarPlatform } from "@/lib/webinars/types";

// «Fix my credit» on the class page (docs/WEBINARS.md, «The Fix my credit
// button»): while the class is live and under the replay. Quiet by default;
// when the host turns on «Show the offer now» in the live console it becomes
// prominent for everyone watching: a gentle gold highlight, and on a phone a
// bar that stays at the bottom of the screen. The page asks every 5 seconds
// while the class is live (no realtime in the app); in the demo it reads the
// switch kept in this browser and hears a change in another tab at once.
// The link goes to /webinar/<slug>/empezar, which counts the tap and lands on
// /live; nothing personal is ever in it.

export default function WebinarOffer({
  slug,
  webinarId,
  href,
  phase,
  locale,
  initialShown,
  demo,
  knownName,
  platform,
}: {
  slug: string;
  webinarId: string;
  href: string;
  phase: "live" | "replay";
  locale: "en" | "es";
  initialShown: boolean;
  demo: boolean;
  knownName: string | null;
  platform: WebinarPlatform | null;
}) {
  const c = WEBINAR_PUBLIC_COPY[locale];
  const [shown, setShown] = useState(initialShown);

  useEffect(() => {
    if (demo) {
      const read = () => setShown(demoOfferState(webinarId).shown);
      read();
      const onStorage = () => read();
      window.addEventListener("storage", onStorage);
      window.addEventListener(OFFER_CHANGED_EVENT, onStorage);
      const poll = window.setInterval(read, OFFER_POLL_MS);
      return () => {
        window.removeEventListener("storage", onStorage);
        window.removeEventListener(OFFER_CHANGED_EVENT, onStorage);
        window.clearInterval(poll);
      };
    }
    if (phase !== "live") return;
    let stop = false;
    const ask = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/webinars/offer?slug=${encodeURIComponent(slug)}`, { cache: "no-store" });
        if (!res.ok) return;
        const body = (await res.json()) as { shown?: boolean };
        if (!stop && typeof body.shown === "boolean") setShown(body.shown);
      } catch {
        // Offline for a moment: the next poll asks again.
      }
    };
    const poll = window.setInterval(() => void ask(), OFFER_POLL_MS);
    return () => {
      stop = true;
      window.clearInterval(poll);
    };
  }, [demo, phase, slug, webinarId]);

  const tap = () => {
    // The demo stores nothing on the server: the tap is counted in this browser, as the console and the scorecard read it.
    if (demo) recordDemoTap(webinarId, { phase, platform });
  };

  const cta = (extra: string, testId: string) => (
    <a href={href} onClick={tap} className={`pressable flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-amber-400 px-6 text-center text-[17px] font-semibold leading-tight text-blue-900 hover:bg-amber-300 sm:w-auto ${extra}`} data-testid={testId}>
      {c.offerCta}
      <Icon name="chevron" size={18} className="shrink-0" />
    </a>
  );

  return (
    <>
      <div
        id="offer"
        className={`mt-6 rounded-3xl border p-5 transition-shadow duration-500 ${shown ? "border-amber-300 bg-amber-50 shadow-[0_0_0_4px_rgba(251,191,36,0.35),0_12px_32px_-12px_rgba(18,33,58,0.35)]" : "border-slate-200 bg-white"}`}
        data-testid="webinar-offer"
        data-prominent={shown ? "true" : "false"}
      >
        <p className="font-display text-[20px] font-bold leading-snug text-blue-900">{c.offerTitle}</p>
        <p className="mt-1.5 text-[15.5px] leading-snug text-slate-700">{c.offerBody}</p>
        {knownName && (
          <p className="mt-2 flex items-start gap-2 text-[14.5px] text-slate-700" data-testid="webinar-offer-known">
            <Icon name="check" size={18} className="mt-0.5 shrink-0 text-blue-700" strokeWidth={2.25} />
            {c.offerKnown(knownName)}
          </p>
        )}
        <div className="mt-4">{cta(shown ? "shadow-[0_6px_18px_-6px_rgba(217,119,6,0.7)]" : "", "webinar-offer-cta")}</div>
        {demo && <p className="mt-3 rounded-2xl bg-amber-100/70 px-3 py-2 text-[13px] text-blue-900">{c.offerSample}</p>}
      </div>
      {shown && (
        <>
          {/* On a phone the offer stays in reach at the bottom while they watch; the spacer keeps the page's end visible. */}
          <div className="h-24 sm:hidden" aria-hidden="true" />
          <div className="fixed inset-x-0 bottom-0 z-40 border-t border-amber-300 bg-blue-900/95 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_24px_rgba(18,33,58,0.25)] backdrop-blur sm:hidden" data-testid="webinar-offer-sticky">
            {cta("", "webinar-offer-sticky-cta")}
          </div>
        </>
      )}
    </>
  );
}
