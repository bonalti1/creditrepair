"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { removeDemoScoreEntry, saveDemoScoreEntry, demoScoreEntries } from "@/lib/scores/demoEntries";
import {
  BUREAU_NAME,
  demoScoreHistory,
  isScore,
  isScoreDate,
  mergeScoreHistory,
  SCORE_BUREAUS,
  SCORE_CEILING,
  SCORE_FLOOR,
  type BureauScores,
  type ManualScoreEntry,
  type ScoreBureau,
  type ScoreHistoryPoint,
} from "@/lib/scores/history";
import { shortDateTime } from "@/lib/staff/format";
import { deniedReason } from "@/lib/staff/permissions";
import { useStaffLocale, useTx } from "@/lib/staff/i18n/StaffLocale";
import type { StaffClient } from "@/lib/staff/types";
import { BureauKey, ScoreDateTable, ScoreHistoryChart, ScoreSummaryTable, scoreDay } from "@/components/scores/ScoreHistoryViews";
import { Chip, DeniedNote, DemoNote, PRIMARY_BUTTON_COMPACT, QUIET_BUTTON, ROW_BUTTON, SECONDARY_BUTTON_COMPACT, SectionTitle } from "@/components/staff/ui";

// A client's 3-bureau score history on their page (migration 0050,
// src/lib/scores): the line chart, each bureau's starting score, current
// score and change, and every date on file. Report rows are the stored
// reports' own numbers and read-only; a teammate with «scores.edit» adds a
// dated entry (date, up to three scores 300–850, a note), changes it or
// removes it, and who did it and when is kept. The team always sees this,
// whatever «Show score history to clients» says.
//
// Demo: the made-up client's invented history (demoScoreHistory) and the
// entries this browser added (lib/scores/demoEntries.ts).

const field =
  "h-11 w-full min-w-0 rounded-xl bg-white px-3 text-[15px] text-slate-900 shadow-[0_0_0_1px_rgba(0,0,0,0.12)] outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-blue-300";
const labelClass = "block pb-1 text-[12px] font-semibold uppercase tracking-wide text-slate-500";

function texasToday(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
}

interface Form {
  id: string | null;
  date: string;
  scores: Record<ScoreBureau, string>;
  note: string;
}

const emptyForm = (): Form => ({ id: null, date: texasToday(), scores: { equifax: "", experian: "", transunion: "" }, note: "" });

const formOf = (entry: ManualScoreEntry): Form => ({
  id: entry.id,
  date: entry.date,
  scores: { equifax: String(entry.scores.equifax ?? ""), experian: String(entry.scores.experian ?? ""), transunion: String(entry.scores.transunion ?? "") },
  note: entry.note ?? "",
});

export default function ScoreHistoryCard({ client, demo, canEdit, viewerName }: { client: StaffClient; demo: boolean; canEdit: boolean; viewerName: string }) {
  const t = useTx();
  const { locale } = useStaffLocale();
  const [points, setPoints] = useState<ScoreHistoryPoint[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const demoReports = useMemo(
    () => (client.report ? demoScoreHistory(client.id, client.report.pulledAt, client.report.scores) : []),
    [client.id, client.report],
  );

  const load = useCallback(async () => {
    if (demo) {
      setPoints(mergeScoreHistory(demoReports, demoScoreEntries(client.id)));
      return;
    }
    const res = await fetch(`/api/staff/scores?clientId=${encodeURIComponent(client.id)}`, { cache: "no-store" }).catch(() => null);
    const body = res?.ok ? ((await res.json()) as { points: ScoreHistoryPoint[] }) : null;
    if (!body) {
      setPoints([]);
      setError(t("No se pudo leer el historial de puntajes.", "Could not read the score history."));
      return;
    }
    setPoints(body.points);
  }, [demo, demoReports, client.id, t]);

  useEffect(() => {
    void load();
  }, [load]);

  const problem = (f: Form): string | null => {
    if (!isScoreDate(f.date)) return t("Escribe una fecha.", "Enter a date.");
    if (f.date > texasToday()) return t("La fecha no puede ser futura.", "The date can't be in the future.");
    const typed = SCORE_BUREAUS.filter((b) => f.scores[b].trim() !== "");
    if (typed.length === 0) return t("Escribe al menos un puntaje.", "Enter at least one score.");
    for (const b of typed) {
      if (!isScore(Number(f.scores[b]))) return t(`${BUREAU_NAME[b]}: un número entero de ${SCORE_FLOOR} a ${SCORE_CEILING}.`, `${BUREAU_NAME[b]}: a whole number from ${SCORE_FLOOR} to ${SCORE_CEILING}.`);
    }
    if (f.note.length > 280) return t("La nota cabe en 280 caracteres.", "The note fits in 280 characters.");
    return null;
  };

  const save = async () => {
    if (!form) return;
    const why = problem(form);
    if (why) {
      setError(why);
      return;
    }
    setBusy(true);
    setError(null);
    const scores: BureauScores = {};
    for (const b of SCORE_BUREAUS) if (form.scores[b].trim() !== "") scores[b] = Number(form.scores[b]);
    const note = form.note.replace(/\s+/g, " ").trim() || null;
    if (demo) {
      saveDemoScoreEntry(client.id, { id: form.id, date: form.date, scores, note }, viewerName || "Equipo");
      await load();
    } else {
      const res = await fetch("/api/staff/scores", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "save", clientId: client.id, id: form.id, date: form.date, ...scores, note }),
      }).catch(() => null);
      const body = res ? ((await res.json().catch(() => ({}))) as { points?: ScoreHistoryPoint[]; error?: unknown }) : null;
      if (!res?.ok || !body?.points) {
        setBusy(false);
        setError(typeof body?.error === "string" ? body.error : t("No se pudo guardar. No cambió nada.", "Could not save. Nothing was changed."));
        return;
      }
      setPoints(body.points);
    }
    setSaved(form.id ? t(`Puntajes del ${scoreDay(form.date, "es")} corregidos.`, `Scores for ${scoreDay(form.date, "en")} updated.`) : t(`Puntajes del ${scoreDay(form.date, "es")} agregados.`, `Scores for ${scoreDay(form.date, "en")} added.`));
    setForm(null);
    setBusy(false);
  };

  const remove = async () => {
    if (!form?.id) return;
    setBusy(true);
    setError(null);
    if (demo) {
      removeDemoScoreEntry(client.id, form.id);
      await load();
    } else {
      const res = await fetch("/api/staff/scores", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ op: "remove", clientId: client.id, id: form.id }),
      }).catch(() => null);
      const body = res ? ((await res.json().catch(() => ({}))) as { points?: ScoreHistoryPoint[] }) : null;
      if (!res?.ok || !body?.points) {
        setBusy(false);
        setError(t("No se pudo quitar. No cambió nada.", "Could not remove it. Nothing was changed."));
        return;
      }
      setPoints(body.points);
    }
    setSaved(t(`Se quitó la entrada del ${scoreDay(form.date, "es")}.`, `The entry for ${scoreDay(form.date, "en")} was removed.`));
    setForm(null);
    setBusy(false);
  };

  if (!points) return null;
  const from = points[0] ? scoreDay(points[0].date, locale) : "";
  const to = points.length > 0 ? scoreDay(points[points.length - 1]!.date, locale) : "";

  const mark = (p: ScoreHistoryPoint) => {
    if (p.source === "report") return <span className="block text-[11.5px] font-normal text-slate-500">{t("Reporte", "Report")}</span>;
    const e = p.entry;
    const who = e ? (e.updatedBy && e.updatedAt ? t(`corregido por ${e.updatedBy}, ${shortDateTime(e.updatedAt, "es")}`, `edited by ${e.updatedBy}, ${shortDateTime(e.updatedAt, "en")}`) : t(`por ${e.createdBy}, ${shortDateTime(e.createdAt, "es")}`, `by ${e.createdBy}, ${shortDateTime(e.createdAt, "en")}`)) : "";
    return (
      <span className="block text-[11.5px] font-normal leading-snug text-slate-500">
        {t("A mano", "Manual")}
        {p.overridesReport ? t(" · reemplaza al reporte", " · overrides the report") : ""} · {who}
        {e?.note && <span className="block italic text-slate-600">“{e.note}”</span>}
      </span>
    );
  };

  const actions = canEdit
    ? (p: ScoreHistoryPoint) =>
        p.entry ? (
          <button
            type="button"
            className={`${QUIET_BUTTON} h-9 px-2 text-[13px]`}
            onClick={() => {
              setForm(formOf(p.entry!));
              setError(null);
              setSaved(null);
            }}
            data-testid="score-edit"
          >
            {t("Editar", "Edit")}
          </button>
        ) : (
          <span className="sr-only">{t("Del reporte: no se edita", "From the report: read-only")}</span>
        )
    : undefined;

  return (
    <section aria-labelledby="puntajes" data-testid="staff-score-history">
      <SectionTitle
        aside={
          canEdit && !form ? (
            <button
              type="button"
              className="pressable inline-flex h-11 items-center gap-1.5 whitespace-nowrap rounded-full bg-blue-50 px-3.5 text-[13px] font-semibold text-blue-700 hover:bg-blue-100 md:h-9"
              onClick={() => {
                setForm(emptyForm());
                setError(null);
                setSaved(null);
              }}
              data-testid="score-add"
            >
              {t("Agregar puntajes", "Add scores")}
            </button>
          ) : undefined
        }
      >
        <span id="puntajes">{t("Historial de puntajes", "Score history")}</span>
      </SectionTitle>

      {form && (
        <div className="card mb-4 px-5 py-4" data-testid="score-form">
          <p className="text-[16px] font-semibold text-slate-900">{form.id ? t("Corregir puntajes", "Edit scores") : t("Agregar puntajes con fecha", "Add dated scores")}</p>
          <p className="mt-1 text-[13px] leading-snug text-slate-600">
            {t(
              "Del reporte del servicio de monitoreo del cliente (VantageScore 3.0), para que la línea compare lo mismo. Deja vacío un buró sin número. Los números de un reporte guardado no se cambian aquí.",
              "From the client's monitoring report (VantageScore 3.0), so the line compares like with like. Leave a bureau blank if it has no number. A stored report's own numbers are not changed here.",
            )}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
            <label className="col-span-2 sm:col-span-1">
              <span className={labelClass}>{t("Fecha", "Date")}</span>
              <input type="date" className={field} value={form.date} max={texasToday()} onChange={(e) => setForm({ ...form, date: e.target.value })} data-testid="score-date" />
            </label>
            {SCORE_BUREAUS.map((b) => (
              <label key={b}>
                <span className={labelClass}>{BUREAU_NAME[b]}</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={SCORE_FLOOR}
                  max={SCORE_CEILING}
                  step={1}
                  placeholder="—"
                  className={`${field} tabular-nums`}
                  value={form.scores[b]}
                  onChange={(e) => setForm({ ...form, scores: { ...form.scores, [b]: e.target.value } })}
                  data-testid={`score-input-${b}`}
                />
              </label>
            ))}
          </div>
          <label className="mt-3 block">
            <span className={labelClass}>{t("Nota (opcional; el cliente puede leerla)", "Note (optional; the client can read it)")}</span>
            <input
              type="text"
              maxLength={280}
              className={field}
              value={form.note}
              placeholder={t("De dónde salió el número", "Where the number came from")}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
              data-testid="score-note"
            />
          </label>
          {error && (
            <p role="alert" className="mt-2 text-[13px] text-red-700">
              {error}
            </p>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <button type="button" className={PRIMARY_BUTTON_COMPACT} disabled={busy} onClick={() => void save()} data-testid="score-save">
              {form.id ? t("Guardar cambios", "Save changes") : t("Guardar puntajes", "Save scores")}
            </button>
            <button type="button" className={SECONDARY_BUTTON_COMPACT} disabled={busy} onClick={() => setForm(null)}>
              {t("Cancelar", "Cancel")}
            </button>
            {form.id && (
              <button type="button" className={`${ROW_BUTTON} ml-auto`} disabled={busy} onClick={() => void remove()} data-testid="score-remove">
                {t("Quitar esta entrada", "Remove this entry")}
              </button>
            )}
          </div>
        </div>
      )}

      {saved && (
        <p className="mb-3 rounded-2xl bg-slate-100 px-4 py-2.5 text-[14px] leading-snug text-slate-700" role="status" data-testid="score-saved">
          {saved}
        </p>
      )}
      {!form && error && (
        <p role="alert" className="mb-3 text-[13px] text-red-700">
          {error}
        </p>
      )}

      <div className="card px-4 py-4 sm:px-5">
        {points.length === 0 ? (
          <p className="text-[15px] leading-snug text-slate-500" data-testid="score-empty">
            {t("Todavía no hay puntajes. Llegan con cada reporte, o el equipo los agrega con fecha.", "No scores yet. They come with each report, or the team adds them with a date.")}
          </p>
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <BureauKey />
              <Chip tone="bg-slate-100 text-slate-600">{t(`${points.length} fechas`, `${points.length} dates`)}</Chip>
            </div>
            <div className="mt-2">
              <ScoreHistoryChart
                points={points}
                locale={locale}
                label={t(`Puntajes de Equifax, Experian y TransUnion del ${from} al ${to}.`, `Equifax, Experian and TransUnion scores from ${from} to ${to}.`)}
                hint={t("Toca o pasa el cursor por la gráfica para ver cada fecha; también con las flechas.", "Tap or hover the chart to read each date; the arrow keys work too.")}
              />
            </div>
            <div className="mt-4 border-t hairline pt-2">
              <ScoreSummaryTable
                points={points}
                locale={locale}
                labels={{
                  caption: t("Puntaje inicial, actual y cambio por buró", "Starting score, current score and change per bureau"),
                  bureau: t("Buró", "Bureau"),
                  starting: t("Inicial", "Starting"),
                  current: t("Actual", "Current"),
                  change: t("Cambio", "Change"),
                }}
              />
            </div>
            <div className="mt-3 border-t hairline pt-1">
              <ScoreDateTable points={points} locale={locale} labels={{ caption: t("Puntajes por fecha", "Scores by date"), date: t("Fecha", "Date") }} mark={mark} actions={actions} />
            </div>
          </>
        )}
        <p className="mt-3 text-[12.5px] leading-snug text-slate-500">
          {t(
            "VantageScore 3.0 según el servicio de monitoreo. Los puntajes cambian por muchas razones, incluidos los pagos y saldos del cliente; nunca se atribuye un cambio a Credalti ni se promete uno.",
            "VantageScore 3.0 per the monitoring service. Scores change for many reasons, including the client's own payments and balances; a change is never credited to Credalti, and none is promised.",
          )}
        </p>
        {!canEdit && <div className="mt-2"><DeniedNote>{deniedReason("scores.edit", locale)}</DeniedNote></div>}
        {demo && (
          <DemoNote className="mt-3" testId="score-demo-note">
            {t("Demo: historial inventado; lo que agregues se guarda en este navegador.", "Demo: an invented history; what you add is kept in this browser.")}
          </DemoNote>
        )}
      </div>
    </section>
  );
}
