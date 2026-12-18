import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import OptionComparison from "@/components/service/OptionComparison";
import { COMPARISON, OPTION_TAGLINE } from "@/lib/service/options";
import { afterEach, describe, expect, it, vi } from "vitest";
import { clientSelection, COMPLETE_RESPONSIBILITIES, offersSelfService } from "@/lib/service/clientAvailability";
import { OPTION_STORAGE_KEY, readEffectiveOption } from "@/lib/service/optionLocal";
import { transcript } from "@/lib/signup/copy";
import { currentQuestion, newProgress, resumeSignup, type SignupProgress } from "@/lib/signup/steps";
import { answerBeforeModel, replyProblem } from "@/lib/site/askAlti";

const draft: SignupProgress = {
  ...newProgress("CR-ABCDE", null),
  path: "chat",
  stage: "signup",
  answers: { firstName: "Rosa", goal: "mortgage", state: "TX", lastName: "Martínez", idType: "ssn", email: "" },
  signedIn: true,
  identity: "done",
  reportSeen: true,
  presetOption: "diy",
  option: "diy",
  planSeen: true,
};
const extra = { demo: true, monitoring: { provider: null, price: "$30" } };

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("Complete enrollment with a dormant alternative", () => {
  it("normalizes stale choices without changing a signed agreement or starting a switch", () => {
    expect(clientSelection("diy", null, false)).toEqual({ option: "full_service", chosen: "full_service", signed: null, switchPending: false });
    expect(clientSelection("diy", "full_service", false)).toMatchObject({ option: "full_service", switchPending: false });
    expect(clientSelection("diy", "diy", false)).toMatchObject({ option: "diy", switchPending: false });
    expect(clientSelection("full_service", "diy", false)).toMatchObject({ option: "diy", chosen: "full_service", switchPending: true });
    expect(clientSelection("diy", null, true).option).toBe("diy");
  });

  it("does not treat a stale browser preference as a signed agreement", () => {
    vi.stubGlobal("window", {
      localStorage: { getItem: (key: string) => key === OPTION_STORAGE_KEY ? JSON.stringify({ chosen: "diy", signed: "diy" }) : null },
    });
    expect(readEffectiveOption()).toBe("full_service");
    expect(readEffectiveOption(true)).toBe("diy");
  });

  it.each(["en", "es"] as const)("returns a resumed draft to the correct plan before disclosures (%s)", (locale) => {
    const resumed = resumeSignup(draft, false);
    expect(resumed).toMatchObject({ option: null, presetOption: null, planSeen: false, answers: draft.answers });
    expect(currentQuestion(resumed)).toBe("plan");
    const lines = transcript(resumed, locale, extra);
    expect(lines.map((line) => line.text)).toContain(COMPLETE_RESPONSIBILITIES[locale]);
    expect(lines.some((line) => offersSelfService(line.text))).toBe(false);
    expect(lines.at(-1)?.key).toBe("signup");
    expect(resumeSignup(draft, true)).toBe(draft);
    const done = { ...draft, stage: "done" as const };
    expect(resumeSignup(done, false)).toBe(done);
    expect(transcript(done, locale, extra).map((line) => line.key)).not.toContain("complete");
  });

  it.each(["en", "es"] as const)("defaults to a single Complete CTA, including when old prices are provided (%s)", (locale) => {
    const html = renderToStaticMarkup(createElement(OptionComparison, {
      locale,
      prices: { full_service: null, diy: { headline: "Dormant rate", lines: [] } },
      monitoring: "",
      startHref: { full_service: "/registro?o=complete", diy: "/registro?o=diy" },
    }));
    expect(html).toContain("/registro?o=complete");
    expect(html).not.toMatch(/DIY|o=diy|Dormant rate|option-comparison/);
    expect(offersSelfService(OPTION_TAGLINE.full_service[locale])).toBe(false);
    expect(offersSelfService(OPTION_TAGLINE.diy[locale])).toBe(true);
    expect(offersSelfService(COMPARISON.diy.mailing[locale])).toBe(true);
  });

  it("distinguishes an outdated link from a plan the client actually reviewed", () => {
    const resumed = resumeSignup({ ...draft, option: "full_service" }, false);
    expect(resumed.presetOption).toBeNull();
    expect(currentQuestion(resumed)).toBe("agreement");
  });

  it.each([
    ["en", "Do you offer DIY?", "You print and mail the dispute letters."],
    ["es", "¿Tienen un plan de autoservicio?", "Tú imprimes y envías tus cartas."],
  ] as const)("answers with the team's role and screens incompatible offers (%s)", (locale, question, wrongRole) => {
    expect(answerBeforeModel(question, locale, false)?.reply).toBe(COMPLETE_RESPONSIBILITIES[locale]);
    expect(offersSelfService(wrongRole)).toBe(true);
    expect(replyProblem(wrongRole)).not.toBeNull();
    expect(replyProblem(COMPLETE_RESPONSIBILITIES[locale])).toBeNull();
  });
});

describe("Alti in the client app", () => {
  it("ignores a stale DIY browser choice and blocks incorrect instructions from the model", async () => {
    const model = vi.fn(async (_input: { system: string }) => ({ content: [{ type: "text", text: "You print and mail your letters." }] }));
    vi.stubEnv("ANTHROPIC_API_KEY", "unit-test");
    vi.doMock("@/lib/supabase/server", () => ({ getSessionUser: async () => null }));
    vi.doMock("@/lib/service/diyLaunchServer", () => ({ diyOffered: async () => false }));
    vi.doMock("@anthropic-ai/sdk", () => ({ default: class { messages = { create: model }; } }));
    try {
      const { POST } = await import("@/app/api/coach/route");
      const ask = async (content: string) => {
        const res = await POST(new Request("http://localhost/api/coach", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ messages: [{ role: "user", content }], option: "diy", locale: "en" }),
        }));
        expect(res.status).toBe(200);
        return (await res.json()).reply;
      };
      expect(await ask("Do you offer DIY?")).toBe(COMPLETE_RESPONSIBILITIES.en);
      expect(model).not.toHaveBeenCalled();
      expect(await ask("What are the next steps for my file?")).toBe(COMPLETE_RESPONSIBILITIES.en);
      expect(model).toHaveBeenCalledTimes(1);
      expect(model.mock.calls[0]![0].system).not.toMatch(/Credalti DIY/i);
    } finally {
      vi.doUnmock("@/lib/supabase/server");
      vi.doUnmock("@/lib/service/diyLaunchServer");
      vi.doUnmock("@anthropic-ai/sdk");
    }
  });
});
