"use client";

import Link from "next/link";
import { useDiyOffered } from "./DiyOfferProvider";
import { offeredOptions } from "@/lib/service/diyLaunch";
import {
  BOTH_OPTIONS_NOTE,
  COMPLETE_ONLY_NOTE,
  COMPARISON,
  COMPARISON_LABEL,
  COMPARISON_ROWS,
  OPTION_FOR,
  OPTION_NAME,
  OPTION_SUBTITLE,
  PRICE_SET_BY_TEAM,
  SERVICE_OPTIONS,
  START_WITH_DIY,
  WHO_ITS_FOR,
  type ServiceOption,
} from "@/lib/service/options";

// The two options side by side (docs/SERVICE-OPTIONS.md): the same rows for
// both, Credalti Complete first, Credalti DIY second, "Who it's for" on each,
// the price from each option's offered plan (or "Price set by the team"), the
// monitoring subscription beside it, and "Start with DIY, upgrade anytime".
// Nothing is pre-selected, nothing is "recommended", no urgency.
//
// While Credalti DIY is not offered to the public (the switch on
// /equipo/planes, src/lib/service/diyLaunch.ts) the caller passes
// `options={["full_service"]}`: then it is one card, Credalti Complete alone,
// with no comparison, no "Start with DIY" and nothing about another option.

export interface ComparisonPrice {
  headline: string;
  lines: string[];
}

export default function OptionComparison({
  locale,
  prices,
  monitoring,
  chosen = null,
  onChoose,
  startHref,
  busy = false,
  headingLevel = 2,
  options: requested,
}: {
  locale: "en" | "es";
  prices: Record<ServiceOption, ComparisonPrice | null>;
  /** The monitoring note shown under the prices (site/plans.ts monitoringNote). */
  monitoring: string;
  /** The option already chosen, if any: marked, never pre-selected for someone who has not chosen. */
  chosen?: ServiceOption | null;
  /** Choose in place (the chat, More → My option). */
  onChoose?: (option: ServiceOption) => void;
  /** Or a link per option (the website): where "Start with …" goes. */
  startHref?: Record<ServiceOption, string>;
  busy?: boolean;
  headingLevel?: 2 | 3;
  /** The options offered (offeredOptions in diyLaunch.ts). One: Credalti Complete alone, no comparison. */
  options?: readonly ServiceOption[];
}) {
  const offered = useDiyOffered();
  const options = requested ?? offeredOptions(offered);
  const es = locale === "es";
  const H = headingLevel === 2 ? "h2" : "h3";
  if (options.length === 1) {
    return <SingleOption option={options[0]!} locale={locale} price={prices[options[0]!]} monitoring={monitoring} chosen={chosen} onChoose={onChoose} startHref={startHref} busy={busy} H={H} />;
  }
  return (
    <div data-testid="option-comparison" className="space-y-4">
      <div className="overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200">
        <table className="w-full table-fixed border-collapse text-left">
          <caption className="sr-only">{es ? "Las dos opciones, lado a lado" : "The two options, side by side"}</caption>
          <thead>
            <tr className="align-top">
              <th scope="col" className="hidden p-4 sm:table-cell sm:w-[24%]">
                <span className="sr-only">{es ? "Qué comparamos" : "What we compare"}</span>
              </th>
              {SERVICE_OPTIONS.map((option) => (
                <th
                  key={option}
                  scope="col"
                  data-testid={`option-${option}`}
                  className={`p-3 sm:p-5 ${chosen === option ? "bg-amber-50" : ""} ${option === "diy" ? "border-l border-slate-200" : ""}`}
                >
                  <H className="font-display text-[17px] font-bold leading-tight text-blue-900 sm:text-[22px]">{OPTION_NAME[option][locale]}</H>
                  <p className="mt-0.5 text-[13px] font-medium leading-snug text-slate-600 sm:text-[15px]">{OPTION_SUBTITLE[option][locale]}</p>
                  {chosen === option && (
                    <p className="mt-1.5 inline-block rounded-full bg-amber-200 px-2 py-0.5 text-[12px] font-semibold text-blue-900">{es ? "Tu elección" : "Your choice"}</p>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-[13px] leading-snug text-slate-700 sm:text-[15px]">
            <Row label={WHO_ITS_FOR[locale]} cells={SERVICE_OPTIONS.map((o) => OPTION_FOR[o][locale])} chosen={chosen} />
            {COMPARISON_ROWS.map((row) =>
              row === "price" ? (
                <tr key={row} className="border-t border-slate-100 align-top">
                  <th scope="row" className="hidden p-4 font-medium text-slate-500 sm:table-cell sm:p-5">
                    {COMPARISON_LABEL.price[locale]}
                  </th>
                  {SERVICE_OPTIONS.map((option) => {
                    const price = prices[option];
                    return (
                      <td key={option} data-testid={`price-${option}`} className={`p-3 sm:p-5 ${chosen === option ? "bg-amber-50" : ""} ${option === "diy" ? "border-l border-slate-200" : ""}`}>
                        <span className="mb-1 block text-[12px] font-medium text-slate-500 sm:hidden">{COMPARISON_LABEL.price[locale]}</span>
                        <span className="block font-semibold tabular-nums text-blue-900">{price ? price.headline : PRICE_SET_BY_TEAM[locale]}</span>
                        {price?.lines.map((line) => (
                          <span key={line} className="mt-1 block text-slate-600">
                            {line}
                          </span>
                        ))}
                      </td>
                    );
                  })}
                </tr>
              ) : (
                <Row key={row} label={COMPARISON_LABEL[row][locale]} cells={SERVICE_OPTIONS.map((o) => COMPARISON[o][row][locale])} chosen={chosen} />
              ),
            )}
          </tbody>
          {(onChoose || startHref) && (
            <tfoot>
              <tr className="border-t border-slate-100 align-top">
                <td className="hidden sm:table-cell" />
                {SERVICE_OPTIONS.map((option) => {
                  const label = es ? `Elegir ${OPTION_NAME[option].es}` : `Choose ${OPTION_NAME[option].en}`;
                  return (
                    <td key={option} className={`p-3 sm:p-5 ${option === "diy" ? "border-l border-slate-200" : ""}`}>
                      {onChoose ? (
                        <button
                          type="button"
                          disabled={busy}
                          aria-pressed={chosen === option}
                          onClick={() => onChoose(option)}
                          className="pressable flex min-h-12 w-full items-center justify-center rounded-full bg-blue-900 px-3 py-2 text-center text-[14px] font-semibold leading-tight text-white hover:bg-blue-800 disabled:opacity-60 sm:text-[16px]"
                        >
                          {label}
                        </button>
                      ) : (
                        <Link
                          href={startHref![option]}
                          className="pressable flex min-h-12 w-full items-center justify-center rounded-full bg-blue-900 px-3 py-2 text-center text-[14px] font-semibold leading-tight text-white hover:bg-blue-800 sm:text-[16px]"
                        >
                          {es ? `Empezar con ${OPTION_NAME[option].es}` : `Start with ${OPTION_NAME[option].en}`}
                        </Link>
                      )}
                    </td>
                  );
                })}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="rounded-2xl bg-amber-50 px-4 py-3 text-[15px] font-medium leading-relaxed text-blue-900">{START_WITH_DIY[locale]}</p>
      <p className="px-1 text-[14px] leading-relaxed text-slate-600">{monitoring}</p>
      <p className="px-1 text-[14px] leading-relaxed text-slate-600">{BOTH_OPTIONS_NOTE[locale]}</p>
    </div>
  );
}

/** One option alone (Credalti Complete while DIY is not launched): the same rows, as a card. */
function SingleOption({
  option,
  locale,
  price,
  monitoring,
  chosen,
  onChoose,
  startHref,
  busy,
  H,
}: {
  option: ServiceOption;
  locale: "en" | "es";
  price: ComparisonPrice | null;
  monitoring: string;
  chosen: ServiceOption | null;
  onChoose?: (option: ServiceOption) => void;
  startHref?: Record<ServiceOption, string>;
  busy: boolean;
  H: "h2" | "h3";
}) {
  const es = locale === "es";
  const rows: Array<[string, string]> = [
    [WHO_ITS_FOR[locale], OPTION_FOR[option][locale]],
    ...COMPARISON_ROWS.filter((r) => r !== "price").map((r): [string, string] => [COMPARISON_LABEL[r][locale], COMPARISON[option][r as Exclude<typeof r, "price">][locale]]),
  ];
  const button = "pressable flex min-h-12 w-full items-center justify-center rounded-full bg-blue-900 px-4 py-2 text-center text-[16px] font-semibold leading-tight text-white hover:bg-blue-800 disabled:opacity-60";
  return (
    <div data-testid="option-single" data-option={option} className="space-y-4">
      <div className="overflow-hidden rounded-3xl bg-white ring-1 ring-slate-200">
        <div className={`p-5 sm:p-6 ${chosen === option ? "bg-amber-50" : ""}`} data-testid={`option-${option}`}>
          <H className="font-display text-[22px] font-bold leading-tight text-blue-900">{OPTION_NAME[option][locale]}</H>
          <p className="mt-0.5 text-[15px] font-medium leading-snug text-slate-600">{OPTION_SUBTITLE[option][locale]}</p>
        </div>
        <dl className="divide-y divide-slate-100 border-t border-slate-100 text-[15px] leading-snug text-slate-700">
          {rows.map(([label, value]) => (
            <div key={label} className="grid gap-1 px-5 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-4 sm:px-6">
              <dt className="text-[13px] font-medium text-slate-500 sm:text-[15px]">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
          <div className="grid gap-1 px-5 py-3 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:gap-4 sm:px-6" data-testid={`price-${option}`}>
            <dt className="text-[13px] font-medium text-slate-500 sm:text-[15px]">{COMPARISON_LABEL.price[locale]}</dt>
            <dd>
              <span className="block font-semibold tabular-nums text-blue-900">{price ? price.headline : PRICE_SET_BY_TEAM[locale]}</span>
              {price?.lines.map((line) => (
                <span key={line} className="mt-1 block text-slate-600">
                  {line}
                </span>
              ))}
            </dd>
          </div>
        </dl>
        {(onChoose || startHref) && (
          <div className="border-t border-slate-100 p-5 sm:p-6">
            {onChoose ? (
              <button type="button" disabled={busy} aria-pressed={chosen === option} onClick={() => onChoose(option)} className={button}>
                {es ? `Seguir con ${OPTION_NAME[option].es}` : `Continue with ${OPTION_NAME[option].en}`}
              </button>
            ) : (
              <Link href={startHref![option]} className={button}>
                {es ? `Empezar con ${OPTION_NAME[option].es}` : `Start with ${OPTION_NAME[option].en}`}
              </Link>
            )}
          </div>
        )}
      </div>
      <p className="px-1 text-[14px] leading-relaxed text-slate-600">{monitoring}</p>
      <p className="px-1 text-[14px] leading-relaxed text-slate-600">{COMPLETE_ONLY_NOTE[locale]}</p>
    </div>
  );
}

function Row({ label, cells, chosen }: { label: string; cells: string[]; chosen: ServiceOption | null }) {
  return (
    <tr className="border-t border-slate-100 align-top">
      <th scope="row" className="hidden p-4 font-medium text-slate-500 sm:table-cell sm:p-5">
        {label}
      </th>
      {SERVICE_OPTIONS.map((option, i) => (
        <td key={option} className={`p-3 sm:p-5 ${chosen === option ? "bg-amber-50" : ""} ${option === "diy" ? "border-l border-slate-200" : ""}`}>
          {/* On a phone the row's label sits above each cell. */}
          <span className="mb-1 block text-[12px] font-medium text-slate-500 sm:hidden">{label}</span>
          {cells[i]}
        </td>
      ))}
    </tr>
  );
}
