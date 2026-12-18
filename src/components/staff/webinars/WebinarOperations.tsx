"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useStaffLocale, useTx } from "@/lib/staff/i18n/StaffLocale";
import { isDemoMode } from "@/lib/supabase/config";
import type { WebinarDesk } from "@/lib/webinars/operations";
import { webinarWhen } from "@/lib/webinars/time";
import { ROW_BUTTON, PRIMARY_BUTTON_COMPACT } from "@/components/staff/ui";

const endpoint = "/api/staff/webinars/operations";

export default function WebinarOperations() {
  const t = useTx();
  const { locale } = useStaffLocale();
  const demo = isDemoMode();
  const [desk, setDesk] = useState<WebinarDesk | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState(false);
  const [conflict, setConflict] = useState(false);
  const load = useCallback(async () => {
    try {
      const res = await fetch(endpoint, { cache: "no-store" });
      if (!res.ok) throw new Error();
      setDesk(await res.json());
      setProblem(false);
    } catch {
      setDesk(null);
      setProblem(true);
    }
  }, []);
  useEffect(() => {
    if (demo) return;
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [demo, load]);

  async function act(id: string, action: "claim" | "open" | "release" | "sent" | "skipped") {
    setBusy(true);
    setConflict(false);
    // Reserve the new tab during the click. The server rechecks ownership and
    // STOP before returning a number. No message is prepared or sent here.
    const tab = action === "open" ? window.open("about:blank", "_blank") : null;
    if (tab) tab.opener = null;
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id, action }) });
      if (!res.ok) throw new Error();
      if (action === "open") {
        const { phone } = await res.json();
        if (!/^\+1\d{10}$/.test(phone)) throw new Error();
        const url = "https://wa.me/" + phone.slice(1);
        if (tab) tab.location.replace(url);
        else window.location.assign(url);
      }
    } catch {
      tab?.close();
      setConflict(true);
    } finally {
      await load();
      setBusy(false);
    }
  }

  if (demo) return <p>{t("Demo. Se necesita una base de datos para gestionar el seguimiento.", "Demo. Follow-up tasks require a database.")}</p>;
  const issue: Record<string, string> = {
    daily: t("Falta configurar Daily", "Configure Daily"),
    pass: t("Falta la clave de acceso a la sala", "Set the room signing secret"),
    capacity: t("Reserva lugares para el equipo y organiza otra sesión", "Reserve staff seats and arrange another session"),
    link: t("Agrega el enlace de transmisión", "Add a streaming link"),
  };
  return <div className="space-y-5 text-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-display text-xl font-semibold">{t("Salas y conexiones", "Rooms and connections")}</h2>
      <button className={ROW_BUTTON} disabled={busy} onClick={() => void load()}>{t("Actualizar", "Refresh")}</button>
    </div>
    {problem && <p role="alert">{t("No se pudieron comprobar los datos. Inténtalo de nuevo.", "Could not verify the data. Please try again.")}</p>}
    {desk && <>
      <p>{t("Antes de cada clase prueba el enlace, sonido y video desde otro teléfono. El límite de la sala incluye al equipo.", "Before each class test the link, audio and video from a second phone. The room limit includes staff.")} ({desk.capacity})</p>
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {!desk.rooms.length && <li className="p-4">{t("No hay clases próximas ni de las últimas 24 horas.", "No upcoming classes or classes in the last 24 hours.")}</li>}
        {desk.rooms.map((r) => <li key={r.id} className="space-y-1 p-4">
          <Link href={`/equipo/webinars/${r.id}`} className="font-semibold underline">{r.title[locale]}</Link> · {webinarWhen(r.startsAt, locale)}
          <p>{r.registered} {t("registros", "registered")}{r.internal && <> · {r.entered} {t("entradas únicas", "unique entries")} · {r.joined} {t("con señal", "received media")} · {r.failed} {t("fallas pendientes", "unresolved video failures")}</>}</p>
          {r.missing.map(code => <p key={code} className="text-amber-900">{issue[code]}</p>)}
        </li>)}
      </ul>
      <h2 className="font-display text-xl font-semibold">{t("Seguimiento de visitantes", "Walk-in follow-up")} · {desk.open} {t("libres", "open")} · {desk.claimed} {t("asignados", "claimed")}</h2>
      <p>{t("Solo con permiso para esta clase. Envía las diapositivas por WhatsApp con una plantilla autorizada. Revisa el historial (máximo 3 mensajes), sin ventas. Registra el envío manual. Puedes reasignar después de una hora.", "Only with permission for this class. Send slides by WhatsApp using an approved template. Check the history (3 messages maximum), no sales. Log a manual send. Claims can be reassigned after an hour.")}</p>
      {conflict && <p role="alert">{t("No se completó la acción. Revisa el permiso y la asignación.", "Action unsuccessful. Check permission and assignment.")}</p>}
      <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
        {!desk.tasks.length && <li className="p-4">{t("No hay tareas disponibles para ti.", "No tasks available for you.")}</li>}
        {desk.tasks.map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 p-4">
          <div><strong>{row.first_name} · {row.locale.toUpperCase()}</strong> · {locale === "es" ? row.title_es : row.title_en}
            <p>{t("Permiso", "Consent")} · {webinarWhen(row.followup_at, locale)} · {row.failed ? t("Falló el video", "Video failed") : row.joined ? t("Con señal", "Received media") : t("Sin señal confirmada", "No media confirmed")}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {row.mine ? <>
              <button disabled={busy} className={PRIMARY_BUTTON_COMPACT} onClick={() => void act(row.id, "open")}>{t("Abrir WhatsApp", "Open WhatsApp")}</button>
              <button disabled={busy} className={ROW_BUTTON} onClick={() => void act(row.id, "sent")}>{t("Registrar envío manual", "Log manual send")}</button>
              <button disabled={busy} className={ROW_BUTTON} onClick={() => void act(row.id, "skipped")}>{t("Cerrar sin enviar", "Close without sending")}</button>
              <button disabled={busy} className={ROW_BUTTON} onClick={() => void act(row.id, "release")}>{t("Liberar", "Release")}</button>
            </> : <button disabled={busy} className={ROW_BUTTON} onClick={() => void act(row.id, "claim")}>{row.claimed ? t("Reasignarme", "Reassign to me") : t("Asignarme", "Claim")}</button>}
          </div>
        </li>)}
      </ul>
    </>}
  </div>;
}
