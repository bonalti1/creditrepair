import type { MonitoringAdapter } from "./index";
import { DEMO_RAW_REPORT } from "../demo";

// Explicit, in-memory previews only. Persistent reports never use this fixture.

export const demoAdapter: MonitoringAdapter = {
  key: "demo",
  importReady: false,
  async fetchReport() {
    return { ...DEMO_RAW_REPORT, pulledAt: new Date().toISOString() };
  },
  async getSubscriptionStatus() {
    return "active";
  },
};
