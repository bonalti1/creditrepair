import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BureauComparison } from "@/components/CreditReview";
import { CHAT_PRIVACY, hasPrivateNumber, requestsTeammate } from "../coach/clientGuidance";
import { coachSystemPrompt } from "../coach/systemPrompt";
import { dataChecks } from "../domain/checks";
import type { Bureau, ReportItem } from "../domain/types";
import { bureauGroups, compareBureaus, evidenceHint, reviewFacts, reviewQueue } from "../ux/creditReview";
import { itemFacts } from "../ux/itemDisplay";
import { DEMO_CLIENT_REPORT } from "../demo";

function account(bureau: Bureau, data: ReportItem["data"] = {}): ReportItem {
  return {
    bureau, name: "Example Bank", category: "tradeline", fingerprint: "account-" + bureau, negative: true,
    data: { accountNumberMasked: "****1200", ...data },
  };
}
const reportDate = "2025-05-01T00:00:00Z";
const accounts = [
  account("equifax", { balance: 0, lastReportedAt: "2025-03-10" }),
  account("experian", { balance: 1200, lastReportedAt: "2025-04-01" }),
  account("transunion"),
];

describe("client review", () => {
  it("keeps all reported facts available while limiting the first view to four", () => {
    for (const item of DEMO_CLIENT_REPORT.items) {
      for (const locale of ["en", "es"] as const) {
        const { primary, extra } = reviewFacts(item, locale);
        expect(primary.length).toBeLessThanOrEqual(4);
        const all = itemFacts(item, locale);
        expect([...primary, ...extra]).toHaveLength(all.length);
        expect([...primary, ...extra]).toEqual(expect.arrayContaining(all));
        expect(evidenceHint(item, [], locale)).toBeTruthy();
      }
    }
  });

  it("keeps deferred items pending after the others, without changing report order or writing a decision", () => {
    const [a, b, c] = accounts as [ReportItem, ReportItem, ReportItem];
    const deferred = [a.fingerprint, b.fingerprint];
    expect(reviewQueue(accounts, {}, deferred)).toEqual([c, a, b]);
    expect(reviewQueue(accounts, { [c.fingerprint]: { state: "correct" } }, deferred)).toEqual([a, b]);
    expect(accounts).toEqual([a, b, c]);
  });

  it("compares only matching accounts, keeping missing fields distinct from a reported zero", () => {
    const checks = dataChecks(accounts, reportDate);
    const comparison = compareBureaus(accounts[0]!, accounts, checks, "en")!;
    expect(comparison.bureaus).toEqual(["equifax", "experian", "transunion"]);
    expect(comparison.rows[0]).toEqual({ label: "Balance", values: ["$0", "$1,200", null] });
    expect(comparison.rows[1]?.label).toEqual("Last reported");
    const es = compareBureaus(accounts[0]!, accounts, checks, "es")!;
    expect(es.rows[0]?.label).toBe("Saldo");
    const markup = renderToStaticMarkup(createElement(BureauComparison, { data: es, locale: "es" }));
    expect(markup).toContain("Sin dato");
    expect(markup).toContain("TransUnion");
    expect(markup).not.toMatch(/<button|<input/);
    expect(compareBureaus(accounts[2]!, accounts, checks, "en")).toBeNull();
    expect(compareBureaus(accounts[2]!, accounts, checks, "en", "account")).toEqual(comparison);
    expect(compareBureaus(accounts[0]!, accounts, [], "en")).toBeNull();
  });

  it("does not merge same-name accounts or make a comparison when a bureau has ambiguous copies", () => {
    const first = accounts[0]!;
    const different = account("experian", { accountNumberMasked: "****4380" });
    const unnumbered = account("transunion", { accountNumberMasked: "" });
    expect(bureauGroups([first, different, unnumbered])).toHaveLength(3);
    const ambiguous = [...accounts, { ...first, fingerprint: "second-copy" }];
    expect(compareBureaus(first, ambiguous, dataChecks(ambiguous, reportDate), "en")).toBeNull();
  });

  it("compares actual months in common, leaving a gap when a bureau supplied no payment", () => {
    const items = [
      account("equifax", { paymentHistory: [{ month: "2024-10", status: "30" }, { month: "2024-11", status: "60" }] }),
      account("experian", { paymentHistory: [{ month: "2024-10", status: "OK" }] }),
      account("transunion", { paymentHistory: [{ month: "2024-10", status: "" }] }),
    ];
    const checks = dataChecks(items, reportDate);
    const comparison = compareBureaus(items[0]!, items, checks, "en")!;
    expect(comparison.rows).toEqual([{ label: "October 2024", values: ["30 days late", "on time", null] }]);
    expect(evidenceHint(items[0]!, checks, "en")).toMatch(/receipts/);
    expect(evidenceHint(items[0]!, checks, "es")).toMatch(/recibos/);
  });

  it("keeps the prior answer when reopening the wizard and waits for acknowledgement before advancing", () => {
    const items = readFileSync("src/app/(app)/items/page.tsx", "utf8");
    const chat = readFileSync("src/app/(app)/asistente/page.tsx", "utf8");
    const store = readFileSync("src/lib/ux/flagsStore.ts", "utf8");
    expect(items).not.toContain("clear(fingerprint)");
    for (const source of [items, chat]) {
      expect(source.match(/await review\(/g)).toHaveLength(2);
      expect(source).toContain("<CreditReview ");
      expect(source).toContain("<ReviewStatus ");
    }
    expect(store).toContain("(await response.json()).ok !== true");
    expect(store.indexOf("(await response.json()).ok")).toBeLessThan(store.indexOf("setFlags(next)"));
  });
});

describe("Alti handoff and chat privacy", () => {
  it("recognizes requests for people in either language without diverting other questions", () => {
    for (const q of ["human", "Can I speak to a person?", "I need an agent", "¿Puedo hablar con alguien?", "Persona", "Pásame con el equipo"])
      expect(requestsTeammate(q), q).toBe(true);
    for (const q of ["Are you a person?", "What is personal information?", "¿Qué es un préstamo personal?"])
      expect(requestsTeammate(q), q).toBe(false);
    for (const mode of ["diy", "full_service"] as const) {
      const prompt = coachSystemPrompt(mode);
      expect(prompt).toContain("Distingue fechas estimadas de respuestas recibidas");
      expect(prompt).toContain("Nunca inventes avances");
      expect(prompt).toContain("Persona");
    }
  });

  it("keeps common ID and card numbers out of chat, while allowing ordinary dates and amounts", () => {
    for (const q of ["000-12-3456", "000.12.3456", "000 12 3456", "000123456", "0000 0000 0000 0000"])
      expect(hasPrivateNumber(q), q).toBe(true);
    for (const q of ["03/22/2026", "$432.21", "****1234", "713-555-0123"])
      expect(hasPrivateNumber(q), q).toBe(false);
    expect(CHAT_PRIVACY.en).toContain("documents");
    expect(CHAT_PRIVACY.es).toContain("documentos");
  });

  it("rejects private data in any turn before invoking a coach or storing a chat", async () => {
    const insert = vi.fn();
    vi.doMock("@/lib/supabase/server", () => ({
      getSessionUser: async () => ({ id: "demo-user" }),
      getServerSupabase: async () => ({ from: () => ({ insert }) }),
    }));
    try {
      const coach = await import("@/app/api/coach/route");
      const chat = await import("@/app/api/chat/route");
      for (const [route, key] of [[coach, "content"], [chat, "text"]] as const) {
        const messages = [
          { role: "user", [key]: "000-12-3456" }, { role: "assistant", [key]: "Hello" }, { role: "user", [key]: "Question" },
        ];
        const response = await route.POST(new Request("https://example.test", { method: "POST", body: JSON.stringify({ messages }) }));
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: "private_number" });
      }
      expect(insert).not.toHaveBeenCalled();
    } finally {
      vi.doUnmock("@/lib/supabase/server");
    }
  });
});
