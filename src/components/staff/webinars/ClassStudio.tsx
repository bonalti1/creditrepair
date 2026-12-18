"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { useStaffLocale, useTx } from "@/lib/staff/i18n/StaffLocale";
import { can } from "@/lib/staff/permissions";
import { useViewer } from "@/lib/staff/useStaff";
import { applyDemoAction, demoClass, demoClassView, type DemoClass } from "@/lib/webinars/room/classDemo";
import { maskDigits, type StaffClassView } from "@/lib/webinars/room/classRoom";
import { CLASS_PARTS, partFor, stepLabel } from "@/lib/webinars/room/runOfShow";
import { BACK_LINK, DemoNote, NoAccess } from "@/components/staff/ui";
import StudioVideo from "./StudioVideo";

// The class studio (docs/WEBINAR-STEP2.md; mockups 3 and 7 in one screen):
// the run of show, what every screen shows (the step, the question on air, the
// next-step card, who is on stage), the recording switch, Alti's autopilot
// (administrators), and Alti's inbox: questions grouped to put on air, Alti's
// drafts waiting for an OK, the people who need a person, raised hands, the
// chat and the held lines. Any number of teammates can have it open at once:
// each screen asks every 2 seconds ("?rev=" answers 204 when nothing moved)
// and every click is one action on the server, so the screens agree.

const POLL_MS = 2_000;
const HIDDEN_POLL_MS = 10_000;

type View = StaffClassView & { tag?: string; admin?: boolean; me?: string };
type Action = Record<string, unknown> & { action: string };
type Tab = "air" | "ok" | "person" | "hands" | "chat" | "held";

const PANEL = "rounded-2xl border border-white/10 bg-white/[0.04]";
const DARK_BUTTON = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-white/20 px-3.5 text-[13.5px] font-medium text-white hover:bg-white/10 disabled:opacity-50";
const GOLD_BUTTON = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-amber-400 px-4 text-[13.5px] font-semibold text-blue-950 hover:bg-amber-300 disabled:opacity-50";
const GREEN_BUTTON = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-emerald-500 px-4 text-[13.5px] font-semibold text-blue-950 hover:bg-emerald-400 disabled:opacity-50";
const RED_BUTTON = "inline-flex min-h-10 items-center justify-center rounded-full bg-red-500 px-4 text-[13.5px] font-semibold text-white hover:bg-red-400 disabled:opacity-50";
const INPUT = "w-full rounded-xl border border-white/15 bg-white/[0.06] px-3 py-2 text-[14px] text-white placeholder:text-slate-400 focus:border-amber-300 focus:outline-none";

function clock(fromIso: string | null, now: Date): string {
  if (!fromIso) return "0:00";
  const total = Math.max(0, Math.floor((now.getTime() - new Date(fromIso).getTime()) / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  return `${h > 0 ? `${h}:${String(m).padStart(2, "0")}` : m}:${String(s).padStart(2, "0")}`;
}

function DarkSwitch({ on, label, disabled, onChange, testId }: { on: boolean; label: string; disabled?: boolean; onChange: (next: boolean) => void; testId?: string }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} onClick={() => onChange(!on)} data-testid={testId} className="inline-flex h-10 shrink-0 items-center rounded-full disabled:cursor-not-allowed disabled:opacity-50">
      <span aria-hidden="true" className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors motion-reduce:transition-none ${on ? "bg-emerald-500" : "bg-slate-500"}`}>
        <span className={`inline-block h-4 w-4 rounded-full bg-white shadow transition-transform motion-reduce:transition-none ${on ? "translate-x-6" : "translate-x-1"}`} />
      </span>
    </button>
  );
}

export default function ClassStudio() {
  const t = useTx();
  const { locale } = useStaffLocale();
  const { id } = useParams<{ id: string }>();
  const { viewer, ready } = useViewer();
  const demo = !isSupabaseConfigured();
  const [view, setView] = useState<View | null | undefined>(undefined);
  const [demoState, setDemoState] = useState<DemoClass | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [lang, setLang] = useState<"en" | "es">(locale);
  const [tab, setTab] = useState<Tab>("ok");
  const [note, setNote] = useState<{ text: string; tone: "ok" | "error" } | null>(null);
  const [busy, setBusy] = useState(false);
  const tag = useRef<string>("");
  const canView = can(viewer?.role, "webinars.view");
  const admin = demo ? can(viewer?.role, "webinars.manage") : Boolean(view?.admin);
  const me = viewer?.name ?? "Team";

  const load = useCallback(async () => {
    if (demo) return;
    try {
      const res = await fetch(`/api/staff/webinars/${id}/class${tag.current ? `?rev=${encodeURIComponent(tag.current)}` : ""}`, { cache: "no-store" });
      if (res.status === 204) return;
      if (res.status === 404) return setView(null);
      if (!res.ok) return;
      const v = (await res.json()) as View;
      tag.current = v.tag ?? "";
      setView(v);
    } catch {
      // A missed poll; the next one catches up.
    }
  }, [demo, id]);

  useEffect(() => {
    if (!ready || !canView) return;
    if (demo) {
      const c = demoClass(new Date());
      setDemoState(c);
      return;
    }
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      await load();
      if (!stop) timer = setTimeout(tick, document.hidden ? HIDDEN_POLL_MS : POLL_MS);
    };
    void tick();
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [ready, canView, demo, load]);

  useEffect(() => {
    if (demoState) setView(demoClassView(demoState, demoState.autopilot ? me : null));
  }, [demoState, me]);

  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(i);
  }, []);

  const problem = (code: string): string => {
    switch (code) {
      case "closed":
        return t("Publica la clase y empieza cuando abra la sala.", "Publish the class and start when the room opens.");
      case "no_pass":
        return t("Configura la clave de acceso de la sala.", "Configure the room signing secret.");
      case "video_offline":
        return t("No se pudo verificar la sala de Daily. Revisa la configuración y vuelve a intentar.", "Could not verify the Daily room. Check setup and retry.");
      case "no_host":
        return t("Primero entra con cámara y micrófono. Espera unos segundos y vuelve a empezar.", "Join with camera and mic first. Wait a few seconds and try starting again.");
      case "edit_refused":
        return t("Ese texto rompe una regla (una promesa, datos personales o hablar de puntaje). Cámbialo.", "Those words break a rule (a promise, a personal detail or score talk). Change them.");
      case "personal":
        return t("Eso parece un dato personal; no sale al aire.", "That looks like a personal detail; it can't go on air.");
      case "stage_full":
        return t("Ya hay 3 personas en el escenario. Baja a alguien primero.", "There are already 3 people on stage. Bring someone back first.");
      case "not_a_draft":
        return t("Otra persona del equipo ya se encargó.", "Someone else on the team already handled it.");
      case "admin_only":
        return t("Solo un administrador puede cambiar esto.", "Only an administrator can switch this.");
      default:
        return t("No se pudo. Intenta otra vez.", "That didn't go through. Try again.");
    }
  };

  const act = async (a: Action, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      if (demo) {
        setDemoState((c) => (c ? applyDemoAction(c, a as Parameters<typeof applyDemoAction>[1], me) : c));
        if (done) setNote({ text: done, tone: "ok" });
        return true;
      }
      const res = await fetch(`/api/staff/webinars/${id}/class`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(a) });
      const out = (await res.json().catch(() => ({}))) as { code?: string; recording?: string };
      if (!res.ok) {
        setNote({ text: problem(String(out.code ?? "")), tone: "error" });
        return false;
      }
      if (out.recording && !["started", "stopped", "already"].includes(out.recording)) {
        setNote({ text: t("Cambio guardado. Daily no confirmó la grabación. Revisa el panel de video.", "Change saved. Daily did not confirm recording status. Check the video panel."), tone: "error" });
      } else if (done) setNote({ text: done, tone: "ok" });
      tag.current = "";
      await load();
      return true;
    } catch {
      setNote({ text: t("No se pudo confirmar el cambio. Actualiza antes de reintentar.", "Could not confirm this change. Refresh before retrying."), tone: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (!ready || view === undefined) return <div className="h-40" aria-busy="true" />;
  if (!canView) return <NoAccess title={t("Estudio de la clase", "Class studio")} reason={t("Tu rol no ve los webinars.", "Your role doesn't see webinars.")} />;
  if (view === null)
    return (
      <main className="min-w-0">
        <Link href={`/equipo/webinars/${id}`} className={BACK_LINK}>‹ {t("Webinar", "Webinar")}</Link>
        <p className="card mt-3 px-5 py-4 text-[14px] text-slate-600">{t("Este webinar no es una clase en la sala de Credalti.", "This webinar isn't a class in Credalti's room.")}</p>
      </main>
    );

  const st = view.state;
  const live = Boolean(st.startedAt && !st.endedAt);
  const ended = Boolean(st.endedAt);
  const part = partFor(st.step);
  const onStage = view.hands.filter((h) => h.state === "on_stage");
  const raised = view.hands.filter((h) => h.state === "raised");
  const tabs: Array<{ key: Tab; label: string; count: number }> = [
    { key: "air", label: t("Al aire", "On air"), count: view.onAir.filter((g) => !g.answered).length },
    { key: "ok", label: t("Tu aprobación", "Needs your OK"), count: view.counts.drafts },
    { key: "person", label: t("Para una persona", "Needs a person"), count: view.counts.needsPerson },
    { key: "hands", label: t("Manos", "Hands"), count: raised.length },
    { key: "chat", label: t("Chat", "Chat"), count: view.counts.chat },
    { key: "held", label: t("Retenidos", "Held"), count: view.counts.held },
  ];

  return (
    <main className="min-w-0">
      <Link href={`/equipo/webinars/${id}`} className={BACK_LINK}>‹ {t("Webinar", "Webinar")}</Link>
      {demo && <DemoNote>{t("una clase de muestra con personas inventadas; los cambios se quedan en esta pestaña.", "a sample class with made-up people; changes stay in this tab.")}</DemoNote>}

      <div className="mt-3 overflow-hidden rounded-3xl bg-[#0E1A2E] text-white shadow-lg" data-testid="class-studio">
        {/* Header: state, clock, counts, the two switches, language, start / end. */}
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-white/10 px-5 py-3">
          {live ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-red-500 px-2.5 py-1 text-[12px] font-semibold tracking-wide" data-testid="studio-live">
              <span className="h-2 w-2 rounded-full bg-white" aria-hidden="true" />
              {t("EN VIVO", "LIVE")} · {clock(st.startedAt, now)}
            </span>
          ) : (
            <span className="rounded-full bg-white/10 px-2.5 py-1 text-[12px] font-semibold tracking-wide text-slate-200">{ended ? t("TERMINÓ", "ENDED") : t("SIN EMPEZAR", "NOT STARTED")}</span>
          )}
          <span className="text-[13.5px] text-slate-300">
            <strong className="font-semibold text-white">{view.viewers}</strong> {t("en esta sala de chat", "in this chat")} · <strong className="font-semibold text-white">{onStage.length}</strong> {t("en escenario", "on stage")} · <strong className="font-semibold text-white">{view.counts.people}</strong> {t("escribieron", "wrote")}
          </span>
          <span className="ml-auto flex flex-wrap items-center gap-x-4 gap-y-1">
            <label className="flex items-center gap-2 text-[13.5px]">
              {view.state.recording && <span className="rounded bg-red-500/90 px-1.5 text-[11px] font-semibold" data-testid="studio-rec">{t("Solicitada", "Requested")}</span>}
              {t("Grabar la clase", "Record the class")}
              <DarkSwitch on={view.recordClass} label={t("Grabar la clase", "Record the class")} disabled={busy || ended} onChange={(on) => void act({ action: "record_class", on }, on ? t("Se solicitó la grabación.", "Recording requested.") : t("Grabación apagada.", "Recording off."))} testId="studio-record" />
            </label>
            <label className="flex items-center gap-2 text-[13.5px]" title={admin ? undefined : t("Solo un administrador lo cambia.", "Only an administrator changes it.")}>
              {t("Alti en piloto automático", "Alti on autopilot")}
              <DarkSwitch on={view.autopilot.on} label={t("Alti en piloto automático", "Alti on autopilot")} disabled={busy || !admin} onChange={(on) => void act({ action: "autopilot", on }, on ? t("Alti publica sus respuestas solo.", "Alti posts its answers on its own.") : t("Las respuestas de Alti esperan tu aprobación.", "Alti's answers wait for your OK."))} testId="studio-autopilot" />
            </label>
            <span className="flex rounded-full border border-white/20 p-0.5 text-[12.5px]" role="group" aria-label={t("Idioma del guion", "Script language")}>
              {(["en", "es"] as const).map((l) => (
                <button key={l} type="button" onClick={() => setLang(l)} aria-pressed={lang === l} className={`min-h-8 rounded-full px-2.5 font-medium ${lang === l ? "bg-white text-blue-950" : "text-slate-200"}`}>{l.toUpperCase()}</button>
              ))}
            </span>
            {!live ? (
              <button type="button" className={GREEN_BUTTON} disabled={busy} onClick={() => void act({ action: "start" }, t("La clase empezó.", "The class started."))} data-testid="studio-start">
                {ended ? t("Empezar otra vez", "Start again") : t("Empezar la clase", "Start the class")}
              </button>
            ) : (
              <button type="button" className={RED_BUTTON} disabled={busy} onClick={() => { if (window.confirm(t("¿Terminar la clase para todos?", "End the class for everyone?"))) void act({ action: "end" }, t("La clase terminó.", "The class ended.")); }} data-testid="studio-end">
                {t("Terminar la clase", "End class")}
              </button>
            )}
          </span>
        </header>

        {note && (
          <p className={`mx-5 mt-3 rounded-xl px-3 py-2 text-[13.5px] ${note.tone === "ok" ? "bg-emerald-500/15 text-emerald-200" : "bg-red-500/15 text-red-200"}`} role={note.tone === "ok" ? "status" : "alert"} data-testid="studio-note">
            {note.text}
          </p>
        )}
        {!view.autopilot.on && view.counts.drafts > 0 && (
          <p className="mx-5 mt-3 text-[13px] text-slate-300">{t("Alti no publica nada sin tu OK. Cuando veas que va bien, un administrador puede ponerlo en piloto automático.", "Alti posts nothing without your OK. Once you see it's good, an administrator can put it on autopilot.")}</p>
        )}

        <div className="grid gap-4 p-5 xl:grid-cols-[230px_minmax(0,1fr)_minmax(340px,420px)]">
          {/* Run of show */}
          <aside className={`${PANEL} p-3`} aria-label={t("Orden del show", "Run of show")}>
            <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{t("Orden del show · 60 min", "Run of show · 60 min")}</p>
            <ol className="mt-2 space-y-1">
              {CLASS_PARTS.map((p) => {
                const on = p.n === st.step;
                return (
                  <li key={p.n}>
                    <button type="button" disabled={busy} onClick={() => void act({ action: "step", step: p.n })} aria-current={on ? "step" : undefined} className={`flex w-full items-start gap-2 rounded-xl px-2 py-2 text-left text-[13.5px] ${on ? "bg-amber-400 text-blue-950" : p.n < st.step ? "text-slate-400 hover:bg-white/5" : "text-slate-100 hover:bg-white/5"}`} data-testid={`studio-step-${p.n}`}>
                      <span className="w-9 shrink-0 font-mono text-[12px] opacity-80">{p.at}:00</span>
                      <span className={on ? "font-semibold" : ""}>{p.title[lang]}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
            <p className="mt-3 px-1 text-[12px] leading-snug text-slate-400">{t("Tocar un paso lo cambia en todas las pantallas.", "Tapping a step changes it on every screen.")}</p>
          </aside>

          {/* What everyone sees, and the host's notes */}
          <section className="min-w-0 space-y-4">
            <StudioVideo webinarId={id} demo={demo} hands={view.hands} recordingWanted={st.recording} live={live} />
            <div className={`${PANEL} p-4`}>
              <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{t("En la pantalla de todos", "On screen for everyone")}</p>
              {part ? (
                <>
                  <p className="mt-2 text-[12px] font-semibold tracking-[0.12em] text-amber-300" data-on-navy>{stepLabel(part.n, lang)}</p>
                  <h2 className="font-display text-[24px] font-bold leading-tight" data-testid="studio-slide">{part.slide[lang]}</h2>
                </>
              ) : (
                <p className="mt-2 text-[15px] text-slate-300">{t("La sala espera. Empieza la clase cuando estés lista.", "The room is waiting. Start the class when you're ready.")}</p>
              )}

              {st.onAirText && (
                <div className="mt-3 flex flex-wrap items-end gap-3 rounded-xl bg-amber-400 px-3 py-2.5 text-blue-950" data-testid="studio-onair">
                  <p className="min-w-[60%] flex-1">
                    <span className="block text-[11px] font-semibold tracking-[0.12em]">{t("DEL CHAT", "FROM THE CHAT")} · {st.onAirCount} {t("preguntaron", "asked")}</span>
                    <span className="block text-[15.5px] font-medium leading-snug">{st.onAirText}</span>
                  </p>
                  <button type="button" disabled={busy} onClick={() => void act({ action: "on_air", text: null })} className="min-h-9 rounded-full border border-blue-950/30 px-3 text-[13px] font-medium hover:bg-blue-950/10">
                    {t("Quitar de la pantalla", "Take off screen")}
                  </button>
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-2">
                {onStage.length === 0 ? (
                  <span className="text-[13px] text-slate-400">{t("Nadie del público en el escenario.", "Nobody from the audience on stage.")}</span>
                ) : (
                  onStage.map((h) => (
                    <span key={h.entryId} className="inline-flex items-center gap-2 rounded-full bg-white/10 py-1 pl-3 pr-1 text-[13.5px]">
                      {h.displayName}
                      <button type="button" disabled={busy} onClick={() => void act({ action: "hand", entryId: h.entryId, state: "down" })} className="min-h-8 rounded-full px-2 text-[12.5px] text-slate-200 hover:bg-white/10">{t("Regresar", "Back to audience")}</button>
                    </span>
                  ))
                )}
              </div>
            </div>

            <div className={`${PANEL} flex flex-wrap items-center gap-3 p-4 ${st.nextStepShown ? "ring-2 ring-emerald-400" : ""}`}>
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{st.nextStepShown ? t("EN TODAS LAS PANTALLAS", "ON EVERY SCREEN") : t("Tarjeta del siguiente paso", "Next-step card")}</p>
                <p className="mt-1 text-[15px] font-medium">{t("Revisemos tu reporte juntos", "Let's review your report together")}</p>
                <p className="text-[13px] text-slate-400">{t("Las cuatro opciones; nadie tiene que tocar nada.", "The four options; nobody has to tap anything.")}</p>
              </div>
              <button type="button" disabled={busy || !live} onClick={() => void act({ action: "next_step", show: !st.nextStepShown })} className={st.nextStepShown ? DARK_BUTTON : GOLD_BUTTON} data-testid="studio-next">
                {st.nextStepShown ? t("Ocultar el siguiente paso", "Hide next step") : t("Mostrar el siguiente paso a todos", "Show next step to everyone")}
              </button>
            </div>

            {part && (
              <div className={`${PANEL} p-4`} data-testid="studio-notes">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">
                  {t("Tus puntos", "Your points")} · {part.title[lang]} · {part.minutes} min
                </p>
                <ul className="mt-2 space-y-2 text-[14.5px] leading-relaxed text-slate-100">
                  {part.points[lang].map((p) => (
                    <li key={p} className="flex gap-2"><span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-amber-300" data-on-navy />{p}</li>
                  ))}
                </ul>
                <p className="mt-3 rounded-xl bg-white/5 px-3 py-2 text-[13px] text-slate-300">{t("Para el equipo:", "For the team:")} {part.cue[lang]}</p>
                <p className="mt-2 text-[11.5px] text-slate-500">{t("Guion en borrador: falta la aprobación de la dueña.", "Draft script: waiting for the owner's sign-off.")}</p>
              </div>
            )}
          </section>

          {/* Alti's inbox */}
          <section className={`${PANEL} min-w-0 p-3`} aria-label={t("Bandeja de Alti", "Alti inbox")}>
            <div className="px-1">
              <h2 className="text-[16px] font-semibold">{t("Bandeja de Alti", "Alti inbox")}</h2>
              <p className="text-[12.5px] leading-snug text-slate-400">{t("Alti lee cada mensaje, agrupa las preguntas y prepara respuestas. Tú decides.", "Alti reads every message, groups the questions and drafts answers. You decide.")}</p>
            </div>
            <div className="mt-2 flex flex-wrap gap-1" role="tablist">
              {tabs.map((x) => (
                <button key={x.key} type="button" role="tab" aria-selected={tab === x.key} onClick={() => setTab(x.key)} className={`min-h-9 rounded-full px-3 text-[13px] font-medium ${tab === x.key ? "bg-white text-blue-950" : "text-slate-200 hover:bg-white/10"}`} data-testid={`studio-tab-${x.key}`}>
                  {x.label}
                  {x.count > 0 && <span className={`ml-1.5 rounded-full px-1.5 text-[11px] ${tab === x.key ? "bg-blue-950 text-white" : x.key === "person" || x.key === "held" ? "bg-red-500 text-white" : "bg-white/15"}`}>{x.count}</span>}
                </button>
              ))}
            </div>
            <div className="mt-3 max-h-[640px] space-y-2 overflow-y-auto pr-1">
              {tab === "air" && <OnAirTab view={view} busy={busy} act={act} />}
              {tab === "ok" && <DraftsTab view={view} busy={busy} act={act} />}
              {tab === "person" && <PeopleTab view={view} busy={busy} act={act} />}
              {tab === "hands" && <HandsTab raised={raised} busy={busy} act={act} />}
              {tab === "chat" && <ChatTab view={view} busy={busy} act={act} />}
              {tab === "held" && <HeldTab view={view} />}
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}

type TabProps = { view: View; busy: boolean; act: (a: Action, done?: string) => Promise<boolean> };

function Empty({ children }: { children: React.ReactNode }) {
  return <p className="rounded-xl bg-white/5 px-3 py-4 text-center text-[13px] text-slate-400">{children}</p>;
}

function OnAirTab({ view, busy, act }: TabProps) {
  const t = useTx();
  if (view.onAir.length === 0) return <Empty>{t("Todavía no hay preguntas.", "No questions yet.")}</Empty>;
  return (
    <>
      <p className="px-1 text-[12.5px] text-slate-400">{t("¿La misma pregunta muchas veces? Alti la agrupa (los votos cuentan). Muéstrala y contéstala en vivo.", "Same question asked many times? Alti groups it (votes count). Show it and answer live.")}</p>
      {view.onAir.map((g) => {
        const showing = view.state.onAirText === g.text;
        return (
          <article key={g.messageIds[0]} className={`rounded-xl border p-3 ${showing ? "border-amber-300 bg-amber-300/10" : "border-white/10 bg-white/5"} ${g.answered ? "opacity-60" : ""}`} data-testid="studio-air-item">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-slate-400">{g.count} {t("preguntaron", "asked")}{g.answered ? ` · ${t("contestada", "answered")}` : ""}</p>
            <p className="mt-1 text-[14.5px] font-medium">{g.text}</p>
            <div className="mt-2 flex flex-wrap gap-2">
              {showing ? (
                <button type="button" className={DARK_BUTTON} disabled={busy} onClick={() => void act({ action: "on_air", text: null })}>{t("Quitar de la pantalla", "Take off screen")}</button>
              ) : (
                <button type="button" className={GOLD_BUTTON} disabled={busy} onClick={() => void act({ action: "on_air", text: g.text, count: g.count })} data-testid="studio-air-show">{t("Mostrar en pantalla", "Show on screen")}</button>
              )}
              <button type="button" className={DARK_BUTTON} disabled={busy} onClick={() => void act({ action: "answered", ids: g.messageIds, value: !g.answered })}>
                {g.answered ? t("Marcar sin contestar", "Mark unanswered") : t("Marcar contestada", "Mark answered")}
              </button>
            </div>
          </article>
        );
      })}
    </>
  );
}

function DraftsTab({ view, busy, act }: TabProps) {
  const t = useTx();
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  if (view.drafts.length === 0)
    return <Empty>{view.autopilot.on ? t("Alti está en piloto automático: publica sus respuestas solo.", "Alti is on autopilot: it posts its answers on its own.") : t("Nada espera tu aprobación.", "Nothing waits for your OK.")}</Empty>;
  return (
    <>
      <p className="px-1 text-[12.5px] text-slate-400">{t("Al aprobar, se publican como «Alti · IA · aprobado por el equipo».", "Approve and they post as “Alti · AI · approved by team”.")}</p>
      {view.drafts.map((d) => (
        <article key={d.id} className="rounded-xl border border-white/10 bg-white/5 p-3" data-testid="studio-draft">
          {d.question && (
            <>
              <p className="text-[12px] text-slate-400">{d.question.name} · {d.question.channel === "question" ? t("preguntas", "Q&A") : t("chat en vivo", "live chat")}</p>
              <p className="mt-0.5 text-[14.5px] font-medium">{d.question.text}</p>
            </>
          )}
          <p className="mt-2 text-[11px] font-semibold tracking-[0.12em] text-emerald-300">{t("BORRADOR DE ALTI", "ALTI'S DRAFT")}{d.source === "library" ? ` · ${t("respuesta guardada", "saved answer")}` : ""}</p>
          {editing === d.id ? (
            <textarea className={`${INPUT} mt-1`} rows={3} maxLength={1200} value={text} onChange={(e) => setText(e.target.value)} aria-label={t("Editar la respuesta", "Edit the answer")} />
          ) : (
            <p className="mt-1 text-[14px] leading-relaxed text-slate-100">{d.text}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {editing === d.id ? (
              <>
                <button type="button" className={GREEN_BUTTON} disabled={busy || !text.trim()} onClick={async () => { if (await act({ action: "approve", id: d.id, text }, t("Publicado en el chat.", "Posted to the chat."))) setEditing(null); }}>{t("Publicar", "Post")}</button>
                <button type="button" className={DARK_BUTTON} onClick={() => setEditing(null)}>{t("Cancelar", "Cancel")}</button>
              </>
            ) : (
              <>
                <button type="button" className={GREEN_BUTTON} disabled={busy} onClick={() => void act({ action: "approve", id: d.id }, t("Publicado en el chat.", "Posted to the chat."))} data-testid="studio-approve">{t("Aprobar y publicar", "Approve & post")}</button>
                <button type="button" className={DARK_BUTTON} disabled={busy} onClick={() => { setEditing(d.id); setText(d.text); }}>{t("Editar", "Edit")}</button>
                <button type="button" className={DARK_BUTTON} disabled={busy} onClick={() => void act({ action: "skip", id: d.id }, t("Omitido. Nadie vio el borrador.", "Skipped. Nobody saw the draft."))}>{t("Omitir", "Skip")}</button>
              </>
            )}
          </div>
        </article>
      ))}
    </>
  );
}

function PeopleTab({ view, busy, act }: TabProps) {
  const t = useTx();
  const [replies, setReplies] = useState<Record<string, string>>({});
  const reasons = useMemo(
    () => ({
      wants_call: { label: t("QUIERE UNA LLAMADA", "WANTS A CALL"), color: "border-l-amber-300" },
      upset: { label: t("MOLESTO", "UPSET"), color: "border-l-red-400" },
      file_change: { label: t("CAMBIO EN SU EXPEDIENTE", "CHANGE TO THEIR FILE"), color: "border-l-sky-300" },
      held_detail: { label: t("RETENIDO · DATOS PERSONALES", "HELD · PERSONAL INFO"), color: "border-l-red-400" },
    }),
    [t],
  );
  if (view.needsPerson.length === 0) return <Empty>{t("Nadie espera a una persona.", "Nobody is waiting for a person.")}</Empty>;
  return (
    <>
      <p className="px-1 text-[12.5px] text-slate-400">{t("Alti se los pasa a una persona. Tu respuesta llega a su chat privado.", "Alti hands these to a person. Your answer goes to their private chat.")}</p>
      {view.needsPerson.map((p) => {
        const r = reasons[p.reason];
        const reply = replies[p.entryId] ?? "";
        return (
          <article key={p.entryId} className={`rounded-xl border border-l-4 border-white/10 bg-white/5 p-3 ${r.color}`} data-testid="studio-person">
            <p className="text-[11px] font-semibold tracking-[0.12em] text-slate-300">{r.label} · {p.name}</p>
            <ul className="mt-2 space-y-1 text-[13.5px]">
              {p.thread.map((m) => (
                <li key={m.id} className={m.status === "held" ? "text-red-200" : m.author === "person" ? "text-white" : "text-slate-400"}>
                  <span className="font-medium">{m.name}:</span> {m.status === "held" ? maskDigits(m.text) : m.text}
                  {m.status === "held" && <span className="ml-1 text-[11px]">({t("retenido; solo el equipo lo ve", "held; only the team sees it")})</span>}
                </li>
              ))}
            </ul>
            <textarea className={`${INPUT} mt-2`} rows={2} maxLength={1200} value={reply} placeholder={t("Escribe tu respuesta…", "Write your answer…")} onChange={(e) => setReplies((x) => ({ ...x, [p.entryId]: e.target.value }))} aria-label={t(`Responder a ${p.name}`, `Answer ${p.name}`)} />
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" className={GOLD_BUTTON} disabled={busy || !reply.trim()} onClick={async () => { if (await act({ action: "reply", entryId: p.entryId, text: reply }, t("Respuesta enviada.", "Answer sent."))) setReplies((x) => ({ ...x, [p.entryId]: "" })); }}>{t("Responder", "Answer")}</button>
              <button type="button" className={DARK_BUTTON} disabled={busy} onClick={() => void act({ action: "handled", entryId: p.entryId }, t("Marcado como atendido.", "Marked as handled."))}>{t("Ya se atendió", "Handled")}</button>
            </div>
          </article>
        );
      })}
    </>
  );
}

function HandsTab({ raised, busy, act }: { raised: View["hands"]; busy: boolean; act: TabProps["act"] }) {
  const t = useTx();
  if (raised.length === 0) return <Empty>{t("Nadie levantó la mano.", "No raised hands.")}</Empty>;
  return (
    <>
      <p className="px-1 text-[12.5px] text-slate-400">{t("Hasta 3 personas en el escenario a la vez.", "Up to 3 people on stage at a time.")}</p>
      {raised.map((h) => (
        <article key={h.entryId} className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-white/5 p-3" data-testid="studio-hand">
          <span className="min-w-0 flex-1 text-[14.5px] font-medium">✋ {h.displayName}</span>
          <button type="button" className={GOLD_BUTTON} disabled={busy} onClick={() => void act({ action: "hand", entryId: h.entryId, state: "on_stage" })}>{t("Subir al escenario", "Bring on stage")}</button>
          <button type="button" className={DARK_BUTTON} disabled={busy} onClick={() => void act({ action: "hand", entryId: h.entryId, state: "down" })}>{t("Bajar la mano", "Lower hand")}</button>
        </article>
      ))}
    </>
  );
}

function ChatTab({ view, busy, act }: TabProps) {
  const t = useTx();
  const [text, setText] = useState("");
  const [filter, setFilter] = useState<"chat" | "questions">("chat");
  return (
    <>
      <div className="flex gap-1 px-1">
        {(["chat", "questions"] as const).map((f) => (
          <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)} className={`min-h-8 rounded-full px-3 text-[12.5px] ${filter === f ? "bg-white/15 text-white" : "text-slate-400"}`}>
            {f === "chat" ? t("Chat en vivo", "Live chat") : t("Preguntas", "Questions")}
          </button>
        ))}
      </div>
      {filter === "chat" ? (
        <>
          {view.chat.length === 0 && <Empty>{t("El chat está vacío.", "The chat is empty.")}</Empty>}
          {view.chat.map((m) => (
            <div key={m.id} className={`group flex items-start gap-2 rounded-lg px-2 py-1.5 text-[13.5px] ${m.status === "hidden" ? "opacity-50" : m.status === "held" ? "bg-red-500/10" : ""}`}>
              <p className="min-w-0 flex-1">
                <span className={`font-semibold ${m.author === "alti" ? "text-emerald-300" : m.author === "staff" ? "text-amber-300" : "text-slate-200"}`} data-on-navy>{m.name}</span>
                {m.alti && <span className="ml-1 text-[11px] text-slate-400">{m.alti === "auto" ? t("IA · automático", "AI · auto") : t("IA · aprobado", "AI · approved")}</span>}
                {m.author === "staff" && <span className="ml-1 text-[11px] text-slate-400">{t("EQUIPO", "TEAM")}</span>}{" "}
                <span className={m.status === "held" ? "text-red-200" : "text-slate-100"}>{m.status === "held" ? maskDigits(m.text) : m.text}</span>
                {m.status === "held" && <span className="ml-1 text-[11px] text-red-300">({t("retenido", "held")})</span>}
                {m.status === "hidden" && <span className="ml-1 text-[11px] text-slate-400">({t("oculto", "hidden")})</span>}
              </p>
              {m.status === "posted" && (
                <button type="button" disabled={busy} onClick={() => void act({ action: "hide", id: m.id }, t("Oculto para todos.", "Hidden for everyone."))} className="min-h-8 shrink-0 rounded-full px-2 text-[12px] text-slate-400 hover:bg-white/10 hover:text-white">{t("Ocultar", "Hide")}</button>
              )}
            </div>
          ))}
        </>
      ) : (
        <>
          {view.questions.length === 0 && <Empty>{t("Todavía no hay preguntas.", "No questions yet.")}</Empty>}
          {view.questions.map((q) => (
            <div key={q.id} className={`rounded-lg bg-white/5 px-3 py-2 text-[13.5px] ${q.status === "hidden" || q.answered ? "opacity-60" : ""}`}>
              <p><span className="font-semibold text-slate-200">{q.name}</span> · ▲ {q.votes} · {q.text}</p>
              {q.answer && <p className="mt-1 text-[12.5px] text-emerald-200">↳ {q.answer}</p>}
              <div className="mt-1 flex gap-2">
                <button type="button" disabled={busy} onClick={() => void act({ action: "answered", ids: [q.id], value: !q.answered })} className="min-h-8 rounded-full px-2 text-[12px] text-slate-300 hover:bg-white/10">{q.answered ? t("Sin contestar", "Unanswered") : t("Contestada", "Answered")}</button>
                {q.status === "posted" && <button type="button" disabled={busy} onClick={() => void act({ action: "hide", id: q.id })} className="min-h-8 rounded-full px-2 text-[12px] text-slate-300 hover:bg-white/10">{t("Ocultar", "Hide")}</button>}
              </div>
            </div>
          ))}
        </>
      )}
      <form
        className="sticky bottom-0 mt-2 flex gap-2 bg-[#152238] p-1"
        onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim() && (await act({ action: "post", text }, t("Publicado como equipo.", "Posted as the team.")))) setText("");
        }}
      >
        <input className={INPUT} value={text} maxLength={1200} onChange={(e) => setText(e.target.value)} placeholder={t("Escribe al chat como equipo…", "Write to the chat as the team…")} aria-label={t("Mensaje del equipo", "Team message")} />
        <button type="submit" className={GOLD_BUTTON} disabled={busy || !text.trim()}>{t("Enviar", "Send")}</button>
      </form>
    </>
  );
}

function HeldTab({ view }: { view: View }) {
  const t = useTx();
  const reason = (r: string) =>
    r === "taxpayer_number" ? t("número de Seguro Social o ITIN", "Social Security or ITIN number") : r === "account_number" ? t("número de cuenta", "account number") : r === "birth_date" ? t("fecha de nacimiento", "date of birth") : t("puntaje", "score");
  if (view.held.length === 0) return <Empty>{t("Nada retenido.", "Nothing held.")}</Empty>;
  return (
    <>
      <p className="px-1 text-[12.5px] text-slate-400">{t("Nadie más los vio y nunca se pueden publicar. A la persona se le invitó a su chat privado.", "Nobody else saw these and they can never be posted. The person was invited to their private chat.")}</p>
      {view.held.map((h) => (
        <article key={h.id} className="rounded-xl border border-l-4 border-white/10 border-l-red-400 bg-white/5 p-3" data-testid="studio-held">
          <p className="text-[11px] font-semibold tracking-[0.12em] text-red-300">{t("RETENIDO", "HELD")} · {reason(h.reason)} · {h.name}</p>
          <p className="mt-1 text-[13.5px] text-slate-200">{maskDigits(h.text)}</p>
        </article>
      ))}
    </>
  );
}
