"use client";

import Link from "next/link";
import { adSnapshot, configuration, followUpCounts } from "@/lib/control/acquisition";
import type { ControlExtras } from "@/lib/control/overview";
import type { LaunchReport } from "@/lib/launch/status";
import type { Lead } from "@/lib/leads/types";
import { useTx } from "@/lib/staff/i18n/StaffLocale";

interface Props {
  demo: boolean;
  launch: LaunchReport | null;
  leads: Lead[] | null;
  extras: ControlExtras | null;
  now: Date;
}

const action = "inline-flex min-h-11 items-center font-semibold text-blue-700 underline-offset-4 hover:underline";
const title = "text-[15px] font-semibold text-slate-900";
const pane = "flex min-w-0 flex-col bg-white px-4 py-3 sm:px-5";

export default function Acquisition({ demo, launch, leads, extras, now }: Props) {
  const t = useTx();
  const queue = followUpCounts(leads, now);
  const auto = extras?.leadAutoEnabled;
  const ads = extras?.ads;
  const status = adSnapshot(ads, now, demo);
  const money = (cents: number) => (cents / 100).toLocaleString(t("es-US", "en-US"), { style: "currency", currency: "USD" });
  const missing = t("Sin datos", "Unavailable");
  const account = (keys: string[]) => {
    const check = configuration(launch, keys);
    return check === "configured" ? t("configurado", "configured") : check === "missing" ? t("revisar", "check setup") : t("sin verificar", "unverified");
  };
  const checkAutomation = auto && configuration(launch, ["job_leads", "whatsapp", "whatsapp_webhook"]) !== "configured";
  const simulated = demo || launch?.sample || status === "sample";

  return (
    <section className="card mt-4 overflow-hidden text-[13.5px] leading-snug text-slate-600" data-testid="acquisition">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 sm:px-5">
        <h2 className="font-display text-lg font-semibold text-slate-900">{t("Del anuncio al primer pago", "From ad to first payment")}</h2>
        <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-900">
          {simulated ? t("Ejemplo · ", "Sample · ") : ""}Credalti Complete
        </span>
      </div>
      <div className="grid gap-px border-y border-slate-200 bg-slate-200 lg:grid-cols-3">
        <div className={pane}>
          <h3 className={title}>{t("1. Crear y revisar", "1. Create and review")}</h3>
          <p className="mt-1">{t("Alti prepara borradores. El equipo revisa cada anuncio antes de publicarlo.", "Alti drafts the copy. Your team reviews each ad before publication.")}</p>
          <div className="mt-auto flex flex-wrap gap-x-4">
            <Link href="/equipo/anuncios?vista=textos" className={action}>{t("Crear anuncio", "Draft an ad")} ›</Link>
            <Link href="/equipo/contenido" className={action}>{t("Contenido", "Content")}{extras?.content && ` (${extras.content.review.length})`} ›</Link>
          </div>
        </div>
        <div className={pane}>
          <h3 className={title}>{t("2. Atender prospectos", "2. Follow up")}</h3>
          <p className="mt-1">
            {queue ? t(`${queue.total} por atender de todas las fuentes · ${queue.handoffs} requieren atención personal · ${queue.unassigned} sin asignar`,
              `${queue.total} across all sources · ${queue.handoffs} need a person · ${queue.unassigned} unassigned`) : missing}
          </p>
          <div className="mt-auto flex flex-wrap gap-x-4">
            <Link href="/equipo/leads?prioridad=1" className={action}>{t("Por atender", "Open queue")} ›</Link>
            <Link href="/equipo/leads?vista=autopilot" className={action}>
              {t("Piloto automático", "Autopilot")} · {auto == null ? missing : auto ? t("Activo", "On") : t("Apagado", "Off")} ›
            </Link>
          </div>
          {!simulated && checkAutomation && (
            <p className="text-xs font-medium text-red-700">{t("Verifica WhatsApp y la última ejecución del piloto antes de confiar en los envíos.", "Check WhatsApp and the last autopilot run before relying on delivery.")}</p>
          )}
        </div>
        <div className={pane}>
          <h3 className={title}>{t("3. Anuncios de Meta · 7 días", "3. Paid Meta · Last 7 days")}</h3>
          {ads && (status === "current" || status === "sample") ? (
            <p className="mt-1 tabular-nums">
              {t(`${ads.leads7d} prospectos nuevos · ${ads.signed7d} firmaron · ${ads.payers7d} pagaron`, `${ads.leads7d} new leads · ${ads.signed7d} signed · ${ads.payers7d} paid`)}
              {!!ads.awaiting7d && <span className="block">{t(`${ads.awaiting7d} firmas recientes sin primer pago`, `${ads.awaiting7d} recent signers awaiting first payment`)}</span>}
              {ads.cohortNetCents != null && <span className="block">{t("Cobros netos de este grupo", "Net collected from these leads")} · {money(ads.cohortNetCents)}</span>}
              {ads.costPerPayer7dCents != null && !!ads.payers7d && <span className="block">{money(ads.costPerPayer7dCents)} {t("por cliente que pagó", "per paying client")}</span>}
              {ads.firstPayments7d != null && <span className="mt-2 block font-medium text-slate-800">{t(`${ads.firstPayments7d} primeros pagos en 7 días, incluidos prospectos anteriores`, `${ads.firstPayments7d} first payments in 7 days, including older leads`)}</span>}
            </p>
          ) : (
            <p className="mt-1">{status === "stale" ? t("Datos desactualizados. Actualiza Meta antes de decidir.", "Refresh the Meta data before making a decision.") : status === "disconnected" ? t("Sin conexión a Meta Ads.", "Meta Ads is disconnected.") : missing}</p>
          )}
          <div className="mt-auto flex flex-wrap gap-x-4">
            <Link href="/equipo/anuncios?dias=30" className={action}>{t("Ver 30 días", "See 30 days")} ›</Link>
            <Link href="/equipo/anuncios?dias=90" className={action}>{t("Ver 90 días", "See 90 days")} ›</Link>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-3 bg-slate-50 px-4 py-1 sm:px-5">
        <p className="py-1 text-xs">
          {simulated ? t("Simulación. No se verificaron los proveedores.", "Simulation only. No providers were checked.") :
            <>{t("IA", "AI")} · {account(["anthropic"])} / WhatsApp · {account(["whatsapp", "whatsapp_webhook", "whatsapp_number"])} / Meta Ads · {account(["meta_ads"])}</>}
        </p>
        <Link href="/equipo/lanzamiento" className={action}>{t("Verificar conexiones", "Verify connections")} ›</Link>
      </div>
    </section>
  );
}
