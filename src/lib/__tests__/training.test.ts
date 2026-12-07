import { describe, expect, it } from "vitest";
import { checkMarketingCopy } from "@/lib/compliance/guardrails";
import { ROLE_PERMISSIONS } from "@/lib/staff/permissions";
import { COACH_SYSTEM, coach, coachUserTurn, type CoachCaller } from "@/lib/training/coachModel";
import { COMING, MODULES } from "@/lib/training/modules";
import { SCENARIOS, SCENARIO_BY_ID, gradeReply } from "@/lib/training/practice";
import { answer, emptyProgress, isOpen, mostMissed, nextModule, parseProgress, passedCount, recordMiss, recordPass, recordPractice, runDone, startRun } from "@/lib/training/progress";

// Level A: the learning center (docs/LEARNING-CENTER.md). Made-up people only.

const LOCALES = ["es", "en"] as const;

describe("the modules", () => {
  it("are numbered in order, each with a lesson, questions and exactly one right answer per question, in both languages", () => {
    expect(MODULES.map((m) => m.n)).toEqual(MODULES.map((_, i) => i + 1));
    expect(COMING.map((c) => c.n)).toEqual(COMING.map((_, i) => MODULES.length + i + 1));
    const ids = new Set<string>();
    for (const m of MODULES) {
      expect(m.questions.length, m.id).toBeGreaterThanOrEqual(3);
      for (const l of LOCALES) expect(m.lesson[l].length, `${m.id} ${l}`).toBeGreaterThan(0);
      expect(m.lesson.es.length).toBe(m.lesson.en.length);
      for (const q of m.questions) {
        expect(ids.has(q.id), q.id).toBe(false);
        ids.add(q.id);
        expect(q.options.filter((o) => o.right), q.id).toHaveLength(1);
        for (const o of q.options) for (const l of LOCALES) expect(o.text[l] && o.why[l], `${q.id} ${l}`).toBeTruthy();
      }
    }
  });

  it("teach nothing that breaks our claim rules: the lessons, the words to use, the right answers and every explanation", () => {
    for (const m of MODULES) {
      for (const l of LOCALES) {
        const texts = [...m.lesson[l], ...m.sayThis.map((s) => s[l]), m.title[l], m.summary[l], ...m.questions.flatMap((q) => [q.prompt[l], ...q.options.filter((o) => o.right).map((o) => o.text[l]), ...q.options.map((o) => o.why[l])])];
        for (const text of texts) expect(checkMarketingCopy(text), `${m.id} ${l}: ${text}`).toEqual([]);
      }
    }
  });

  it("keep Credalti's rules: no price before the report, nothing private on WhatsApp, and nothing about selling on a call", () => {
    const all = JSON.stringify(MODULES);
    expect(all).toMatch(/Nunca damos un precio solo con lo que nos cuenta/);
    expect(all).toMatch(/nunca pedimos contraseñas/i);
    // The call, the price and the signup (Itzel's steps 7–12) wait for the attorney: no content yet.
    expect(all).not.toMatch(/llamada para explicar|primer pago|\$100|deposit/i);
    // No real client: the quote Itzel shared stays out.
    expect(all).not.toMatch(/Christian|Ruiz|M7723|MIAM/);
  });
});

describe("a run through a module's questions", () => {
  const m = MODULES[0]!;

  it("passes only when every question is right; a wrong one goes to the back of the line", () => {
    let run = startRun(m);
    const first = run.queue[0];
    run = answer(run, false);
    expect(run.queue.at(-1)).toBe(first);
    expect(run.queue).toHaveLength(m.questions.length);
    while (!runDone(run)) run = answer(run, true);
    expect(run.right).toBe(m.questions.length);
    expect(run.wrong).toBe(1);
  });

  it("opens the modules one after another, and remembers misses and the first pass", () => {
    let p = emptyProgress();
    expect(isOpen(p, MODULES[0]!)).toBe(true);
    expect(isOpen(p, MODULES[1]!)).toBe(false);
    expect(nextModule(p)?.id).toBe(MODULES[0]!.id);
    p = recordMiss(p, m.id, m.questions[0]!.id);
    p = recordMiss(p, m.id, m.questions[0]!.id);
    p = recordPass(p, m.id, new Date("2026-12-07T15:00:00Z"));
    p = recordPass(p, m.id, new Date("2026-12-08T15:00:00Z"));
    expect(p.modules[m.id]).toMatchObject({ passedAt: "2026-12-07T15:00:00.000Z", runs: 2 });
    expect(isOpen(p, MODULES[1]!)).toBe(true);
    expect(passedCount(p)).toBe(1);
    expect(nextModule(p)?.id).toBe(MODULES[1]!.id);
    expect(mostMissed(p)).toEqual([{ moduleId: m.id, questionId: m.questions[0]!.id, misses: 2 }]);
    p = recordPractice(recordPractice(p, "info", 3), "info", 2);
    expect(p.practice.info).toEqual({ best: 3, tries: 2 });
  });

  it("reads what was saved, and starts fresh from anything else", () => {
    const saved = JSON.stringify(recordPass(emptyProgress(), m.id, new Date("2026-12-07T15:00:00Z")));
    expect(passedCount(parseProgress(saved))).toBe(1);
    for (const bad of [null, "", "nope", "{}", '{"v":2,"modules":{},"practice":{}}']) expect(parseProgress(bad)).toEqual(emptyProgress());
  });
});

describe("practice with a made-up lead", () => {
  it("gives every scenario's good answer full marks, in both languages", () => {
    for (const s of SCENARIOS) for (const l of LOCALES) {
      const g = gradeReply(s, s.model[l]);
      expect(g.results.filter((r) => !r.ok).map((r) => r.id), `${s.id} ${l}`).toEqual([]);
      expect(checkMarketingCopy(s.model[l]), `${s.id} ${l}`).toEqual([]);
    }
  });

  it("catches a price, a promise, private data, pressure and a wall of text", () => {
    const fails = (id: string, reply: string) => gradeReply(SCENARIO_BY_ID.get(id)!, reply).results.filter((r) => !r.ok).map((r) => r.id);
    expect(fails("knows-price", "Entiendo. Para esas cuentas el programa cuesta $899; revisamos su reporte.")).toContain("no_price");
    expect(fails("knows-price", "Entiendo. Esas se las quitamos en 3 meses, ya verá. Revisamos su reporte.")).toContain("no_promise");
    expect(fails("guarantee", "Sí, le garantizamos que su puntaje sube. Revisamos su reporte.")).toContain("no_promise");
    expect(fails("guarantee", "Nadie puede garantizar un puntaje. Revisamos su reporte y disputamos lo que tenga fundamento.")).toEqual([]);
    expect(fails("dont-know", "Claro, mándeme su número de seguro social y reviso su reporte.")).toContain("no_private");
    expect(fails("no-money", "Entiendo, pero la oferta es solo hoy.")).toContain("no_pressure");
    expect(fails("info", Array.from({ length: 60 }, () => "palabra").join(" ") + "?")).toContain("short");
    expect(fails("info", "Hola, ¿cómo está su crédito?")).toEqual([]);
    expect(fails("send-link", "Aquí está el enlace: $1 por 7 días. Cuando termine, envíeme LISTO.")).toEqual([]);
    expect(fails("send-link", "Aquí está el enlace. El programa cuesta $1,099. Envíeme LISTO.")).toContain("no_price");
    expect(fails("private", "Sí, mándeme su contraseña por aquí.")).toContain("refuse_private");
  });

  it("scores an empty answer 0", () => {
    const s = SCENARIOS[0]!;
    expect(gradeReply(s, "  ").score).toBe(0);
  });
});

describe("Alti's coaching", () => {
  const s = SCENARIO_BY_ID.get("knows-price")!;
  const input = { scenario: s, reply: "Cuesta $899.", grade: gradeReply(s, "Cuesta $899."), locale: "es" as const };

  it("sends the made-up scenario and the teammate's text as data, with Credalti's rules in the cached instructions", () => {
    const user = coachUserTurn(input);
    expect(user).toMatch(/Write the tip in Spanish/);
    expect(user).toMatch(/<answer>\nCuesta \$899\.\n<\/answer>/);
    expect(user).toMatch(/MISSING/);
    expect(COACH_SYSTEM).toMatch(/Never give a price before reviewing the report/);
    expect(COACH_SYSTEM).toMatch(/Never promise a result/);
  });

  it("returns the tip, drops a better version that breaks a claim rule, and says when it isn't set up", async () => {
    const ok: CoachCaller = async () => ({ text: JSON.stringify({ tip: "Reconoce lo que dijo y llévalo al reporte.", rewrite: "Entiendo. Para ver cómo las reportan los burós, necesitamos revisar su reporte. ¿Le mando el enlace?" }), problem: null });
    expect(await coach(input, ok)).toMatchObject({ problem: null, tip: expect.stringMatching(/reporte/), rewrite: expect.stringMatching(/enlace/) });
    const promising: CoachCaller = async () => ({ text: JSON.stringify({ tip: "Dale seguridad.", rewrite: "Le garantizamos que su puntaje sube." }), problem: null });
    expect((await coach(input, promising)).rewrite).toBeNull();
    expect(await coach(input, async () => ({ text: null, problem: "not_configured" }))).toMatchObject({ problem: "not_configured" });
    expect(await coach(input, async () => ({ text: "not json", problem: null }))).toMatchObject({ problem: "invalid_json" });
  });

  it("is open to every role (clients.followup)", () => {
    for (const role of Object.keys(ROLE_PERMISSIONS) as (keyof typeof ROLE_PERMISSIONS)[]) expect(ROLE_PERMISSIONS[role].can["clients.followup"], role).toBe(true);
  });
});
