import type { MonitoringAdapter } from "./index";

// Array's report and status contracts still need verification with the partner.
// Never send an account identifier to a guessed endpoint.
export const arrayAdapter: MonitoringAdapter = {
  key: "array",
  importReady: false,
  async fetchReport() {
    throw new Error("Array report access is unavailable.");
  },
  async getSubscriptionStatus() {
    return "unknown";
  },
};
