"use client";

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import {
  BUREAU_NAME,
  formatScoreChange,
  SCORE_BUREAUS,
  scoreDomain,
  summarizeScores,
  type ScoreBureau,
  type ScoreHistoryPoint,
} from "@/lib/scores/history";

// The score history's two views, shared by the client's Home
// (ClientScoreHistory) and the team's client page (staff/ScoreHistoryCard):
//
//   - a line chart: one line per bureau, a dated x-axis, a padded 300–850
//     y-axis, tap or hover (or the arrow keys) to read a date's numbers;
//   - a compact summary (starting score, current score, change per bureau)
//     and a date-by-date table, which is also the chart's accessible view.
//
// Neutral by design (docs/BRAND.md «Score history»): the bureaus are told
// apart by name and by marker shape (circle, square, diamond) as well as by
// colour; the colours are identity only (blue, amber, magenta), never green or
// red; no arrows, no gauge, no adjective. A change is a plain signed number in
// the text colour. Hand-drawn SVG, no chart library.

/** Bureau identity colours, validated for colour-blind separation and 3:1 on white. */
export const BUREAU_COLOR: Record<ScoreBureau, string> = { equifax: "#2a6fd6", experian: "#b37400", transunion: "#c2338a" };

type Locale = "en" | "es";

export function scoreDay(date: string, locale: Locale, withYear = true): string {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(locale === "es" ? "es-MX" : "en-US", {
    month: "short",
    day: "numeric",
    ...(withYear ? { year: "numeric" } : {}),
    timeZone: "UTC",
  });
}

/** A bureau's marker, drawn at (x, y): circle, square or diamond. */
function Marker({ bureau, x, y, r = 4.5, ring = true }: { bureau: ScoreBureau; x: number; y: number; r?: number; ring?: boolean }) {
  const common = { fill: BUREAU_COLOR[bureau], stroke: ring ? "#ffffff" : "none", strokeWidth: ring ? 2 : 0 };
  if (bureau === "equifax") return <circle cx={x} cy={y} r={r} {...common} />;
  if (bureau === "experian") return <rect x={x - r * 0.9} y={y - r * 0.9} width={r * 1.8} height={r * 1.8} rx={1} {...common} />;
  const d = r * 1.25;
  return <path d={`M${x} ${y - d}L${x + d} ${y}L${x} ${y + d}L${x - d} ${y}Z`} {...common} />;
}

/** The legend: marker shape, colour and name for each bureau. */
export function BureauKey({ className = "" }: { className?: string }) {
  return (
    <ul className={`flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-slate-700 ${className}`} data-testid="score-legend">
      {SCORE_BUREAUS.map((b) => (
        <li key={b} className="flex items-center gap-1.5">
          <svg width="22" height="12" viewBox="0 0 22 12" aria-hidden="true">
            <line x1="1" y1="6" x2="21" y2="6" stroke={BUREAU_COLOR[b]} strokeWidth="2" strokeLinecap="round" />
            <Marker bureau={b} x={11} y={6} r={3.6} ring={false} />
          </svg>
          {BUREAU_NAME[b]}
        </li>
      ))}
    </ul>
  );
}

function useWidth<T extends HTMLElement>(): [RefObject<T | null>, number] {
  const ref = useRef<T | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setWidth(Math.round(el.getBoundingClientRect().width));
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, width];
}

/**
 * Which dates get a label on the x-axis: the first and the last always (they
 * carry the year), the others while their text keeps clear of its neighbours.
 * Widths are estimated from the text (11px type).
 */
function labelledIndexes(xs: readonly number[], texts: readonly string[]): Set<number> {
  const keep = new Set<number>();
  const n = xs.length;
  if (n === 0) return keep;
  const width = (i: number) => texts[i]!.length * 6.2;
  const span = (i: number): [number, number] =>
    n > 1 && i === 0 ? [xs[i]!, xs[i]! + width(i)] : n > 1 && i === n - 1 ? [xs[i]! - width(i), xs[i]!] : [xs[i]! - width(i) / 2, xs[i]! + width(i) / 2];
  keep.add(0);
  if (n === 1) return keep;
  const lastSpan = span(n - 1);
  let right = span(0)[1];
  if (right + 8 > lastSpan[0]) return new Set([n - 1]);
  for (let i = 1; i < n - 1; i++) {
    const [a, b] = span(i);
    if (a >= right + 10 && b + 10 <= lastSpan[0]) {
      keep.add(i);
      right = b;
    }
  }
  keep.add(n - 1);
  return keep;
}

export function ScoreHistoryChart({
  points,
  locale,
  label,
  hint,
}: {
  points: readonly ScoreHistoryPoint[];
  locale: Locale;
  /** The chart's description for screen readers. */
  label: string;
  /** One line under the chart: how to read a date's numbers. */
  hint?: string;
}) {
  const [box, width] = useWidth<HTMLDivElement>();
  const [active, setActive] = useState<number | null>(null);
  const height = width < 480 ? 220 : 260;
  const pad = { top: 14, right: 14, bottom: 30, left: 40 };
  const plotW = Math.max(0, width - pad.left - pad.right);
  const plotH = height - pad.top - pad.bottom;
  const [lo, hi] = useMemo(() => scoreDomain(points), [points]);

  // Time on the x-axis: the dates sit at their real distance from each other.
  const times = points.map((p) => Date.parse(`${p.date}T12:00:00Z`));
  const t0 = times[0] ?? 0;
  const t1 = times[times.length - 1] ?? 0;
  const xOf = (i: number) => pad.left + (t1 === t0 ? plotW / 2 : ((times[i]! - t0) / (t1 - t0)) * plotW);
  const yOf = (value: number) => pad.top + (1 - (value - lo) / (hi - lo)) * plotH;
  const xs = points.map((_, i) => xOf(i));
  const ticks: number[] = [];
  for (let v = lo; v <= hi; v += 50) ticks.push(v);
  const axisText = points.map((p, i) => scoreDay(p.date, locale, i === 0 || i === points.length - 1));
  const labelled = labelledIndexes(xs, axisText);

  const pick = (clientX: number) => {
    const rect = box.current?.getBoundingClientRect();
    if (!rect || points.length === 0) return;
    const x = clientX - rect.left;
    let best = 0;
    for (let i = 1; i < xs.length; i++) if (Math.abs(xs[i]! - x) < Math.abs(xs[best]! - x)) best = i;
    setActive(best);
  };
  const onPointer = (e: PointerEvent<SVGSVGElement>) => pick(e.clientX);
  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (points.length === 0) return;
    if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
      e.preventDefault();
      const step = e.key === "ArrowRight" ? 1 : -1;
      setActive((i) => (i === null ? (step > 0 ? 0 : points.length - 1) : Math.min(points.length - 1, Math.max(0, i + step))));
    } else if (e.key === "Escape") setActive(null);
  };

  const shown = active !== null ? points[active] : null;
  // Beside the crosshair, on the side with room, so the lines at that date stay visible.
  const tipLeft = active === null ? 0 : xs[active]! + 12 + 160 <= width ? xs[active]! + 12 : Math.max(0, xs[active]! - 12 - 160);

  return (
    <div>
      <div
        ref={box}
        className="relative w-full select-none outline-none focus-visible:ring-2 focus-visible:ring-blue-300"
        style={{ height }}
        tabIndex={0}
        onKeyDown={onKey}
        onBlur={() => setActive(null)}
        data-testid="score-chart"
      >
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={label}
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            onPointerLeave={(e) => {
              if (e.pointerType === "mouse") setActive(null);
            }}
            className="touch-pan-y"
          >
            {/* Recessive grid: one hairline per 50 points, labelled on the left. */}
            {ticks.map((v) => (
              <g key={v}>
                <line x1={pad.left} x2={width - pad.right} y1={yOf(v)} y2={yOf(v)} stroke="#e5e7eb" strokeWidth={1} />
                <text x={pad.left - 8} y={yOf(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="#64748b" className="tabular-nums">
                  {v}
                </text>
              </g>
            ))}
            {points.map((p, i) =>
              labelled.has(i) ? (
                <text
                  key={p.date}
                  x={xs[i]}
                  y={height - 10}
                  textAnchor={i === 0 && points.length > 1 ? "start" : i === points.length - 1 && points.length > 1 ? "end" : "middle"}
                  fontSize={11}
                  fill="#64748b"
                >
                  {axisText[i]}
                </text>
              ) : null,
            )}
            {active !== null && <line x1={xs[active]} x2={xs[active]} y1={pad.top} y2={pad.top + plotH} stroke="#94a3b8" strokeWidth={1} />}
            {SCORE_BUREAUS.map((b) => {
              const dots = points.flatMap((p, i) => (p.scores[b] === undefined ? [] : [{ i, x: xs[i]!, y: yOf(p.scores[b]!) }]));
              if (dots.length === 0) return null;
              const d = dots.map((dot, k) => `${k === 0 ? "M" : "L"}${dot.x.toFixed(1)} ${dot.y.toFixed(1)}`).join("");
              return (
                <g key={b} data-bureau={b}>
                  <path d={d} fill="none" stroke={BUREAU_COLOR[b]} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  {dots.map((dot) => (
                    <Marker key={dot.i} bureau={b} x={dot.x} y={dot.y} r={dot.i === active ? 5.5 : 4} />
                  ))}
                </g>
              );
            })}
          </svg>
        )}
        {shown && (
          <div
            className="pointer-events-none absolute top-1 z-10 w-40 rounded-xl bg-white px-3 py-2 text-[12.5px] shadow-[0_2px_10px_rgba(18,33,58,0.16),0_0_0_1px_rgba(0,0,0,0.06)]"
            style={{ left: tipLeft }}
            role="status"
            data-testid="score-tooltip"
          >
            <p className="font-semibold text-slate-900">{scoreDay(shown.date, locale)}</p>
            <ul className="mt-1 space-y-0.5">
              {SCORE_BUREAUS.map((b) => (
                <li key={b} className="flex items-center gap-1.5 text-slate-700">
                  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                    <Marker bureau={b} x={5} y={5} r={3.4} ring={false} />
                  </svg>
                  <span className="min-w-0 flex-1">{BUREAU_NAME[b]}</span>
                  <span className="font-semibold tabular-nums text-slate-900">{shown.scores[b] ?? "—"}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
      {hint && <p className="mt-1 text-[12px] text-slate-500">{hint}</p>}
    </div>
  );
}

export interface SummaryLabels {
  caption: string;
  bureau: string;
  starting: string;
  current: string;
  change: string;
}

/** Starting score, current score and change for each bureau. The change is a plain signed number. */
export function ScoreSummaryTable({ points, labels, locale }: { points: readonly ScoreHistoryPoint[]; labels: SummaryLabels; locale: Locale }) {
  const rows = summarizeScores(points);
  return (
    <table className="w-full table-fixed text-left text-[14px]" data-testid="score-summary">
      <caption className="sr-only">{labels.caption}</caption>
      <thead>
        <tr className="text-[12px] uppercase tracking-wide text-slate-500">
          <th scope="col" className="w-[34%] py-2 pr-2 font-semibold">{labels.bureau}</th>
          <th scope="col" className="py-2 pr-2 text-right font-semibold">{labels.starting}</th>
          <th scope="col" className="py-2 pr-2 text-right font-semibold">{labels.current}</th>
          <th scope="col" className="py-2 text-right font-semibold">{labels.change}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.bureau} className="border-t hairline" data-testid={`summary-${row.bureau}`}>
            <th scope="row" className="py-2.5 pr-2 text-[14px] font-medium normal-case tracking-normal text-slate-900">
              <span className="flex items-center gap-1.5">
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" className="shrink-0">
                  <Marker bureau={row.bureau} x={5} y={5} r={3.4} ring={false} />
                </svg>
                <span className="truncate">{BUREAU_NAME[row.bureau]}</span>
              </span>
            </th>
            <td className="py-2.5 pr-2 text-right tabular-nums text-slate-900">
              {row.start ? row.start.score : "—"}
              {row.start && <span className="block text-[11.5px] text-slate-500">{scoreDay(row.start.date, locale, false)}</span>}
            </td>
            <td className="py-2.5 pr-2 text-right tabular-nums text-slate-900">
              {row.current ? row.current.score : "—"}
              {row.current && <span className="block text-[11.5px] text-slate-500">{scoreDay(row.current.date, locale, false)}</span>}
            </td>
            <td className="py-2.5 text-right font-semibold tabular-nums text-slate-900" data-testid={`change-${row.bureau}`}>
              {formatScoreChange(row.change)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export interface DateTableLabels {
  caption: string;
  date: string;
}

/** Every date on file, newest first, with each bureau's number. `mark` and `actions` add to a row (the team's page). */
export function ScoreDateTable({
  points,
  labels,
  locale,
  mark,
  actions,
}: {
  points: readonly ScoreHistoryPoint[];
  labels: DateTableLabels;
  locale: Locale;
  mark?: (point: ScoreHistoryPoint) => ReactNode;
  actions?: (point: ScoreHistoryPoint) => ReactNode;
}) {
  const rows = [...points].reverse();
  return (
    <table className="w-full table-fixed text-left text-[14px]" data-testid="score-dates">
      <caption className="sr-only">{labels.caption}</caption>
      <thead>
        <tr className="text-[12px] uppercase tracking-wide text-slate-500">
          <th scope="col" className="w-[34%] py-2 pr-2 font-semibold">{labels.date}</th>
          {SCORE_BUREAUS.map((b) => (
            <th key={b} scope="col" className="py-2 pr-2 text-right font-semibold last:pr-0">
              <abbr title={BUREAU_NAME[b]} className="no-underline">
                {b === "equifax" ? "EQ" : b === "experian" ? "EX" : "TU"}
              </abbr>
            </th>
          ))}
          {actions && (
            <th scope="col" className="w-[4.5rem] py-2 text-right font-semibold">
              <span className="sr-only">—</span>
            </th>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((p) => (
          <tr key={p.date} className="border-t hairline align-top" data-testid="score-row" data-date={p.date} data-source={p.source}>
            <th scope="row" className="py-2.5 pr-2 text-[14px] font-medium normal-case tracking-normal text-slate-900">
              {scoreDay(p.date, locale)}
              {mark?.(p)}
            </th>
            {SCORE_BUREAUS.map((b) => (
              <td key={b} className="py-2.5 pr-2 text-right tabular-nums text-slate-900 last:pr-0">
                {p.scores[b] ?? "—"}
              </td>
            ))}
            {actions && <td className="py-1.5 text-right">{actions(p)}</td>}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
