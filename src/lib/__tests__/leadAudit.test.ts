import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  allLeadAuditCopy,
  auditEmailBody,
  auditEmailSubject,
  auditPackages,
  auditWhatsAppMessage,
  buildLeadAudit,
  factorLines,
  LEAD_AUDIT_TEXT,
  whatsappShareHref,
} from "../audits/leadAudit";
import { auditEventLine, maskEmail } from "../audits/types";
import { parseDemoAuditId, demoAuditId } from "../audits/demoStore";
import { leadUnsubscribeToken, leadUnsubscribeUrl, verifyLeadUnsubscribe } from "../audits/unsubscribe";
import { checkClaimGuardrails, checkMarketingCopy } from "../compliance/guardrails";
import { DEMO_RAW_REPORT, DEMO_REPORT } from "../demo";
import { parseReport } from "../domain/parser";
import { funnelWordsProblem } from "../live/replies";
import { monitoringAdapter } from "../monitoring";
import { PROVIDER_ENV, providerImportGate, waitingPartnerMessage } from "../monitoring/providers";
import { SMARTCREDIT_ENV, smartCreditAdapter } from "../monitoring/smartcredit";
import { identityIqAdapter } from "../monitoring/identityiq";
import { demoProviderPull, diffLine, diffOf, IMPORT_STATUS_LABEL } from "../reports/importRuns";
import { importPreview } from "../reports/merge";
import { buildDemoClients } from "../staff/demoClients";
import { clientActivity } from "../staff/activity";

// The Lead Audit (docs/LIVE-FUNNEL.md "The Lead Audit") and «Import Credit
// Report» (docs/FULFILLMENT.md "Importing a credit report"): the view model,
// its words in both languages against the claim rules, the messages, the
// SmartCredit stub and the providers' gate, and the demo import's diff.

const NOW = new Date("2026-12-11T16:00:00.000Z");
const report = parseReport({ ...structuredClone(DEMO_RAW_REPORT), pulledAt: "2026-12-09T12:00:00.000Z" });
const view = (locale: "en" | "es" = "en") => buildLeadAudit({ report, kind: "lead", locale, firstName: "Rosa Elena", preparedBy: "Carmen Ruiz", now: NOW });

describe("the Lead Audit's view model", () => {
  it("lists each bureau's current score as a plain number, the report's date, and nothing that compares", () => {
    const v = view();
    expect(v.reportDate).toBe("2026-12-09");
    expect(v.bureaus.map((b) => b.bureau)).toEqual(["equifax", "experian", "transunion"]);
    for (const b of v.bureaus) expect(b.score).toBe(report.scores[b.bureau]);
    expect(v.firstName).toBe("Rosa");
    expect(v.preparedBy).toBe("Carmen");
    // No change, trend or before/after: the snapshot carries one number per bureau and nothing else about scores.
    expect(JSON.stringify(v)).not.toMatch(/trend|delta|previous|before|change/i);
  });

  it("keeps scores kept apart (a /live reading drops them) and says when a bureau shows none", () => {
    const stripped = parseReport({ ...structuredClone(DEMO_RAW_REPORT), bureaus: Object.fromEntries(Object.entries(DEMO_RAW_REPORT.bureaus).map(([k, s]) => [k, { ...s, score: undefined }])) });
    const kept = buildLeadAudit({ report: stripped, scores: { equifax: 600 }, kind: "lead", locale: "en", firstName: null, preparedBy: null, now: NOW });
    expect(kept.bureaus.find((b) => b.bureau === "equifax")!.score).toBe(600);
    expect(kept.bureaus.find((b) => b.bureau === "experian")!.score).toBeNull();
  });

  it("puts only negative accounts and public records under review, each once with the bureaus that list it, with facts from the report", () => {
    const v = view();
    expect(v.review.length).toBeGreaterThan(0);
    expect(v.review.every((i) => i.category === "tradeline" || i.category === "public_record")).toBe(true);
    const names = v.review.map((i) => i.name);
    expect(new Set(names.map((n, i) => `${n}|${v.review[i]!.bureaus.join()}`)).size).toBe(names.length);
    const negativeNames = new Set(report.items.filter((i) => i.negative && (i.category === "tradeline" || i.category === "public_record")).map((i) => i.name));
    for (const item of v.review) {
      expect(negativeNames.has(item.name)).toBe(true);
      expect(item.bureaus.length).toBeGreaterThan(0);
      expect(item.facts.length).toBeGreaterThan(0);
      for (const f of item.facts) expect(f.value).not.toBe("");
    }
  });

  it("states the five factors as facts from the report and general education, never a prediction", () => {
    for (const locale of ["en", "es"] as const) {
      const lines = factorLines(view(locale));
      expect(lines.map((l) => l.key)).toEqual(["payment_history", "utilization", "age", "inquiries", "collections"]);
      for (const l of lines) {
        expect(l.fact.length).toBeGreaterThan(10);
        expect(`${l.about} ${l.fact}`).not.toMatch(/\bwill\b|\bwould\b|\bpredict|increase|raise|improve|subir|aumentar|mejorar|subirá|aumentará/i);
      }
    }
  });

  it("reads the demo report the same in Spanish, with the review heading the owner asked for", () => {
    expect(LEAD_AUDIT_TEXT.en.review).toBe("Items you may want to review");
    expect(LEAD_AUDIT_TEXT.es.review).toBe("Cuentas que quizá quieras revisar");
    const es = view("es");
    expect(es.locale).toBe("es");
    expect(es.review.length).toBe(view("en").review.length);
  });
});

describe("the Lead Audit's words", () => {
  it("every sentence passes the claim and advertising rules in both languages, and never says free", () => {
    for (const locale of ["en", "es"] as const) {
      for (const line of allLeadAuditCopy(locale)) {
        expect(checkClaimGuardrails(line), `${locale}: ${line}`).toEqual([]);
        expect(checkMarketingCopy(line), `${locale}: ${line}`).toEqual([]);
        expect(line, line).not.toMatch(/\bfree\b|gratis|gratuit/i);
        expect(line, line).not.toMatch(/guarantee|garantiz|boost|fix your|arregla|\bremove\b|eliminar|borrar|Georgia/i);
      }
    }
  });

  it("never calls an item inaccurate or wrong: the person decides, and results vary", () => {
    for (const locale of ["en", "es"] as const) {
      const L = LEAD_AUDIT_TEXT[locale];
      // A statement that the items ARE wrong; "you decide whether anything is inaccurate" is the person's call.
      expect(L.reviewIntro).not.toMatch(/\b(they|these items|this item|it) (are|is) (inaccurate|wrong|incorrect)\b|\b(son|es) (inexactas?|incorrectas?)\b(?! .*decides)/i);
      expect(L.reviewIntro).toMatch(locale === "en" ? /You decide whether/ : /Tú decides si/);
      expect(L.youDecide).toMatch(locale === "en" ? /You decide what is inaccurate/ : /Tú decides qué es inexacto/);
      expect(L.disclaimer).toMatch(locale === "en" ? /No one can promise results, and results vary/ : /Nadie puede prometer resultados, y los resultados varían/);
      expect(L.disclaimer).toMatch(/Texas/);
    }
  });

  it("says anyone can dispute at no cost directly with the bureaus, in the website's own words", () => {
    const site = readFileSync("src/lib/site/copy.ts", "utf8");
    expect(site).toContain(LEAD_AUDIT_TEXT.en.onYourOwn);
    expect(site).toContain(LEAD_AUDIT_TEXT.es.onYourOwn);
  });

  it("offers Credalti Complete, charged after the letters are mailed; DIY only while it is offered", () => {
    expect(auditPackages("en", false).map((p) => p.key)).toEqual(["complete"]);
    expect(auditPackages("en", true).map((p) => p.key)).toEqual(["complete", "diy"]);
    expect(auditPackages("en", false)[0]!.charged).toMatch(/charged each month right after your letters are mailed/);
    expect(auditPackages("es", false)[0]!.charged).toMatch(/justo después de enviar tus cartas/);
  });

  it("the email and the WhatsApp message carry the link, pass the funnel's word check, and name nothing else", () => {
    for (const locale of ["en", "es"] as const) {
      const words = { firstName: "Rosa", teammate: "Carmen", link: "https://credalti.com/auditoria/abcdefghijklmnopqrstuvwxyz012345" };
      for (const body of [auditEmailBody(locale, words), auditWhatsAppMessage(locale, words)]) {
        expect(body).toContain(words.link);
        expect(funnelWordsProblem(body)).toBeNull();
      }
      expect(auditEmailSubject(locale)).toMatch(/Credalti/);
    }
    const href = whatsappShareHref("+17135550141", "Hola Rosa");
    expect(href).toBe("https://wa.me/17135550141?text=Hola%20Rosa");
  });

  it("the timeline's lines and the masked email", () => {
    expect(auditEventLine({ kind: "generated", locale: "es", by: "Carmen" }, "en")).toBe("Audit generated · Spanish · Carmen");
    expect(auditEventLine({ kind: "whatsapp_copied", locale: "en", by: "Carmen" }, "en")).toBe("WhatsApp link prepared · English · Carmen");
    expect(auditEventLine({ kind: "sent_email", locale: "en", by: null }, "es")).toBe("Auditoría enviada (correo) · inglés");
    expect(maskEmail("rosa@example.com")).toBe("r•••@example.com");
    expect(maskEmail("")).toBeNull();
  });

  it("a demo id says what it is about; a lead's unsubscribe link is signed", () => {
    const id = demoAuditId("lead", "rosa", "es", NOW);
    expect(parseDemoAuditId(id)).toEqual({ kind: "lead", subject: "rosa", locale: "es" });
    expect(parseDemoAuditId("demo-x")).toBeNull();
    const lead = "00000000-0000-4000-8000-000000000001";
    const token = leadUnsubscribeToken(lead, "s3cret");
    expect(verifyLeadUnsubscribe(lead, token, "s3cret")).toBe(true);
    expect(verifyLeadUnsubscribe(lead, token, "other")).toBe(false);
    expect(leadUnsubscribeUrl(lead, { NEXT_PUBLIC_APP_URL: "https://credalti.com", UNSUBSCRIBE_SECRET: "s3cret" }, "es")).toBe(`https://credalti.com/auditoria/baja?l=${lead}&t=${token}&lang=es`);
    expect(leadUnsubscribeUrl(lead, {})).toBeNull();
  });

  it("never SMS: the send route and the panel offer email and WhatsApp only", () => {
    const route = readFileSync("src/app/api/staff/audits/route.ts", "utf8");
    expect(route).toMatch(/channel: z\.enum\(\["email", "whatsapp"\]\)/);
    for (const file of ["src/lib/audits/server.ts", "src/lib/audits/data.ts", "src/components/staff/audits/LeadAuditPanel.tsx"]) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/sendFunnelSms|sendSms|twilio/i);
    }
    // The audit page has no score visual: no gauge, no arrow, no green or red anywhere on it.
    const page = readFileSync("src/components/audits/LeadAuditDocument.tsx", "utf8");
    expect(page).not.toMatch(/green-|red-|arrowUp|arrowDown|<svg|strokeDasharray|conic-gradient/);
  });
});

describe("providers: IdentityIQ and the SmartCredit stub", () => {
  it("SmartCredit is registered, never calls anything, and names the settings it will need", async () => {
    expect(monitoringAdapter("smartcredit")).toBe(smartCreditAdapter);
    expect(smartCreditAdapter.importReady).toBe(false);
    expect([...SMARTCREDIT_ENV]).toEqual(["SMARTCREDIT_API_KEY", "SMARTCREDIT_API_BASE_URL"]);
    await expect(smartCreditAdapter.fetchReport("acct-1")).rejects.toThrow(/not implemented/);
    expect(await smartCreditAdapter.getSubscriptionStatus("acct-1")).toBe("unknown");
    expect(identityIqAdapter.importReady).toBe(false);
  });

  it("outside the demo, a provider without report access waits for the partner, with its settings named", () => {
    expect(providerImportGate("identityiq", { demo: false, adapterReady: false })).toEqual({ ready: false, code: "waiting_partner", env: PROVIDER_ENV.identityiq });
    expect(providerImportGate("smartcredit", { demo: false, adapterReady: false })).toEqual({ ready: false, code: "waiting_partner", env: PROVIDER_ENV.smartcredit });
    expect(providerImportGate("smartcredit", { demo: false, adapterReady: true })).toEqual({ ready: true });
    expect(providerImportGate("identityiq", { demo: true, adapterReady: false })).toEqual({ ready: true });
    const en = waitingPartnerMessage("smartcredit", "en");
    expect(en).toBe("SmartCredit import isn't connected yet: waiting for partner API access. Use Upload PDF / saved HTML meanwhile. (Needs: SMARTCREDIT_API_KEY, SMARTCREDIT_API_BASE_URL.)");
    expect(waitingPartnerMessage("identityiq", "es")).toMatch(/MONITORING_API_KEY/);
    for (const line of [en, waitingPartnerMessage("identityiq", "es")]) expect(checkClaimGuardrails(line)).toEqual([]);
    // No endpoint is guessed in either adapter.
    for (const file of ["src/lib/monitoring/smartcredit.ts", "src/lib/monitoring/identityiq.ts"]) expect(readFileSync(file, "utf8"), file).not.toMatch(/fetch\(|https?:\/\//);
  });

  it("every provider setting is in .env.example", () => {
    const example = readFileSync(".env.example", "utf8");
    for (const name of [...PROVIDER_ENV.identityiq, ...PROVIDER_ENV.smartcredit]) {
      const expected = name === "MONITORING_PROVIDER" ? "manual" : "";
      expect(example).toMatch(new RegExp(`^${name}=${expected}$`, "m"));
    }
  });
});

describe("the demo provider import and its diff", () => {
  const clients = buildDemoClients(NOW);
  const fidel = clients.find((c) => c.id === "c05")!;

  it("pulls a report a little different from the one on file: one gone, one changed, one new; scores as they were", () => {
    const raw = demoProviderPull(fidel.report!, "identityiq", NOW);
    expect(Date.parse(raw.pulledAt)).toBeGreaterThan(Date.parse(fidel.report!.pulledAt));
    expect(raw.source).toBe("demo-identityiq");
    const preview = importPreview(fidel, raw, NOW.toISOString(), "en");
    expect(preview.blocked).toBeNull();
    const diff = diffOf(preview);
    expect(diff.added).toBeGreaterThanOrEqual(1);
    expect(diff.removed).toBeGreaterThanOrEqual(1);
    expect(diff.changed).toBeGreaterThanOrEqual(1);
    expect(preview.comparison!.added.some((i) => i.category === "inquiry")).toBe(true);
    expect(preview.comparison!.removed.some(({ item }) => item.negative)).toBe(true);
    expect(preview.comparison!.scores).toEqual([]);
    // The report on file is untouched.
    expect(fidel.report!.items.length).toBe(parseReport(structuredClone(raw)).items.length - diff.added + diff.removed);
  });

  it("a first report has no diff; the history's words in both languages", () => {
    expect(diffOf({ comparison: null })).toEqual({ added: 0, removed: 0, changed: 0 });
    expect(diffLine({ added: 1, removed: 2, changed: 0 }, "en")).toBe("1 new · 2 no longer reported · 0 changed");
    expect(diffLine({ added: 1, removed: 1, changed: 1 }, "es")).toBe("1 nuevo · 1 ya no aparece · 1 cambió");
    expect(IMPORT_STATUS_LABEL.en.waiting_partner).toBe("Waiting for partner");
    expect(demoProviderPull(DEMO_REPORT, "smartcredit", NOW).source).toBe("demo-smartcredit");
  });

  it("the audit's timeline shows in the client's activity", () => {
    const entries = clientActivity(fidel, [], "en").filter((e) => e.type === "audit");
    expect(entries).toHaveLength(2);
    expect(entries[0]!.text).toMatch(/prepared a WhatsApp link for Fidel Carranza's audit \(in Spanish\)$/);
    expect(entries[1]!.text).toMatch(/generated Fidel Carranza's audit \(in Spanish\)$/);
  });
});
