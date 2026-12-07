"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTx } from "@/lib/staff/i18n/StaffLocale";
import { useStaff } from "@/lib/staff/useStaff";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { COMING, MODULES, MODULE_BY_ID, type Locale, type Module } from "@/lib/training/modules";
import { SCENARIOS, SCENARIO_BY_ID, gradeReply, type Grade, type Scenario } from "@/lib/training/practice";
import {
  PROGRESS_KEY,
  answer,
  emptyProgress,
  isOpen,
  isPassed,
  mostMissed,
  nextModule,
  parseProgress,
  passedCount,
  recordMiss,
  recordPass,
  recordPractice,
  runDone,
  startRun,
  type Progress,
  type QuizRun,
} from "@/lib/training/progress";
import { BACK_LINK, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/components/staff/ui";

// The team's learning center (docs/LEARNING-CENTER.md): Leslie's path
// (sales on WhatsApp, Itzel's way), each module's lesson and its questions
// until every one is right, and practice with a made-up lead. Progress stays
// on this device, per teammate.
//
//   /equipo/aprende              the path
//   /equipo/aprende?m=<id>       a module
//   /equipo/aprende?practica=1   practice (…=<scenario id> for one)

const GOLD = "inline-flex min-h-11 items-center justify-center rounded-full bg-amber-400 px-5 text-[15px] font-semibold text-blue-950 hover:bg-amber-300";

function useProgress(handle: string | null) {
  const key = handle ? `${PROGRESS_KEY}:${handle}` : null;
  const [progress, setProgress] = useState<Progress>(emptyProgress());
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (!key) return;
    try {
      setProgress(parseProgress(window.localStorage.getItem(key)));
    } catch {
      setProgress(emptyProgress());
    }
    setLoaded(true);
  }, [key]);
  const save = useCallback(
    (next: Progress) => {
      setProgress(next);
      if (!key) return;
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        // This visit only.
      }
    },
    [key],
  );
  return { progress, save, loaded };
}

export default function LearningCenter() {
  const { ready, viewer, locale } = useStaff();
  const t = useTx();
  const params = useSearchParams();
  const { progress, save, loaded } = useProgress(viewer?.handle ?? null);
  if (!ready || !loaded) return <p className="p-6 text-[15px] text-slate-600">{t("Cargando…", "Loading…")}</p>;
  const loc: Locale = locale === "en" ? "en" : "es";
  const moduleId = params.get("m");
  const practice = params.get("practica");
  const firstName = (viewer?.name ?? "").split(" ")[0] ?? "";
  if (moduleId) {
    const m = MODULE_BY_ID.get(moduleId);
    if (m && isOpen(progress, m)) return <ModuleView key={m.id} module={m} progress={progress} save={save} loc={loc} />;
  }
  if (practice) return <Practice key={practice} chosen={SCENARIO_BY_ID.get(practice) ?? null} progress={progress} save={save} loc={loc} />;
  return <Path progress={progress} loc={loc} firstName={firstName} />;
}

// ── The path ─────────────────────────────────────────────────────────────

function Path({ progress, loc, firstName }: { progress: Progress; loc: Locale; firstName: string }) {
  const t = useTx();
  const passed = passedCount(progress);
  const total = MODULES.length + COMING.length;
  const next = nextModule(progress);
  const missed = mostMissed(progress);
  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-5 p-4 md:p-6" data-testid="learn-path">
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-amber-800">{t("Centro de aprendizaje", "Learning center")}</p>
          <h1 className="mt-1 font-display text-[28px] font-bold leading-tight text-blue-950">
            {firstName ? t(`Hola, ${firstName}. `, `Hi, ${firstName}. `) : ""}
            {t("Tu camino: Ventas de Credalti por WhatsApp", "Your path: Credalti sales on WhatsApp")}
          </h1>
          <p className="mt-2 max-w-2xl text-[15px] text-slate-600">
            {t(
              "Lo que Itzel y Mario hacen cada día, en módulos cortos. Cada módulo termina con preguntas: lo pasas cuando contestas todas bien. Si fallas una, te dice por qué y vuelve al final.",
              "What Itzel and Mario do every day, in short modules. Each module ends with questions: you pass when you get them all right. Miss one and it tells you why and comes back at the end.",
            )}
          </p>
        </div>
        <div className="min-w-[220px] rounded-2xl border border-slate-200 bg-white px-4 py-3" data-testid="learn-progress">
          <p className="text-[13px] text-slate-600">{t("Tu avance", "Your progress")}</p>
          <p className="font-display text-[26px] font-bold text-blue-950">{t(`${passed} de ${total}`, `${passed} of ${total}`)}</p>
          <div className="mt-1 h-2 rounded-full bg-slate-200" aria-hidden="true">
            <div className="h-2 rounded-full bg-amber-400" style={{ width: `${Math.round((passed / total) * 100)}%` }} />
          </div>
        </div>
      </div>

      <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" aria-label={t("Módulos", "Modules")}>
        {MODULES.map((m) => {
          const done = isPassed(progress, m.id);
          const open = isOpen(progress, m);
          const current = next?.id === m.id;
          const misses = Object.values(progress.modules[m.id]?.misses ?? {}).reduce((a, b) => a + b, 0);
          return (
            <li key={m.id} className={`flex flex-col gap-2 rounded-2xl p-4 ${current ? "bg-blue-950 text-white" : "border border-slate-200 bg-white"}`} data-testid={`learn-module-${m.id}`}>
              <p className={`text-[12px] font-semibold ${done ? "text-emerald-700" : current ? "text-amber-300" : "text-slate-500"}`} {...(current ? { "data-on-navy": "" } : {})}>
                {done ? t("✓ Pasado", "✓ Passed") : current ? t("Ahora", "Now") : open ? t("Abierto", "Open") : t(`Se abre al pasar el ${m.n - 1}`, `Opens after module ${m.n - 1}`)}
                {` · ${m.minutes} min`}
                {done && misses > 0 ? t(` · ${misses} intentos fallidos`, ` · ${misses} missed tries`) : ""}
              </p>
              <strong className="text-[16px] leading-snug">{`${m.n}. ${m.title[loc]}`}</strong>
              <span className={`text-[13.5px] ${current ? "text-slate-300" : "text-slate-600"}`}>{m.summary[loc]}</span>
              {open && (
                <Link href={`/equipo/aprende?m=${m.id}`} className={current ? `${GOLD} mt-1 self-start` : "mt-1 inline-flex min-h-11 items-center self-start text-[14px] font-semibold text-blue-700 underline-offset-2 hover:underline"}>
                  {done ? t("Repasar", "Review") : current ? t("Empezar", "Start") : t("Abrir", "Open")}
                </Link>
              )}
            </li>
          );
        })}
        {COMING.map((c) => (
          <li key={c.n} className="flex flex-col gap-2 rounded-2xl border border-dashed border-slate-300 bg-white/60 p-4">
            <p className="text-[12px] font-semibold text-slate-500">{t("Pronto · Itzel y Mario lo aprueban primero", "Coming · Itzel and Mario approve it first")}</p>
            <strong className="text-[16px] leading-snug text-slate-700">{`${c.n}. ${c.title[loc]}`}</strong>
            <span className="text-[13.5px] text-slate-600">{c.summary[loc]}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap gap-3">
        <Link href="/equipo/aprende?practica=1" className="flex min-w-[280px] flex-1 flex-col gap-1 rounded-2xl border border-slate-300 bg-white p-4 hover:border-blue-700" data-testid="learn-practice-link">
          <strong className="text-[15px] text-blue-950">{t("Practicar con un prospecto de ejemplo", "Practice with a sample lead")}</strong>
          <span className="text-[13.5px] text-slate-600">
            {t("Un prospecto inventado te escribe por WhatsApp. Tú contestas y se revisa con las reglas de Itzel.", "A made-up lead writes on WhatsApp. You answer and it's checked against Itzel's rules.")}
            {` ${t(`${Object.keys(progress.practice).length} de ${SCENARIOS.length} practicados.`, `${Object.keys(progress.practice).length} of ${SCENARIOS.length} practiced.`)}`}
          </span>
        </Link>
        <div className="flex min-w-[280px] flex-1 flex-col gap-1 rounded-2xl border border-dashed border-slate-300 bg-white/60 p-4">
          <strong className="text-[15px] text-slate-700">{t("Llamada de práctica con IA · después", "Practice call with AI · later")}</strong>
          <span className="text-[13.5px] text-slate-600">{t("Un cliente que habla: enojado, confundido, pide garantía.", "A client who talks: angry, confused, asking for a guarantee.")}</span>
        </div>
      </div>

      {missed.length > 0 && (
        <section className="rounded-2xl border border-slate-200 bg-white p-4" data-testid="learn-missed">
          <h2 className="text-[15px] font-semibold text-blue-950">{t("Donde más te equivocas", "Where you slip most")}</h2>
          <ul className="mt-2 flex flex-col gap-1 text-[14px] text-slate-700">
            {missed.map((x) => {
              const q = MODULE_BY_ID.get(x.moduleId)?.questions.find((qq) => qq.id === x.questionId);
              return q ? <li key={x.questionId}>{`${q.prompt[loc]} · ${t(`${x.misses} veces`, `${x.misses} times`)}`}</li> : null;
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

// ── A module: the lesson, then the questions ─────────────────────────────

function ModuleView({ module: m, progress, save, loc }: { module: Module; progress: Progress; save: (p: Progress) => void; loc: Locale }) {
  const t = useTx();
  const [quiz, setQuiz] = useState<QuizRun | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const after = MODULES.find((x) => x.n === m.n + 1);
  const question = quiz ? m.questions.find((q) => q.id === quiz.queue[0]) : undefined;
  const choice = question && picked !== null ? question.options[picked] : null;

  const pick = (i: number) => {
    if (!quiz || !question || picked !== null) return;
    setPicked(i);
    if (!question.options[i]!.right) save(recordMiss(progress, m.id, question.id));
  };
  const next = () => {
    if (!quiz || !choice) return;
    const run = answer(quiz, choice.right);
    setPicked(null);
    setQuiz(run);
    if (runDone(run)) save(recordPass(progress, m.id, new Date()));
  };
  const copy = async (i: number, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(i);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-6" data-testid="learn-module">
      <Link href="/equipo/aprende" className={BACK_LINK}>
        ‹ {t("Tu camino", "Your path")}
      </Link>
      <div>
        <p className="text-[12px] font-semibold uppercase tracking-[0.16em] text-amber-800">{t(`Módulo ${m.n} · ${m.minutes} min`, `Module ${m.n} · ${m.minutes} min`)}</p>
        <h1 className="mt-1 font-display text-[26px] font-bold leading-tight text-blue-950">{m.title[loc]}</h1>
        <p className="mt-1 text-[13px] text-slate-500">{t("De dónde viene: ", "Where it comes from: ")}{m.source[loc]}</p>
      </div>

      {!quiz ? (
        <div className="flex flex-col gap-4 lg:flex-row">
          <section className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5 text-[15px] leading-relaxed text-slate-800" data-testid="learn-lesson">
            {m.lesson[loc].map((p) => (
              <p key={p}>{p}</p>
            ))}
            <button type="button" className={`${PRIMARY_BUTTON} mt-2 self-start`} onClick={() => setQuiz(startRun(m))} data-testid="learn-start-quiz">
              {t(`Empezar las ${m.questions.length} preguntas`, `Start the ${m.questions.length} questions`)}
            </button>
          </section>
          <aside className="flex w-full flex-col gap-3 lg:w-[380px]">
            {m.itzel && (
              <div className="rounded-2xl bg-blue-950 p-4 text-[14px] leading-relaxed text-white">
                <p className="font-semibold text-amber-300" data-on-navy="">{t("Itzel, en sus palabras", "Itzel, in her own words")}</p>
                <p className="mt-1 text-slate-200">{m.itzel[loc]}</p>
              </div>
            )}
            {m.sayThis.length > 0 && (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4" data-testid="learn-say-this">
                <p className="text-[13px] font-semibold text-emerald-900">{t("Dilo así", "Say it like this")}</p>
                {m.sayThis.map((s, i) => (
                  <div key={s.es} className="mt-2 rounded-xl bg-white p-3 text-[14px] text-slate-800">
                    <p>{s[loc]}</p>
                    <button type="button" className="mt-1 min-h-10 text-[13px] font-semibold text-blue-700 underline-offset-2 hover:underline" onClick={() => void copy(i, s[loc])}>
                      {copied === i ? t("Copiado", "Copied") : t("Copiar", "Copy")}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </aside>
        </div>
      ) : runDone(quiz) ? (
        <section className="flex flex-col items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-6" data-testid="learn-passed">
          <p className="font-display text-[24px] font-bold text-emerald-900">{t("¡Módulo pasado!", "Module passed!")}</p>
          <p className="text-[15px] text-emerald-900">
            {quiz.wrong === 0
              ? t("Todas bien a la primera.", "All right on the first try.")
              : t(`Todas bien. Te equivocaste ${quiz.wrong} ${quiz.wrong === 1 ? "vez" : "veces"} en el camino: eso también es aprender.`, `All right. You missed ${quiz.wrong} ${quiz.wrong === 1 ? "time" : "times"} along the way: that's learning too.`)}
          </p>
          <div className="flex flex-wrap gap-2">
            {after ? (
              <Link href={`/equipo/aprende?m=${after.id}`} className={GOLD} data-testid="learn-next-module">
                {t(`Siguiente: ${after.title.es}`, `Next: ${after.title.en}`)}
              </Link>
            ) : (
              <Link href="/equipo/aprende?practica=1" className={GOLD}>
                {t("Ahora, a practicar", "Now, practice")}
              </Link>
            )}
            <Link href="/equipo/aprende" className={SECONDARY_BUTTON}>
              {t("Tu camino", "Your path")}
            </Link>
          </div>
        </section>
      ) : question ? (
        <section className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-5" data-testid="learn-question">
          <div className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-slate-500">
            <span className="flex-1">{t(`Faltan ${quiz.queue.length} de ${m.questions.length}`, `${quiz.queue.length} of ${m.questions.length} to go`)}</span>
            <span className="text-emerald-700">{t(`${quiz.right} bien`, `${quiz.right} right`)}</span>
          </div>
          <h2 className="text-[18px] font-semibold leading-snug text-blue-950">{question.prompt[loc]}</h2>
          <div className="flex flex-col gap-2" role="group" aria-label={t("Respuestas", "Answers")}>
            {question.options.map((o, i) => {
              const tone =
                picked === null ? "border-slate-300 bg-white hover:border-blue-700" : i === picked ? (o.right ? "border-emerald-600 bg-emerald-50" : "border-red-600 bg-red-50") : o.right && choice?.right ? "border-slate-200 bg-white" : "border-slate-200 bg-white opacity-70";
              return (
                <button key={o.text.es} type="button" disabled={picked !== null} onClick={() => pick(i)} className={`min-h-12 rounded-xl border-2 px-4 py-3 text-left text-[15px] leading-snug text-slate-900 ${tone}`} data-testid={`learn-option-${i}`} data-right={o.right ? "1" : "0"}>
                  {o.text[loc]}
                </button>
              );
            })}
          </div>
          {choice && (
            <div className={`rounded-xl px-4 py-3 text-[14.5px] leading-relaxed ${choice.right ? "bg-emerald-50 text-emerald-900" : "bg-red-50 text-red-900"}`} role="status" data-testid="learn-feedback">
              <strong>{choice.right ? t("¡Eso es! ", "That's it! ") : t("Todavía no. ", "Not yet. ")}</strong>
              {choice.why[loc]}
              {!choice.right && <span className="block text-slate-600">{t("Esta pregunta vuelve al final.", "This question comes back at the end.")}</span>}
            </div>
          )}
          <button type="button" className={`${PRIMARY_BUTTON} self-start`} disabled={!choice} onClick={next} data-testid="learn-next">
            {t("Siguiente", "Next")}
          </button>
        </section>
      ) : null}
    </div>
  );
}

// ── Practice ─────────────────────────────────────────────────────────────

function Practice({ chosen, progress, save, loc }: { chosen: Scenario | null; progress: Progress; save: (p: Progress) => void; loc: Locale }) {
  const t = useTx();
  const [reply, setReply] = useState("");
  const [grade, setGrade] = useState<Grade | null>(null);
  const [coachState, setCoachState] = useState<{ busy: boolean; tip?: string; rewrite?: string | null; error?: string }>({ busy: false });
  const coachOn = useMemo(() => isSupabaseConfigured(), []);
  const index = chosen ? SCENARIOS.findIndex((s) => s.id === chosen.id) : -1;
  const after = index >= 0 ? SCENARIOS[index + 1] : undefined;

  if (!chosen) {
    return (
      <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-6" data-testid="learn-practice-list">
        <Link href="/equipo/aprende" className={BACK_LINK}>
          ‹ {t("Tu camino", "Your path")}
        </Link>
        <h1 className="font-display text-[26px] font-bold text-blue-950">{t("Practicar: prospectos de ejemplo", "Practice: sample leads")}</h1>
        <p className="max-w-2xl text-[15px] text-slate-600">{t("Personas inventadas que escriben como escriben los prospectos de verdad. Contesta como en WhatsApp.", "Made-up people who write the way real leads do. Answer as you would on WhatsApp.")}</p>
        <ul className="grid gap-3 sm:grid-cols-2">
          {SCENARIOS.map((s, i) => {
            const p = progress.practice[s.id];
            return (
              <li key={s.id}>
                <Link href={`/equipo/aprende?practica=${s.id}`} className="flex min-h-full flex-col gap-1 rounded-2xl border border-slate-200 bg-white p-4 hover:border-blue-700" data-testid={`learn-scenario-${s.id}`}>
                  <span className="text-[12px] font-semibold text-slate-500">{t(`Escenario ${i + 1}`, `Scenario ${i + 1}`)}{p ? t(` · mejor: ${p.best} de ${s.checks.length}`, ` · best: ${p.best} of ${s.checks.length}`) : ""}</span>
                  <strong className="text-[15px] text-blue-950">{s.title[loc]}</strong>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  const check = () => {
    const g = gradeReply(chosen, reply);
    setGrade(g);
    setCoachState({ busy: false });
    if (reply.trim()) save(recordPractice(progress, chosen.id, g.score));
  };
  const askAlti = async () => {
    setCoachState({ busy: true });
    const res = await fetch("/api/staff/training/coach", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ scenarioId: chosen.id, reply, locale: loc }) }).catch(() => null);
    const data = res ? ((await res.json().catch(() => null)) as { tip?: string; rewrite?: string | null; error?: string } | null) : null;
    if (res?.ok && data?.tip) setCoachState({ busy: false, tip: data.tip, rewrite: data.rewrite ?? null });
    else setCoachState({ busy: false, error: res?.status === 503 ? t("Los consejos de Alti todavía no están configurados. La revisión con las reglas sí funciona.", "Alti's coaching isn't set up yet. The rule check still works.") : t("Alti no pudo ahora. Intenta otra vez.", "Alti couldn't right now. Try again.") });
  };

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-4 p-4 md:p-6" data-testid="learn-practice">
      <Link href="/equipo/aprende?practica=1" className={BACK_LINK}>
        ‹ {t("Escenarios", "Scenarios")}
      </Link>
      <h1 className="font-display text-[24px] font-bold text-blue-950">{t(`Escenario ${index + 1}: `, `Scenario ${index + 1}: `)}{chosen.title[loc]}</h1>
      <div className="flex flex-col gap-4 lg:flex-row">
        <section className="flex min-w-0 flex-1 flex-col gap-3 rounded-2xl bg-[#EFE7DC] p-4" aria-label={t("Chat de práctica", "Practice chat")}>
          <p className="text-[12.5px] text-slate-600">{t("Prospecto de práctica · persona inventada", "Practice lead · made-up person")}</p>
          <p className="max-w-[85%] self-start rounded-xl bg-white px-3 py-2 text-[15px] text-slate-900" data-testid="learn-lead">{chosen.lead[loc]}</p>
          {grade && reply.trim() && <p className="max-w-[85%] self-end whitespace-pre-wrap rounded-xl bg-[#D9FDD3] px-3 py-2 text-[15px] text-slate-900">{reply}</p>}
          <label className="mt-auto flex flex-col gap-1 text-[13px] font-medium text-slate-700">
            {t("Tu respuesta", "Your answer")}
            <textarea value={reply} onChange={(e) => { setReply(e.target.value); setGrade(null); }} rows={3} maxLength={1200} className="rounded-xl border border-slate-300 bg-white p-3 text-[15px] text-slate-900" placeholder={t("Escribe como en WhatsApp…", "Write as you would on WhatsApp…")} data-testid="learn-reply" />
          </label>
          <button type="button" className={`${PRIMARY_BUTTON} self-start`} disabled={!reply.trim()} onClick={check} data-testid="learn-check">
            {t("Revisar mi respuesta", "Check my answer")}
          </button>
        </section>
        <section className="flex w-full flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 lg:w-[420px]" data-testid="learn-grade">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-amber-800">{t("Revisión con las reglas de Itzel", "Checked against Itzel's rules")}</p>
          {!grade ? (
            <p className="text-[14px] text-slate-600">{t("Escribe tu respuesta y tócale «Revisar».", "Write your answer and tap “Check”.")}</p>
          ) : (
            <>
              <p className="font-display text-[28px] font-bold text-blue-950" data-testid="learn-score">{t(`${grade.score} de ${grade.total}`, `${grade.score} of ${grade.total}`)}</p>
              <ul className="flex flex-col gap-2 text-[14px] leading-snug">
                {grade.results.map((r) => (
                  <li key={r.id} className="flex gap-2">
                    <span className={r.ok ? "font-semibold text-emerald-700" : "font-semibold text-red-700"} aria-hidden="true">{r.ok ? "✓" : "✗"}</span>
                    <span className="text-slate-800"><span className="sr-only">{r.ok ? t("Bien: ", "Good: ") : t("Falta: ", "Missing: ")}</span>{r.note[loc]}</span>
                  </li>
                ))}
              </ul>
              <div className="rounded-xl bg-slate-50 p-3 text-[14px] text-slate-800">
                <p className="text-[12.5px] font-semibold text-slate-600">{t("Lo que busca: ", "What it's after: ")}{chosen.goal[loc]}</p>
                <p className="mt-1">{t("Una buena respuesta: ", "A good answer: ")}«{chosen.model[loc]}»</p>
              </div>
              {coachOn && (
                <div className="flex flex-col gap-2">
                  <button type="button" className={`${SECONDARY_BUTTON} self-start`} disabled={coachState.busy} onClick={() => void askAlti()} data-testid="learn-coach">
                    {coachState.busy ? t("Alti está leyendo…", "Alti is reading…") : t("Pedir consejo a Alti", "Ask Alti for a tip")}
                  </button>
                  {coachState.tip && (
                    <div className="rounded-xl bg-blue-950 p-3 text-[14px] text-white">
                      <p className="font-semibold text-amber-300" data-on-navy="">Alti · IA</p>
                      <p className="mt-1">{coachState.tip}</p>
                      {coachState.rewrite && <p className="mt-2 text-slate-200">«{coachState.rewrite}»</p>}
                    </div>
                  )}
                  {coachState.error && <p className="text-[13px] text-red-700" role="alert">{coachState.error}</p>}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <button type="button" className={SECONDARY_BUTTON} onClick={() => { setGrade(null); setReply(""); }}>
                  {t("Otra vez", "Try again")}
                </button>
                {after && (
                  <Link href={`/equipo/aprende?practica=${after.id}`} className={GOLD}>
                    {t("Siguiente escenario", "Next scenario")}
                  </Link>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
