import { readFileSync } from "node:fs";
import { createElement, type ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import DiyOfferProvider from "@/components/service/DiyOfferProvider";
import OptionComparison from "@/components/service/OptionComparison";
import VideoView from "@/components/live/VideoView";
import OptionsSection from "@/components/site/OptionsSection";
import PayTimeline from "@/components/site/PayTimeline";
import { Comparison, TrustSection } from "@/components/site/sections";
import { CtaGroup } from "@/components/site/ui";
import { coachSystemPrompt } from "@/lib/coach/systemPrompt";
import { checkClaimGuardrails, checkMarketingCopy } from "@/lib/compliance/guardrails";
import { MARKETING, marketingStrings } from "@/lib/i18n/marketing";
import { launchReport } from "@/lib/launch/status";
import { demoLaunchFacts } from "@/lib/launch/demo";
import { LIVE_COPY as LIVE_PAGE_COPY, VIDEO_COPY } from "@/lib/live/copy";
import { offeredPackages, PACKAGE_TEXT } from "@/lib/live/packages";
import { LIVE_TEXT } from "@/lib/live/text";
import { inviteMessage, linkOption, parseInvite, salesRules } from "@/lib/sales/invite";
import { STARTER_GUIDES } from "@/lib/seo/starters";
import {
  DIY_LAUNCH_OFF,
  DIY_LAUNCH_TEXT,
  diyGateMissing,
  diyLaunchState,
  diySignable,
  encodeDemoDiyCookie,
  NOT_LAUNCHED_BADGE,
  offerableOption,
  offeredOptions,
  parseDemoDiyCookie,
} from "@/lib/service/diyLaunch";
import { COMPLETE_ONLY_NOTE, COMPLETE_SECTION_TEXT, SERVICE_OPTIONS } from "@/lib/service/options";
import { allSignupLines, SIGNUP_COPY, transcript } from "@/lib/signup/copy";
import { currentQuestion, newProgress } from "@/lib/signup/steps";
import { askLibrary, askSystemPrompt, libraryAnswer, replyProblem } from "@/lib/site/askAlti";
import { SITE_COPY, SITE_COPY_WITH_DIY, siteCopy, siteStrings } from "@/lib/site/copy";
import { LIVE_COPY, liveCopy } from "@/lib/site/live";
import { WEBINAR_PUBLIC_COPY } from "@/lib/webinars/publicCopy";
import { sampleReminderTexts } from "@/lib/webinars/reminders";
import { allScriptLines, PRICE_PLACEHOLDER } from "@/lib/webinars/scripts";
import { longSentences } from "@/lib/ux/plainLanguage";

// «Offer Credalti DIY to the public» (migration 0049, docs/SERVICE-OPTIONS.md,
// «Launch: only Credalti Complete»). The owner's decision: at launch only
// Credalti Complete is sold. With the switch OFF, nothing the public or a
// client reads names DIY, offers a comparison, or hints at a cheaper option.
// With it ON, everything is as it was (the other suites keep the On state).

const LOCALES = ["en", "es"] as const;

/** Credalti DIY by any name, or the lines that only make sense beside it. */
const DIY = /\bDIY\b|hazlo t[uú]\b|do[- ]it[- ]yourself|lo haces t[uú]|start with diy|upgrade anytime|cambia a complete|dos opciones|two options|two packages|dos paquetes|either package|cualquiera de los dos paquetes|faster path|camino m[aá]s r[aá]pido|cheaper|m[aá]s barat/i;

/** Every string in a value; keys named `withDiy` (the On-only overlays) are skipped. */
function strings(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (typeof value === "function") {
    try {
      strings((value as (...a: unknown[]) => unknown)("Rosa", "Texas"), out);
    } catch {
      // a function that needs real arguments: its words are covered elsewhere
    }
  } else if (Array.isArray(value)) value.forEach((v) => strings(v, out));
  else if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) if (k !== "withDiy" && k !== "url") strings(v, out);
  return out;
}

/** The product's name only (Alti's instructions say «never mention a cheaper option», which is fine). */
const DIY_NAME = /\bDIY\b|hazlo t[uú]\b|do[- ]it[- ]yourself/i;

const noDiy = (lines: readonly string[], where: string) => {
  for (const line of lines) expect(line, `${where}: ${line}`).not.toMatch(DIY);
};

const html = (el: ReactElement, offered = false) => renderToStaticMarkup(createElement(DiyOfferProvider, { offered, children: el }));
/** The visible text of rendered markup (tags and attributes removed). */
const text = (markup: string) => markup.replace(/<[^>]+>/g, " ").replace(/&#x27;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ");

describe("the switch: Off by default, never bypasses the attorney", () => {
  it("is off with no record, follows the newest change, and the demo cookie round-trips", () => {
    expect(DIY_LAUNCH_OFF.offered).toBe(false);
    expect(diyLaunchState([]).offered).toBe(false);
    const state = diyLaunchState([
      { offered: true, at: "2026-12-01T15:00:00.000Z", by: "Carmen" },
      { offered: false, at: "2026-12-02T15:00:00.000Z", by: "Luis" },
    ]);
    expect(state.offered).toBe(false);
    expect(state.last).toMatchObject({ by: "Luis" });
    expect(parseDemoDiyCookie(null).offered).toBe(false);
    expect(parseDemoDiyCookie("garbage%%").offered).toBe(false);
    const cookie = encodeDemoDiyCookie({ offered: true, at: "2026-12-04T10:00:00.000Z", by: "Carmen Ruiz" });
    expect(parseDemoDiyCookie(cookie)).toMatchObject({ offered: true, last: { by: "Carmen Ruiz", at: "2026-12-04T10:00:00.000Z" } });
  });

  it("Off: only Complete is offered, and a DIY link, choice or invitation becomes Complete; a signed DIY client keeps DIY", () => {
    expect(offeredOptions(false)).toEqual(["full_service"]);
    expect(offeredOptions(true)).toEqual(SERVICE_OPTIONS);
    expect(offeredPackages(false)).toEqual(["complete"]);
    expect(offerableOption("diy", false)).toBe("full_service");
    expect(offerableOption("diy", false, "diy")).toBe("diy");
    expect(offerableOption("diy", true)).toBe("diy");
    expect(offerableOption(null, false)).toBeNull();
    const q = (s: string) => new URLSearchParams(s);
    expect(linkOption(q("option=diy"))).toBe("full_service");
    expect(linkOption(q("o=diy"))).toBe("full_service");
    expect(linkOption(q("o=diy"), true)).toBe("diy");
    expect(parseInvite(q("n=Rosa&o=diy"))?.option).toBe("full_service");
  });

  it("DIY is signable only with the switch on AND the attorney gate met", () => {
    const met = { agreementApproved: true, planApproved: true };
    expect(diySignable(false, met)).toBe(false);
    expect(diySignable(true, met)).toBe(true);
    expect(diySignable(true, { agreementApproved: false, planApproved: true })).toBe(false);
    expect(diySignable(true, { agreementApproved: true, planApproved: null })).toBe(false);
    expect(diyGateMissing({ agreementApproved: false, planApproved: false })).toEqual(["agreement", "plan"]);
    // The signing routes apply the switch first, then readiness (the attorney gate) still decides.
    for (const route of ["src/app/api/agreement/sign/route.ts", "src/app/api/agreement/acknowledge/route.ts", "src/app/api/agreement/route.ts"]) {
      const src = readFileSync(route, "utf8");
      expect(src, route).toMatch(/offerableOption\(choice\.chosen \?\? choice\.option, await diyOffered\(\), choice\.signed\)/);
    }
    expect(readFileSync("src/app/api/agreement/sign/route.ts", "utf8")).toMatch(/agreementReadiness\(\{ terms, state: signing\.state \}\)/);
    expect(readFileSync("src/app/api/service-option/route.ts", "utf8")).toMatch(/diy_not_offered/);
  });

  it("is switched by administrators only, on the server, and recorded with who and when", () => {
    const route = readFileSync("src/app/api/staff/diy-launch/route.ts", "utf8");
    expect(route).toMatch(/requireCapability\("billing\.plans"\)/);
    const sql = readFileSync("supabase/migrations/0049_diy_launch.sql", "utf8");
    expect(sql).toMatch(/enable row level security/);
    expect(sql).toMatch(/staff_role\(\) = 'admin' and changed_by = auth\.uid\(\)/);
    expect(sql).toMatch(/control_append_only/);
    // Read per request (no NEXT_PUBLIC_ variable, no rebuild).
    const server = readFileSync("src/lib/service/diyLaunchServer.ts", "utf8");
    expect(server).not.toMatch(/NEXT_PUBLIC_DIY_PUBLIC|NEXT_PUBLIC_OFFER_DIY/);
    expect(readFileSync("src/app/layout.tsx", "utf8")).toMatch(/<DiyOfferProvider offered=\{offered\}>/);
  });

  it("its words, in both languages, pass the claim rules and keep sentences short", () => {
    for (const l of LOCALES) {
      const lines = strings(DIY_LAUNCH_TEXT).filter((_, i) => i % 2 === (l === "en" ? 0 : 1));
      expect(lines.length).toBeGreaterThan(5);
    }
    expect(NOT_LAUNCHED_BADGE.en).toBe("Not launched · hidden from clients");
    const all = [...strings(DIY_LAUNCH_TEXT), ...strings(COMPLETE_SECTION_TEXT), ...strings(COMPLETE_ONLY_NOTE)];
    for (const line of all) {
      expect(checkClaimGuardrails(line, "full_service"), line).toEqual([]);
      expect(line, line).not.toMatch(/\bfree\b|gratis|Georgia|\bSMS\b/i);
    }
  });
});

describe("with the switch OFF, nothing public or client-facing names DIY", () => {
  for (const locale of LOCALES) {
    it(`${locale}: the website's words (home, pricing, FAQ, comparison, about, Ask Alti's library)`, () => {
      noDiy(siteStrings(locale), "site");
      noDiy(strings(liveCopy(locale, false)), "site/live");
      noDiy(askLibrary(locale).flatMap((e) => [e.q, e.a]), "askLibrary");
      expect(siteCopy(locale, false)).toBe(SITE_COPY[locale]);
      expect(SITE_COPY[locale].home.compare.rows[0]!.facts).not.toContain("diy-subscription-after-window");
      // Complete's rule, word for word, and never anything before the work.
      expect(SITE_COPY[locale].faq.items.find((q) => /When am I charged|Cuándo me cobran/.test(q.q))!.a).toMatch(locale === "en" ? /each month right after your letters are mailed/ : /cada mes justo después de enviar tus cartas/);
      for (const line of siteStrings(locale)) {
        expect(checkMarketingCopy(line, "full_service"), line).toEqual([]);
        expect(checkClaimGuardrails(line, "full_service"), line).toEqual([]);
      }
      expect(longSentences(siteStrings(locale)).map((s) => s.sentence)).toEqual([]);
    });

    it(`${locale}: the signup chat, /live, the video page, the classes and their reminders`, () => {
      noDiy(allSignupLines(locale), "signup");
      noDiy(strings(LIVE_PAGE_COPY[locale]), "live/copy");
      noDiy(strings(VIDEO_COPY[locale]), "video");
      noDiy([PACKAGE_TEXT[locale].chargesComplete, ...strings(PACKAGE_TEXT[locale].complete)], "packages");
      noDiy(strings(WEBINAR_PUBLIC_COPY[locale]), "webinar page");
      noDiy(sampleReminderTexts().filter((r) => r.locale === locale).map((r) => r.text), "reminders");
      noDiy(allScriptLines(locale, { keyword: "CREDIT", signupLink: "https://x/registro", pageLink: "https://x/webinar/a", startLink: "https://x/webinar/a/empezar", whatsapp: null, prices: { complete: PRICE_PLACEHOLDER, diy: PRICE_PLACEHOLDER } }), "webinar scripts");
      noDiy([...strings(LIVE_TEXT[locale].script.stepsComplete), LIVE_TEXT[locale].fit.chargesComplete], "video script");
      noDiy(marketingStrings(locale), "marketing");
      noDiy(strings(MARKETING[locale]), "marketing");
    });

    it(`${locale}: Alti (website and app), sales' rules and invitations, the SEO guides`, () => {
      const prompt = askSystemPrompt(false);
      expect(prompt).not.toMatch(DIY_NAME);
      expect(prompt).toMatch(/never mention or suggest any other option/);
      expect(coachSystemPrompt("full_service", locale)).not.toMatch(DIY_NAME);
      noDiy([...salesRules(locale, false).may], "sales may say");
      noDiy([inviteMessage({ name: "Rosa" }, "https://x/onboarding", locale), inviteMessage({ name: "Rosa", option: "full_service" }, "https://x/onboarding", locale)], "invite");
      noDiy(strings(STARTER_GUIDES), "seo guides");
      // A model reply that names DIY is replaced while it is not offered.
      expect(replyProblem("You could also try Credalti DIY, a monthly subscription.")).toBe("diy_not_offered");
      expect(replyProblem("You could also try Credalti DIY, a monthly subscription.", { diy: true })).toBeNull();
      // Asking about the difference finds no DIY answer.
      const match = libraryAnswer("What is the difference between Complete and DIY?", locale);
      expect(match?.a ?? "").not.toMatch(DIY);
    });
  }

  it("the signup chat skips the option step and never shows a DIY line", () => {
    const p = { ...newProgress("CR-ABCDE", null), path: "chat" as const, answers: { firstName: "Rosa", goal: "mortgage" as const, state: "TX", lastName: "Martínez", idType: "ssn" as const, email: "" }, signedIn: true, identity: "done" as const, reportSeen: true, presetOption: "diy" as const };
    expect(currentQuestion(p)).toBe("plan");
    for (const locale of LOCALES) noDiy(transcript(p, locale, { demo: true, monitoring: { provider: null, price: "$30" } }).map((l) => l.text), "transcript");
    expect(SIGNUP_COPY.en.choose.lead).toBe("Either way, Credalti Complete is charged each month right after your letters are mailed, never before the work.");
  });
});

describe("with the switch OFF, the rendered pieces show Complete alone", () => {
  const noPrices = { full_service: null, diy: null };

  for (const locale of LOCALES) {
    it(`${locale}: the website's option section is one Complete card, with no comparison`, async () => {
      const section = await OptionsSection({ locale, diy: false });
      const out = renderToStaticMarkup(section);
      expect(out).toContain('data-testid="option-single"');
      expect(out).not.toContain('data-testid="option-diy"');
      expect(out).toContain("/registro?o=complete");
      expect(out).not.toContain("o=diy");
      expect(text(out)).not.toMatch(DIY);
      expect(text(out)).toContain(COMPLETE_SECTION_TEXT[locale].title);
      // On: the comparison, as before.
      const on = renderToStaticMarkup(await OptionsSection({ locale, diy: true }));
      expect(on).toContain('data-testid="option-diy"');
      expect(text(on)).toMatch(/Credalti DIY/);
    });

    it(`${locale}: the comparison component, the home sections, the calls to action and the pay timeline`, () => {
      const single = html(createElement(OptionComparison, { locale, prices: noPrices, monitoring: "", options: ["full_service"], onChoose: () => undefined }));
      expect(text(single)).not.toMatch(DIY);
      const pieces = [
        html(createElement(TrustSection, { locale })),
        html(createElement(Comparison, { locale })),
        html(createElement(CtaGroup, { locale })),
        html(createElement(PayTimeline, { locale, sets: [{ id: "rule", name: "Rule", events: [] }] })),
      ];
      for (const out of pieces) expect(text(out)).not.toMatch(DIY);
      expect(text(html(createElement(CtaGroup, { locale, diy: true }), true))).toMatch(/DIY/);
    });

    it(`${locale}: the private video page offers only «Get started · Complete»`, () => {
      const page = {
        state: "ok" as const,
        videoId: "v1",
        src: "https://example.com/v.mp4",
        firstName: "Rosa",
        locale,
        expiresAt: "2026-12-18T00:00:00.000Z",
        startHref: { complete: "/onboarding?n=Rosa&option=complete", diy: "/onboarding?n=Rosa&option=diy" },
      };
      const off = html(createElement(VideoView, { page, token: "t", whatsapp: null }));
      expect(off).toContain('data-testid="start-complete"');
      expect(off).not.toContain('data-testid="start-diy"');
      expect(off).not.toContain("option=diy");
      expect(text(off)).not.toMatch(DIY);
      const on = html(createElement(VideoView, { page, token: "t", whatsapp: null }), true);
      expect(on).toContain('data-testid="start-diy"');
      expect(text(on)).toMatch(/Start with DIY|Empieza con DIY/);
    });
  }

  it("the On state is the copy as it was: both options, Complete first", () => {
    for (const locale of LOCALES) {
      expect(siteStrings(locale, { diy: true }).join(" ")).toMatch(/Credalti DIY/);
      expect(SITE_COPY_WITH_DIY[locale].home.compare.rows[0]!.facts).toContain("diy-subscription-after-window");
      expect(LIVE_COPY[locale].ask.library.length + 1).toBe(liveCopy(locale, true).ask.library.length);
      expect(allSignupLines(locale, { diy: true }).length).toBeGreaterThan(allSignupLines(locale).length);
      expect(askSystemPrompt(true)).toMatch(/two options the client chooses between/);
    }
  });
});

describe("the launch checklist follows the switch", () => {
  const now = new Date("2026-12-04T15:00:00Z");
  const item = (offered: boolean, key: string) => launchReport({ ...demoLaunchFacts(now), diy: { offered, planApproved: false } }).items.find((i) => i.key === key)!;

  it("Off: the DIY agreement is not for launch, and the switch shows as ready (only Complete is sold)", () => {
    expect(item(false, "diy_agreement_approved").needed).toBe("later");
    expect(item(false, "diy_agreement_approved").notes.map((n) => n.code)).toContain("diy_not_launched");
    expect(item(false, "diy_public")).toMatchObject({ needed: "later", state: "ready" });
    // No facts about the switch at all: off.
    expect(launchReport(demoLaunchFacts(now)).items.find((i) => i.key === "diy_public")!.needed).toBe("later");
  });

  it("On: the DIY agreement and the switch's gate become required, and launch waits for them", () => {
    expect(item(true, "diy_agreement_approved").needed).toBe("required");
    const sw = item(true, "diy_public");
    expect(sw).toMatchObject({ needed: "required", state: "missing" });
    expect(sw.notes.map((n) => n.code)).toContain("diy_gate_missing");
    const report = launchReport({ ...demoLaunchFacts(now), diy: { offered: true, planApproved: false } });
    expect(report.summary.required.total).toBe(launchReport({ ...demoLaunchFacts(now), diy: { offered: false, planApproved: false } }).summary.required.total + 2);
  });
});
