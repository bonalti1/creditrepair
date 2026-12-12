import { describe, expect, it } from "vitest";
import { checkClaimGuardrails } from "@/lib/compliance/guardrails";
import { webinarCopyProblems } from "@/lib/webinars/check";
import { applyDemoAction, demoClass, demoClassView } from "@/lib/webinars/room/classDemo";
import { EMPTY_STATE, looksLikeQuestion, maskDigits, privateThread, viewerSnapshot, type ClassMessageRow } from "@/lib/webinars/room/classRoom";
import { allPartLines, CLASS_PARTS, partFor, stepLabel } from "@/lib/webinars/room/runOfShow";

// Level A (local, made-up data): the class's pure parts. The database side
// (migration 0046, the routes' actions, RLS) is in db/classRoom.test.ts.

const now = new Date("2027-01-15T01:00:00Z");

describe("the 60-minute run of show", () => {
  it("has 7 parts that add up to 60 minutes, back to back", () => {
    expect(CLASS_PARTS).toHaveLength(7);
    let at = 0;
    for (const p of CLASS_PARTS) {
      expect(p.at).toBe(at);
      at += p.minutes;
    }
    expect(at).toBe(60);
  });

  it.each(["en", "es"] as const)("every %s line passes the copy rules and the claim guardrails", (locale) => {
    for (const line of allPartLines(locale)) {
      expect(webinarCopyProblems(line), line).toEqual([]);
      expect(checkClaimGuardrails(line, "full_service"), line).toEqual([]);
    }
  });

  it("labels the step for every screen", () => {
    expect(stepLabel(4, "en")).toBe("STEP 4 OF 7");
    expect(stepLabel(4, "es")).toBe("PASO 4 DE 7");
    expect(partFor(0)).toBeNull();
    expect(partFor(7)?.title.en).toBe("Next step and close");
  });
});

describe("what a viewer sees", () => {
  it("only posted lines: never drafts, held, skipped or hidden ones, never a private chat", () => {
    const c = demoClass(now);
    const extra: ClassMessageRow[] = [
      { ...c.messages[0]!, id: "x-skip", status: "skipped", text: "skipped line" },
      { ...c.messages[0]!, id: "x-hide", status: "hidden", text: "hidden line" },
    ];
    const snap = viewerSnapshot(c.state, [...c.messages, ...extra], c.hands);
    const texts = JSON.stringify(snap);
    for (const m of [...c.messages, ...extra].filter((m) => m.status !== "posted" || m.channel === "private")) expect(texts).not.toContain(m.text);
    expect(snap.onStage).toEqual(["Marco"]);
    expect(snap.hands).toBe(1);
    expect(snap.recording).toBe(true);
    // Questions: most votes first, with the team-approved Alti answer under its question.
    expect(snap.questions[0]!.text).toBe("How long does one round take?");
    expect(snap.questions.find((q) => q.id === "d-6")!.answers[0]!.alti).toBe("team");
  });

  it("a person's private thread shows their own held line to them, and nobody else's", () => {
    const c = demoClass(now);
    const held = { ...c.messages[0]!, id: "x-held", channel: "private" as const, entryId: "e-ana", displayName: "Ana P.", status: "held" as const, holdReason: "taxpayer_number" as const, text: "my ssn", createdAt: now.toISOString() };
    expect(privateThread([...c.messages, held], "e-ana").map((l) => l.id)).toEqual(["d-10", "d-11", "x-held"]);
    expect(privateThread([...c.messages, held], "e-rosa")).toEqual([]);
  });

  it("an empty class is not started", () => {
    expect(viewerSnapshot(EMPTY_STATE, [], [])).toMatchObject({ started: false, ended: false, onAir: null, chat: [], questions: [] });
  });
});

describe("Alti in the class", () => {
  it("answers questions, not greetings", () => {
    expect(looksLikeQuestion("How long does one round take?")).toBe(true);
    expect(looksLikeQuestion("¿Cuánto tarda?")).toBe(true);
    expect(looksLikeQuestion("puedo disputar una cobranza")).toBe(true);
    expect(looksLikeQuestion("Hello from Houston!")).toBe(false);
    expect(looksLikeQuestion("hi?")).toBe(false);
  });

  it("covers the digits of a held line on the team's screens", () => {
    expect(maskDigits("my date of birth is 01/02/1980")).toBe("my date of birth is ••/••/••••");
  });
});

describe("the studio's demo class", () => {
  it("runs through the same team view as a real class", () => {
    const v = demoClassView(demoClass(now), null);
    expect(v.counts).toMatchObject({ drafts: 2, needsPerson: 1, held: 1 });
    expect(v.onAir[0]).toMatchObject({ text: "How long does one round take?", count: 22 });
  });

  it("approve posts the draft; recording follows the switch during the class; end stops it", () => {
    let c = demoClass(now);
    c = applyDemoAction(c, { action: "approve", id: "d-3" }, "Itzel R.", now);
    expect(demoClassView(c, null).counts.drafts).toBe(1);
    expect(viewerSnapshot(c.state, c.messages, c.hands).chat.some((l) => l.id === "d-3" && l.alti === "team")).toBe(true);
    c = applyDemoAction(c, { action: "record_class", on: false }, "Itzel R.", now);
    expect(c.state.recording).toBe(false);
    c = applyDemoAction(c, { action: "record_class", on: true }, "Itzel R.", now);
    expect(c.state.recording).toBe(true);
    c = applyDemoAction(c, { action: "reply", entryId: "e-ana", text: "Hi Ana, I can call you tomorrow at 10." }, "Itzel R.", now);
    expect(demoClassView(c, null).counts.needsPerson).toBe(0);
    c = applyDemoAction(c, { action: "end" }, "Itzel R.", now);
    expect(c.state).toMatchObject({ recording: false, onAirText: null });
  });
});
