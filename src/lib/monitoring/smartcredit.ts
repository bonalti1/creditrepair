import type { MonitoringAdapter, SubscriptionStatus } from "./index";
import type { RawReport } from "../domain/parser";

// SmartCredit adapter: a STUB, registered so the import screen can offer it
// (docs/FULFILLMENT.md, "SmartCredit"). IdentityIQ is the primary partner
// (./identityiq.ts); SmartCredit is the second provider clients already use.
//
// Nothing here calls SmartCredit. Its report API is available to partners
// under agreement and its format is not public; a guessed endpoint or mapping
// would put wrong items into dispute letters without any error. Until the
// partner documentation and test credentials are in hand, every call answers
// "waiting for partner access" and the team uses «Upload PDF / saved HTML»
// (the AI reader) instead. The keys it will need are named so the launch
// checklist can track them: SMARTCREDIT_API_KEY and SMARTCREDIT_API_BASE_URL.

export const SMARTCREDIT_ENV = ["SMARTCREDIT_API_KEY", "SMARTCREDIT_API_BASE_URL"] as const;

export const SMARTCREDIT_NOT_READY =
  "SmartCredit adapter: report access is not implemented. It needs SmartCredit partner API documentation and test credentials (SMARTCREDIT_API_KEY, SMARTCREDIT_API_BASE_URL); see docs/FULFILLMENT.md, «SmartCredit».";

export const smartCreditAdapter: MonitoringAdapter = {
  key: "smartcredit",
  importReady: false,
  partnerEnv: SMARTCREDIT_ENV,

  async fetchReport(): Promise<RawReport> {
    throw new Error(SMARTCREDIT_NOT_READY);
  },

  // No status call either: the subscription is left as our records say.
  async getSubscriptionStatus(): Promise<SubscriptionStatus> {
    return "unknown";
  },
};
