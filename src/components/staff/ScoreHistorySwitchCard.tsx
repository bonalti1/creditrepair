"use client";

import { useCallback, useEffect, useState } from "react";
import { isDemoMode } from "@/lib/supabase/config";
import {
  readDemoScoreHistorySetting,
  SCORE_HISTORY_DEFAULT,
  SCORE_HISTORY_SETTING_TEXT,
  writeDemoScoreHistorySetting,
  type ScoreHistorySetting,
} from "@/lib/scores/clientSetting";
import { useStaffLocale } from "@/lib/staff/i18n/StaffLocale";
import { Chip, DemoNote, ROW_BUTTON, SECONDARY_BUTTON } from "@/components/staff/ui";

// «Show score history to clients» (administrators; migration 0050,
// src/lib/scores/clientSetting.ts, docs/BRAND.md «Score history»). On by
// default since the owner asked for the feature on 2026-12-11. Off: the
// client's Home shows only each bureau's current number. Who changed it and
// when is recorded (the database; in the demo, this browser's cookie).

export default function ScoreHistorySwitchCard({ by }: { by: string }) {
  const { locale: l } = useStaffLocale();
  const T = SCORE_HISTORY_SETTING_TEXT;
  const demo = isDemoMode();
  const [state, setState] = useState<ScoreHistorySetting | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (demo) {
      setState(readDemoScoreHistorySetting());
      return;
    }
    const res = await fetch("/api/staff/score-history-setting", { cache: "no-store" }).catch(() => null);
    const body = res?.ok ? ((await res.json()) as ScoreHistorySetting) : null;
    if (!body) {
      setState(SCORE_HISTORY_DEFAULT);
      setError(l === "es" ? "No se pudo leer el interruptor." : "Could not read the switch.");
      return;
    }
    setState({ shown: body.shown, last: body.last, history: body.history });
  }, [demo, l]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (shown: boolean) => {
    setBusy(true);
    setError(null);
    if (demo) {
      writeDemoScoreHistorySetting({ shown, at: new Date().toISOString(), by: by || "Equipo" });
      setState(readDemoScoreHistorySetting());
    } else {
      const res = await fetch("/api/staff/score-history-setting", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ shown }) }).catch(() => null);
      if (!res?.ok) setError(l === "es" ? "No se pudo guardar. No cambió nada." : "Could not save. Nothing was changed.");
      else await load();
    }
    setBusy(false);
  };

  if (!state) return null;
  const on = state.shown;
  const when = (iso: string) => new Date(iso).toLocaleString(l === "es" ? "es-MX" : "en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

  return (
    <div className="card px-5 py-4" data-testid="score-history-switch">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-[16px] font-semibold text-slate-900">{T.title[l]}</p>
        <Chip tone={on ? "bg-blue-50 text-blue-700" : "bg-slate-100 text-slate-700"}>
          <span data-testid="score-history-switch-state">{on ? T.on[l] : T.off[l]}</span>
        </Chip>
      </div>
      <ul className="mt-2 space-y-1.5 text-[13.5px] leading-snug text-slate-700">
        <li className={on ? "font-medium text-slate-900" : "text-slate-500"}>{T.whatOn[l]}</li>
        <li className={on ? "text-slate-500" : "font-medium text-slate-900"}>{T.whatOff[l]}</li>
        <li className="text-slate-600">{T.always[l]}</li>
      </ul>
      <p className="mt-3 text-[12.5px] text-slate-500" data-testid="score-history-switch-last">
        {state.last ? T.changed[l](state.last.shown, state.last.by, when(state.last.at)) : T.never[l]}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-red-700">
          {error}
        </p>
      )}
      <button
        type="button"
        className={`${on ? SECONDARY_BUTTON : ROW_BUTTON} mt-3`}
        disabled={busy}
        onClick={() => void save(!on)}
        data-testid={on ? "score-history-off" : "score-history-on"}
      >
        {on ? T.turnOff[l] : T.turnOn[l]}
      </button>
      {demo && <DemoNote className="mt-3">{T.demo[l]}</DemoNote>}
    </div>
  );
}
