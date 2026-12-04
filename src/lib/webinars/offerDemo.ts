import { offerState, type OfferState, type OfferSwitch, type OfferTap } from "./offer";
import type { WebinarPlatform } from "./types";

// The «Fix my credit» button in the demo (no database): the host's switch and
// the taps made in THIS browser, kept in its storage, so the console, the
// public page and the scorecard move together when a member tries it. Another
// tab sees a change at once (the browser's storage event) or on its next poll.
// Nothing is sent anywhere.

const KEY = "credalti.demo.webinars.offer.v1";
/** Fired in this tab when the demo switch or a tap changes. */
export const OFFER_CHANGED_EVENT = "credalti:webinar-offer";

interface DemoOffer {
  switches: Record<string, OfferSwitch[]>;
  /** Webinar ids tapped in this browser (one each: the same rule as the database). */
  taps: Record<string, { at: string; phase: OfferTap["phase"]; platform: WebinarPlatform | null; offerShown: boolean }>;
}

function read(): DemoOffer {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null") as Partial<DemoOffer> | null;
    return { switches: raw?.switches ?? {}, taps: raw?.taps ?? {} };
  } catch {
    return { switches: {}, taps: {} };
  }
}

function write(state: DemoOffer): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    // Storage blocked: this visit only.
  }
  try {
    window.dispatchEvent(new Event(OFFER_CHANGED_EVENT));
  } catch {
    // No events: the next poll shows it.
  }
}

export function demoOfferState(webinarId: string): OfferState {
  if (typeof window === "undefined") return offerState([]);
  return offerState(read().switches[webinarId] ?? []);
}

export function setDemoOffer(webinarId: string, shown: boolean, by: string): OfferState {
  const s = read();
  const list = [...(s.switches[webinarId] ?? []), { shown, at: new Date().toISOString(), by }];
  write({ ...s, switches: { ...s.switches, [webinarId]: list } });
  return offerState(list);
}

/** «Fix my credit» tapped in this browser (once per webinar). */
export function recordDemoTap(webinarId: string, tap: { phase: OfferTap["phase"]; platform: WebinarPlatform | null }): void {
  if (typeof window === "undefined") return;
  const s = read();
  if (s.taps[webinarId]) return;
  write({ ...s, taps: { ...s.taps, [webinarId]: { at: new Date().toISOString(), phase: tap.phase, platform: tap.platform, offerShown: demoOfferState(webinarId).shown } } });
}

export function demoTapsHere(): OfferTap[] {
  if (typeof window === "undefined") return [];
  return Object.entries(read().taps).map(([webinarId, t]) => ({ webinarId, at: t.at, phase: t.phase, platform: t.platform, offerShown: t.offerShown, registered: false }));
}

export function resetDemoOffer(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    // Nothing kept.
  }
}
