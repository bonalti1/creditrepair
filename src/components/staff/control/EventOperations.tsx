"use client";

import { useState } from "react";
import Link from "next/link";
import Icon from "@/components/Icon";
import { useTx, type Tx } from "@/lib/staff/i18n/StaffLocale";
import { CHANNELS, JOB_MAX_MINUTES, jobStatus, channelStatus, consultantSnapshot, staffingPlan,
  type ChannelKey, type EventWork, type JobKey, type Operations, type SignalStatus, type coverage } from "@/lib/control/operations";
import { ROW_BUTTON, SECONDARY_BUTTON_COMPACT } from "../ui";

type Work = ReturnType<typeof coverage>;
const heading = "font-display text-xl font-semibold text-slate-950";
const subdued = "mt-1 text-[14px] leading-relaxed text-slate-600";
const link = "inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-blue-700 hover:underline";

function stateLabel(state: SignalStatus, t: Tx) {
  return {
    unavailable: t("Sin datos", "No data"), setup: t("Configurar", "Set up"), failed: t("Revisar", "Needs review"),
    rehearse: t("Sin prueba", "Unverified"), seen: t("Actividad", "Activity seen"), old: t("Repetir prueba", "Recheck"),
  }[state];
}
function Status({ state }: { state: SignalStatus }) {
  const t = useTx();
  const tone = state === "seen" ? "bg-teal-50 text-teal-900" : state === "failed" ? "bg-red-50 text-red-800" :
    state === "unavailable" ? "bg-slate-100 text-slate-700" : "bg-amber-100 text-amber-950";
  return <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${tone}`}><span className="h-1.5 w-1.5 rounded-full bg-current" />{stateLabel(state, t)}</span>;
}

function instructions(t: Tx): Record<ChannelKey, [string,string]> {
  return {
    inbound: [t("Formulario de HighLevel", "HighLevel form"), t("Envía un contacto de prueba dos veces. Busca un solo prospecto con su origen y responsable.", "Submit a test form twice. Find one lead with its source and an active rep.")],
    outbound: [t("Regreso a HighLevel", "Stages back to HighLevel"), t("Comprueba la etapa en HighLevel. El acuse solo confirma que el flujo aceptó el evento.", "Check the resulting stage in HighLevel. An acknowledgment only confirms the workflow accepted the event.")],
    comment: [t("Comentarios en vivo", "Live comments"), t("Prueba el flujo de comentarios con una cuenta de prueba. No pidas datos personales en público.", "Test the comment bridge with a test account. Keep personal details out of public comments.")],
    keyword: [t("Palabra por WhatsApp", "WhatsApp keyword"), t("Envía CREDIT al número de prueba y abre el enlace privado. Confirma una sola respuesta.", "Send CREDIT to the test number. Check that the one reply opens the review page.")],
    registration: [t("Registro al webinar", "Webinar registration"), t("Abre el enlace público desde otro teléfono. Comprueba el idioma, la hora y los permisos.", "Use a second phone to register. Check language, local time and separate permissions.")],
    reminder: [t("Recordatorio de clase", "Class reminder"), t("Comprueba el mensaje en el teléfono o correo de prueba. Verifica que el enlace abra la clase correcta.", "Check the test inbox or phone, then open the link to the right class.")],
    video: [t("Video en la sala", "Room video"), t("Entra como anfitrión y como asistente desde otro dispositivo. Verifica audio, video, reconexión y asistencia.", "Join as host and attendee on separate devices. Check audio, video, reconnection and attendance.")],
    stop: [t("Baja en WhatsApp", "WhatsApp opt-out"), t("Prueba BAJA en el canal real de prueba. Confirma la supresión en ambos sistemas antes de enviar más.", "Test STOP on the intended route. Confirm suppression in both systems before sending more.")],
  };
}

function StaffPlan({ work, events, ops }: {work: Work; events: EventWork | null; ops: Operations | null}) {
  const t = useTx();
  const [input, setInput] = useState(["30", "5", "60", "1"]);
  const labels = [t("Consultas nuevas", "New inquiries"), t("Minutos por consulta", "Minutes per inquiry"), t("Minutos disponibles", "Minutes available"), t("Personas de turno", "Reps on duty")];
  const base = work.leadMinutes + (events?.open ?? 0) * 3;
  const [extra, minutes, window, reps] = input.map(x => x.trim() ? Number(x) : NaN);
  const plan = staffingPlan(base, extra, minutes, window, reps);
  return <section className="card p-5" data-testid="staffing">
    <div className="flex flex-wrap justify-between gap-2"><h2 className={heading}>{t("Plan de cobertura", "Staffing for the event")}</h2>
      {ops && <Link className={link} href="/equipo/equipo">{t(`${ops.sales} en ventas · ${ops.specialists} especialistas`,`${ops.sales} sales reps · ${ops.specialists} specialists`)} <Icon name="chevron" size={14} /></Link>}</div>
    <p className={subdued}>{work.open === null || !events ? t("Faltan datos. El cálculo solo incluye las tareas visibles.", "Some records are unavailable. The estimate includes only visible work.") : t("Ajusta el escenario con quienes van a responder.", "Adjust this scenario for the people who will actually reply.")} {t(`Incluye unos ${base} min de tareas actuales, con 3 min por solicitud de clase.`,`Includes about ${base} min of current work, allowing 3 min per class request.`)}</p>
    <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">{labels.map((label,i) => <label className="flex flex-col justify-end gap-1.5 text-[13px] font-medium text-slate-700" key={label}>
      {label}<input className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-base tabular-nums text-slate-950" type="number" inputMode="numeric" min={i===0||i===3 ? 0 : 1} max={[100000,120,1440,10000][i]} value={input[i]} onChange={e => setInput(input.map((x,j) => j === i ? e.target.value : x))} /></label>)}</div>
    <div role="status" className="mt-4 rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-900">
      {plan ? <><strong className="block text-base">{t(`${plan.required} personas necesarias · ${plan.extra} adicionales`, `${plan.required} reps needed · ${plan.extra} extra`)}</strong>
      {t(`Unos ${plan.work} min de trabajo. Con este turno caben ${plan.remaining} consultas nuevas después de los pendientes.`,`About ${plan.work} min of work. This shift can handle ${plan.remaining} new inquiries after the backlog.`)}</> :
      t("Revisa los cuatro números enteros.", "Check all four inputs and use whole numbers.")}</div>
  </section>;
}

interface Props {
  demo: boolean; admin: boolean; sales: boolean; review: boolean; now: Date;
  ops: Operations | null; work: Work; events: EventWork | null; incomplete: boolean;
}
export default function EventOperations({ demo, admin, sales, review, now, ops, work, events, incomplete }: Props) {
  const t = useTx();
  const words = instructions(t);
  const [report, setReport] = useState(false);
  const snapshot = consultantSnapshot(ops, work, events, now, demo);
  const stamp = (iso: string) => new Date(iso).toLocaleString(t("es-US","en-US"), { dateStyle: "medium", timeStyle: "short", timeZone: "America/Chicago" });
  const jobs = Object.keys(JOB_MAX_MINUTES) as JobKey[];
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)], {type: "application/json"}));
    const a = document.createElement("a");
    a.download = `credalti-${demo ? "sample-" : ""}operations-${now.toISOString().slice(0,10)}.json`;
    a.href = url;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url),1000);
  };
  return <div className="mt-4 space-y-4" data-testid="event-operations">
    <section className="card p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h2 className={heading}>{t("Sala y seguimiento", "Room and follow-up")}</h2>
          <p className={subdued}>{t("Usa el enlace de la clase o la página de revisión. Nunca muestres reportes durante una transmisión.", "Share the class link or the review page. Keep credit reports off the broadcast.")}</p></div>
        <Link className={ROW_BUTTON} href="/equipo/webinars">{t("Abrir webinars", "Open webinars")} <Icon name="chevron" size={15}/></Link>
      </div>
      {sales && <Link className="mt-4 grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-slate-200 bg-slate-200 hover:border-blue-500 sm:grid-cols-4" href="/equipo/webinars?vista=seguimiento">
        {[t("Solicitudes", "Open requests"), t("En manos del equipo", "Claimed"), t("Fallos de acceso", "Failed joins"), t("Salas por revisar", "Rooms to check")].map((label,i) =>
          <div key={label} className="bg-slate-50 px-3 py-3"><span className="block font-display text-2xl font-semibold tabular-nums text-blue-900">{events ? [events.open,events.claimed,events.failedJoins,events.roomsAtRisk][i] : "—"}</span><span className="text-[13px] font-medium text-slate-600">{label}</span></div>)}
      </Link>}
      <div className="mt-2 flex flex-wrap gap-x-6">
        {sales && <Link href="/equipo/webinars?vista=seguimiento" className={link}>{t("Atender solicitudes", "Work class requests")} ›</Link>}
        {sales && <Link href="/equipo/leads?prioridad=1" className={link}>{t("Abrir prospectos", "Work sales leads")} ›</Link>}
        {review && <Link href="/equipo/revisiones" className={link}>{t("Revisar reportes", "Review reports")} ›</Link>}
        <Link href="/live" className={link}>{t("Página pública", "Public review page")} ›</Link>
      </div>
      <p className={subdued}>{t("La sala integrada está configurada para 200 personas, incluido el equipo. Reserva lugares para el personal, ensaya con margen y programa otra sesión si hace falta.", "The built-in room is configured for 200 people including staff. Reserve staff seats, rehearse below capacity and schedule another session if needed.")}</p>
    </section>
    {sales && <StaffPlan work={work} events={events} ops={admin ? ops : null}/>}
    {admin && <>
      <section className="card overflow-hidden">
        <div className="p-5"><h2 className={heading}>{t("Pruebas de conexión", "Connection checks")}</h2>
          <p className={subdued}>{demo ? t("Demo sin conexión a proveedores. Usa estos pasos en el ensayo.", "Demo without provider access. Use these steps in rehearsal.") :
          t("Actividad en los últimos 7 días. La aceptación del proveedor no garantiza entrega. Confirma cada paso con cuentas de prueba.", "Activity covers the last 7 days. Provider acceptance cannot confirm delivery. Verify each step with test accounts.")}</p>
          {ops && <p className={subdued}>{t("Ruta de recordatorios", "Reminder route")} · {({highlevel:"HighLevel",direct:"WhatsApp",email:"Email",none:t("Sin configurar","Unset")})[ops.reminderPath]} · {t("Hora central", "Central time")}</p>}
        </div>
        <div className="divide-y divide-slate-200 border-t border-slate-200">{CHANNELS.map((key) => {
          const [name,help] = words[key];
          const count = !ops ? 0 : key === "inbound" ? ops.rejected : key === "keyword" ? ops.keywordErrors : key === "reminder" ? ops.reminderErrors : 0;
          return <div key={key} className="grid items-center gap-1 px-5 py-3 sm:grid-cols-[1fr_1.8fr] sm:gap-5">
            <div><div className="mb-1 flex flex-wrap items-center gap-2"><strong className="text-[15px] text-slate-900">{name}</strong><Status state={channelStatus(ops,key,now)} /></div>
            {ops?.[key] && <span className="text-xs text-slate-500">{stamp(ops[key])}</span>}</div>
            <div className="text-[14px] leading-relaxed text-slate-600">{help}
              {!!count && <strong className="block text-red-700">{t(`${count} por revisar en 24 h`,`${count} to review in 24h`)}</strong>}
              {key === "outbound" && ops && <span className="block font-semibold">{t(`${ops.overdue} atrasados · ${ops.abandoned} sin más reintentos`,`${ops.overdue} overdue · ${ops.abandoned} out of retries`)}</span>}
            </div>
          </div>;
        })}</div>
      </section>
      <section className="card p-5">
        <h2 className={heading}>{t("Automatizaciones", "Scheduled work")}</h2>
        <ul className="mt-3 grid gap-x-5 md:grid-cols-2">{jobs.map(job => <li className="flex items-center justify-between gap-2 border-b border-slate-200 py-2" key={job}>
          <div className="min-w-0"><div className="text-sm font-medium">{job}</div><div className="text-xs text-slate-500">{ops?.jobs[job]?.okAt ? stamp(ops.jobs[job]!.okAt!) : "—"}</div></div>
          <Status state={jobStatus(ops,job,now)} /></li>)}</ul>
        <Link href="/equipo/lanzamiento?vista=salud" className={link}>{t("Diagnóstico y configuración", "Diagnostics and setup")} ›</Link>
      </section>
      <section className="card p-5" data-testid="consultant">
        <h2 className={heading}>{t("Informe para consultoría", "Consultant report")}</h2>
        <p className={subdued}>{t("Solo totales y estados. Sin información personal, reportes de crédito ni claves. Revisa el archivo antes de compartirlo.", "Counts and statuses only. No contact details, credit files or credentials. Review the file before sharing.")}</p>
        <button className={link} onClick={() => setReport(!report)} aria-expanded={report}>{t("Ver contenido", "Review contents")}</button>
        {report && <><pre className="mb-3 whitespace-pre-wrap break-words rounded-lg bg-slate-50 p-3 text-xs">{JSON.stringify(snapshot, null, 2)}</pre>
          {incomplete ? <p role="alert">{t("Vuelve a cargar los datos antes de descargar.", "Reload missing records before downloading.")}</p> :
            <button onClick={download} className={SECONDARY_BUTTON_COMPACT}><Icon name="download" size={16} /> {t("Descargar informe", "Download report")}</button>}</>}
      </section>
    </>}
  </div>;
}
