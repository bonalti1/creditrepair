import type { SignupCase } from "./server";
import { newProgress, resumeSignup, type SignupProgress } from "./steps";

export interface AccountSignup {
  authenticated: boolean;
  signup: SignupCase | null;
  hasAgreement?: boolean;
}

type SignupEntry =
  | { kind: "new" | "login" | "agreement" | "retry" }
  | { kind: "resume"; progress: SignupProgress; linked: boolean };

/**
 * The server decides which case belongs to this session. A signed agreement is
 * re-read at /acuerdo, including any cancellation, new signature or end request.
 * The server keeps the case reference, but the chat answers stay on the device.
 * On a second device ask again for anything we cannot verify.
 */
export function signupEntry(local: SignupProgress | null, account: AccountSignup | null, offered: boolean): SignupEntry {
  if (!account) return { kind: "retry" };
  const owned = account.authenticated ? account.signup : null;
  if (account.hasAgreement || owned?.step === "done") return { kind: "agreement" };
  if (owned) {
    const progress = local?.caseRef === owned.caseRef && local.stage !== "done"
      ? local
      : { ...newProgress(owned.caseRef, null, new Date(owned.startedAt)), path: "chat" as const };
    return { kind: "resume", progress: resumeSignup(progress, offered), linked: true };
  }
  if (local?.signedIn || local?.stage === "done") return { kind: account.authenticated ? "agreement" : "login" };
  return local ? { kind: "resume", progress: resumeSignup(local, offered), linked: false } : { kind: "new" };
}
