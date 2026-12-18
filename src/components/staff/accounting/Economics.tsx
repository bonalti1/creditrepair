"use client";

import Link from "next/link";
import { useState } from "react";
import type { useAccounting } from "@/lib/accounting/data";
import { expensesAdSpend, unitEconomics, type Figure } from "@/lib/accounting/economics";
import { formatCents } from "@/lib/accounting/money";
import { useStaffLocale, useTx } from "@/lib/staff/i18n/StaffLocale";
import { CONTROL_INLINE, Note, Tile, TileGrid } from "./bits";

type Acc = ReturnType<typeof useAccounting>;

export default function Economics({ acc }: { acc: Acc }) {
  const t = useTx();
  const { locale } = useStaffLocale();
  const [days, setDays] = useState(90);
  const u = unitEconomics(acc.staff.clients, acc.facts, expensesAdSpend(acc.book.expenses), acc.staff.now, days);
  const show = (f: Figure, format: (v: number) => string) =>
    f.value === null ? <span className="text-[14px] font-medium leading-snug text-slate-400">{f.missing?.[locale]}</span> : format(f.value);
  const money = (v: number) => formatCents(v);
  const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
  const months = (v: number) => t(`${v} meses`, `${v} months`);

  return (
    <div className="space-y-5" data-testid="unit-economics">
      <div className="flex flex-wrap items-center gap-3">
        <select className={CONTROL_INLINE} value={days} onChange={(e) => setDays(Number(e.target.value))} aria-label={t("Periodo", "Period")}>
          <option value={30}>{t("Últimos 30 días", "Last 30 days")}</option>
          <option value={90}>{t("Últimos 90 días", "Last 90 days")}</option>
          <option value={365}>{t("Últimos 12 meses", "Last 12 months")}</option>
        </select>
        <span className="text-[13px] text-slate-500">
          {u.from} → {u.to}
        </span>
      </div>
      <section aria-labelledby="acquisition">
        <h2 id="acquisition" className="font-display text-lg font-semibold text-blue-900">{t("De contacto a pago", "From first contact to payment")}</h2>
        <p className="mb-3 text-sm text-slate-600">
          {t(
            "Seguimos al mismo grupo desde el primer contacto registrado en este periodo. Incluye todos los canales y excluye prospectos sin ficha de cliente.",
            "These figures follow the same group from first recorded contact in this period. They include every channel and exclude open leads without a client profile.",
          )}
        </p>
        <TileGrid>
          <Tile label={t("Publicidad", "Ad spend")} definition={t("Gastos registrados de publicidad en este periodo.", "Posted advertising expenses for this period.")}>
            {u.adSpendCents ? money(u.adSpendCents) : <span className="text-sm text-slate-500">{t("Sin datos", "No data yet")}</span>}
          </Tile>
          <Tile label={t("Contactos registrados", "Recorded contacts")}>{u.leads}</Tile>
          <Tile label={t("Firmaron", "Signed")} definition={t("Se excluyen cancelaciones dentro del plazo de tres días hábiles.", "Excludes agreements cancelled during the three-business-day window.")}>{u.signed}</Tile>
          <Tile label={t("Pagaron", "Paid")} definition={t("Clientes de este grupo con cobros netos positivos desde la firma.", "People in this group with positive net collections since signing.")}>{u.paying}</Tile>
          <Tile label={t("De contacto a firma", "Contact to signed")}>{show(u.leadToSigned, pct)}</Tile>
          <Tile label={t("Costo por contacto", "Cost per contact")} testId="cpl">{show(u.costPerLeadCents, money)}</Tile>
          <Tile label={t("Costo por firma", "Cost per signed client")}>{show(u.costPerSignedCents, money)}</Tile>
          <Tile label={t("Costo por cliente que paga", "Cost per payer")} definition={t("Publicidad del periodo dividida entre clientes del grupo que pagaron.", "Period ad spend divided by paying clients from this group.")} testId="cost-per-payer">{show(u.costPerPayerCents, money)}</Tile>
        </TileGrid>
      </section>

      <section aria-labelledby="contribution">
        <h2 id="contribution" className="font-display text-lg font-semibold text-blue-900">{t(`Margen de la empresa en ${days} días`, `Company contribution over ${days} days`)}</h2>
        <p className="mb-3 text-sm text-slate-600">
          {t(
            "Estimación con cobros netos de todos los clientes menos gastos registrados de procesamiento, nómina, contratistas, correo, monitoreo y mensajería. Excluye gastos generales, comisiones de socios e impuestos.",
            "Estimate using all clients’ net payments less recorded processing, payroll, contractor, postage, monitoring and messaging expenses. Excludes overhead, partner commissions and taxes.",
          )}
        </p>
        <TileGrid>
          <Tile label={t("Cobros netos", "Net collections")} definition={t("Cobros después de créditos, devoluciones y contracargos perdidos o aceptados.", "Collections after credits, refunds and lost or accepted chargebacks.")}>{show(u.netCollectedCents, money)}</Tile>
          <Tile label={t("Costos registrados", "Recorded service costs")}>{show(u.serviceCostsCents, money)}</Tile>
          <Tile label={t("Antes de publicidad", "Before ad spend")} note={u.contributionMargin.value === null ? undefined : t(`${pct(u.contributionMargin.value)} de cobros netos`, `${pct(u.contributionMargin.value)} of net collections`)} testId="contribution">{show(u.contributionCents, money)}</Tile>
          <Tile label={t("Después de publicidad", "After ad spend")}>{show(u.afterAdsCents, money)}</Tile>
        </TileGrid>
        <div className="mt-3">
          <Note tone={u.afterAdsCents.value === null || u.afterAdsCents.value < 0 ? "warn" : "info"}>
            {u.afterAdsCents.value !== null && u.afterAdsCents.value < 0
              ? t("Los gastos registrados superan los cobros netos. Revisa costos y cobros antes de ampliar la publicidad.", "Recorded costs exceed net collections. Review costs and collections before expanding ads.")
              : t("Verifica que estén registrados todos los costos del periodo antes de ajustar el presupuesto.", "Check that all costs for the period have been entered before adjusting the budget.")}{" "}
            <Link href="/equipo/contabilidad?tab=expenses" className="font-semibold underline">{t("Revisar gastos", "Review expenses")}</Link>
          </Note>
        </div>
      </section>
      <section aria-labelledby="retention">
        <h2 id="retention" className="mb-3 font-display text-lg font-semibold text-blue-900">{t("Duración y recuperación", "Duration and payback")}</h2>
        <TileGrid>
          <Tile label={t("Graduaciones", "Graduations")} definition={t("Fin del programa registrado en el periodo.", "Recorded program completions in the period.")}>{u.graduated}</Tile>
          <Tile label={t("Bajas por 30 días", "Churn per 30 days")} definition={t("De quienes tenían acuerdo al inicio, proporción que canceló o pidió terminar, sin graduaciones, ajustada a 30 días.", "Share of agreements active at the start that cancelled or requested an end, excluding graduations, normalized to 30 days.")}>{show(u.monthlyChurn, pct)}</Tile>
          <Tile label={t("Valor estimado de por vida", "Estimated lifetime contribution")} definition={t("Margen antes de publicidad por mes de cliente que paga, multiplicado por los meses promedio de clientes que pagaron y terminaron.", "Contribution before ads per active payer-month multiplied by average paid duration for clients whose service ended.")}>{show(u.lifetimeValueCents, money)}</Tile>
          <Tile label={t("Recuperación estimada", "Estimated payback")} definition={t("Costo por cliente que paga dividido entre margen antes de publicidad por mes activo de cliente que paga.", "Cost per payer divided by contribution before ads per active payer-month.")}>{show(u.paybackMonths, months)}</Tile>
        </TileGrid>
        <p className="mt-3 text-sm text-slate-600">
          {t("Las estimaciones usan el margen del periodo y la duración de los casos cerrados. Los periodos cortos pueden distorsionar las cifras.", "Estimates use this period’s contribution and the duration of completed cases. Short windows can skew the figures.")}
        </p>
      </section>
      <section aria-labelledby="historical">
        <h2 id="historical" className="mb-3 font-display text-lg font-semibold text-blue-900">{t("Cobros históricos antes de gastos", "All-time collections before expenses")}</h2>
        <TileGrid cols="grid-cols-2 lg:grid-cols-3">
          <Tile label={t("Ingreso por cliente", "Revenue per payer")}>{show(u.revenuePerClientCents, money)}</Tile>
          <Tile label={t("Ingreso por cliente al mes", "Revenue per payer per month")}>{show(u.revenuePerClientMonthCents, money)}</Tile>
          <Tile label={t("Meses activos en promedio", "Average active months")} definition={t("Desde el primer pago hasta el fin del servicio o hasta hoy, con mínimo de un mes.", "From first payment to service end or today, with a minimum of one month.")}>{show(u.monthsActive, months)}</Tile>
        </TileGrid>
      </section>
    </div>
  );
}
