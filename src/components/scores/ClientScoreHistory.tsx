"use client";

import { useEffect, useState } from "react";
import Icon from "@/components/Icon";
import { useLocale } from "@/lib/i18n";
import { readDemoScoreHistorySetting } from "@/lib/scores/clientSetting";
import { cleanScores, isScoreDate, shiftScoreHistory, type ScoreHistoryPoint } from "@/lib/scores/history";
import type { ClientReportView } from "@/lib/ux/reportStore";
import { BureauKey, ScoreDateTable, ScoreHistoryChart, ScoreSummaryTable, scoreDay } from "./ScoreHistoryViews";

// «Your score history» on the client's Home, below their current scores
// (docs/BRAND.md «Score history», the owner's decision of 2026-12-11, which
// replaced the 2026-11-22 rule of current numbers only).
//
// The only client screen that reads the score history; compliance.test.ts
// keeps it that way and checks the safeguards here:
//   - shown only while «Show score history to clients» is on (the server's
//     answer; in the demo, this browser's switch), and only with two dates or
//     more. Off: Home shows the plain current numbers, nothing else;
//   - plain facts: each bureau's number per date, its starting and current
//     score and the signed change in the text colour. No green or red, no
//     arrows, no gauge, no praise, no projection or goal, and nothing that
//     says who or what moved a number;
//   - the disclaimer, always, right under the numbers; the source note once, under "Your scores" just above.

export default function ClientScoreHistory({ view }: { view: ClientReportView }) {
  const { locale, d } = useLocale();
  const s = d.scores;
  // The demo's switch and dates are this browser's: read after mount, so the server's render never disagrees.
  const [demo, setDemo] = useState<{ shown: boolean; today: Date } | null>(null);
  useEffect(() => {
    if (!view.live) setDemo({ shown: readDemoScoreHistorySetting().shown, today: new Date() });
  }, [view.live]);

  const shown = view.live ? view.historyShown : demo?.shown === true;
  if (!shown || view.waiting) return null;

  const history = view.live ? view.scoreHistory : shiftScoreHistory(view.scoreHistory, demo!.today);
  // Already one row per date, oldest first (the server merges the team's entries in); cleaned again here.
  const data: ScoreHistoryPoint[] = history
    .map((p) => ({ date: p.date.slice(0, 10), scores: cleanScores(p.scores), source: p.source === "manual" ? ("manual" as const) : ("report" as const) }))
    .filter((p) => isScoreDate(p.date) && Object.keys(p.scores).length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (data.length < 2) return null;

  const from = scoreDay(data[0]!.date, locale);
  const to = scoreDay(data[data.length - 1]!.date, locale);
  const anyManual = data.some((p) => p.source === "manual");

  return (
    <section data-testid="score-history" aria-labelledby="score-history-title">
      <h2 id="score-history-title" className="px-1 pb-2 text-[13px] font-semibold uppercase tracking-wide text-slate-500">
        {s.historyTitle}
      </h2>
      <div className="card px-4 pb-4 pt-4 sm:px-5">
        <p className="text-[14px] leading-snug text-slate-600">{s.historyLead}</p>
        <BureauKey className="mt-3" />
        <div className="mt-2">
          <ScoreHistoryChart points={data} locale={locale} label={s.chartLabel(from, to)} hint={s.chartHint} />
        </div>

        <div className="mt-4 border-t hairline pt-2">
          <ScoreSummaryTable
            points={data}
            locale={locale}
            labels={{ caption: s.summaryCaption, bureau: s.bureau, starting: s.starting, current: s.current, change: s.change }}
          />
        </div>

        <details className="group mt-3 border-t hairline pt-3" data-testid="score-dates-toggle">
          <summary className="pressable flex min-h-11 cursor-pointer list-none items-center justify-between text-[14px] font-semibold text-blue-700">
            {s.datesTitle} · {data.length}
            <Icon name="chevron" size={16} className="rotate-90 text-slate-400 transition-transform group-open:-rotate-90" />
          </summary>
          <ScoreDateTable
            points={data}
            locale={locale}
            labels={{ caption: s.datesCaption, date: s.date }}
            mark={(p) => (p.source === "manual" ? <span className="block text-[11.5px] font-normal text-slate-500">{s.teamEntry}</span> : null)}
          />
        </details>
      </div>
      {/* The source note (VantageScore 3.0…) sits once, under "Your scores" right above: Home renders that list whenever this card can show. */}
      <p className="px-1 pt-2 text-xs leading-relaxed text-slate-500" data-testid="score-history-note">
        {anyManual && <span className="mb-1 block">{s.teamEntryNote}</span>}
        <span className="block" data-testid="score-disclaimer">
          {s.disclaimer}
        </span>
      </p>
    </section>
  );
}
