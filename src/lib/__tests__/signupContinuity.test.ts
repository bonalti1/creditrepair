import { describe, expect, it } from "vitest";
import { signupEntry, type AccountSignup } from "../signup/continuity";
import { transcript } from "../signup/copy";
import { newProgress } from "../signup/steps";
import type { SignupCase } from "../signup/server";

const onFile: SignupCase = {
  caseRef: "CR-ABCDE", step: "identity", state: "TX", locale: "en", userId: "user",
  wantsPerson: false, startedAt: "2026-12-01T00:00:00Z", completedAt: null,
};
const draft = { ...newProgress(onFile.caseRef, null), signedIn: true, path: "chat" as const };
const owner: AccountSignup = { authenticated: true, signup: onFile };
const signedOut: AccountSignup = { authenticated: false, signup: null };

describe("signup continuity", () => {
  it("restores a linked reference from another device without inventing consent or reusing another draft", () => {
    const previous = { ...draft, caseRef: "CR-ZZZZZ", answers: { ...draft.answers, firstName: "Old" }, planSeen: true };
    for (const local of [null, previous]) {
      const entry = signupEntry(local, owner, false);
      expect(entry).toMatchObject({ kind: "resume", linked: true, progress: { caseRef: onFile.caseRef, answers: { firstName: null }, planSeen: false } });
      if (entry.kind !== "resume") throw new Error("Expected the verified case");
      const lines = transcript(entry.progress, "en", { linked: entry.linked, demo: false, monitoring: { provider: null, price: "" } });
      expect(lines.find((line) => line.key === "ref")?.text).toContain("Our team can find your signup");
    }
  });

  it("routes a completed case to the current agreement, never to an old signed banner", () => {
    expect(signupEntry(null, { authenticated: true, signup: null, hasAgreement: true }, false)).toEqual({ kind: "agreement" });
    const done = { ...owner, signup: { ...onFile, step: "done" as const } };
    expect(signupEntry(null, done, false)).toEqual({ kind: "agreement" });
    expect(signupEntry({ ...draft, stage: "done", deadlineIso: "old" }, done, false)).toEqual({ kind: "agreement" });
    expect(signupEntry({ ...draft, stage: "done" }, owner, false)).toMatchObject({ kind: "resume", progress: { signedIn: false, deadlineIso: null } });
  });

  it("requires confirmation of a linked account before displaying stored answers", () => {
    expect(signupEntry(draft, signedOut, false)).toEqual({ kind: "login" });
    expect(signupEntry(draft, null, false)).toEqual({ kind: "retry" });
    expect(signupEntry(draft, owner, false)).toEqual({ kind: "resume", progress: draft, linked: true });
    expect(signupEntry(null, signedOut, false)).toEqual({ kind: "new" });
    expect(signupEntry(newProgress("CR-ABCDE", null), signedOut, false)).toMatchObject({ kind: "resume", linked: false });
  });
});
