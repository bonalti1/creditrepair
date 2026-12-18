"use client";

import { useState } from "react";
import type { IntakeRecord } from "@/lib/intake/types";
import { useTx } from "@/lib/staff/i18n/StaffLocale";
import { QUIET_BUTTON } from "./ui";

interface Option {
  letterId: string;
  itemId: string;
  bureau: string;
  name: string;
  round: number;
  mailedOn: string;
  expected: string | null;
}

export default function ReplyReview({ clientId, record, onChanged }: {
  clientId: string;
  record: IntakeRecord;
  onChanged: () => void | Promise<void>;
}) {
  const t = useTx();
  const [options, setOptions] = useState<Option[] | null>(null);
  const [selected, setSelected] = useState("");
  const [date, setDate] = useState(record.letter?.letterDate ?? "");
  const [outcome, setOutcome] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [original, setOriginal] = useState("");
  const [opened, setOpened] = useState(false);
  const option = options?.find((o) => o.itemId === selected);
  const source = { clientId, intakeId: record.id };

  const load = async () => {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch(`/api/letters/outcome?${new URLSearchParams(source)}`, { cache: "no-store" });
      if (!res.ok) throw new Error();
      const data = await res.json();
      setOptions(data.options);
      setOriginal(data.url);
      setOpened(false);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!option || !opened || !outcome || !date) return;
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/letters/outcome", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...source, itemId: option.itemId, letterId: option.letterId, bureau: option.bureau, repliedOn: date, outcome, confirmed: true }),
      });
      if (!res.ok) throw new Error();
      setOptions(null);
      setOriginal("");
      setOpened(false);
      setSelected("");
      setOutcome("");
      await onChanged();
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mt-2 space-y-2 text-sm">
      {!!record.confirmedReplies && <p className="text-green-700">{t("Respuestas confirmadas", "Responses confirmed")} · {record.confirmedReplies}</p>}
      <button type="button" disabled={busy} className={QUIET_BUTTON} onClick={load}>
        {original ? t("Actualizar enlace", "Refresh link") : t("Revisar respuesta", "Review reply")}
      </button>
      {original && (
        <a className="ml-2 text-blue-800 underline" target="_blank" rel="noopener noreferrer" onClick={() => setOpened(true)} href={original}>
          {t("Abrir original (2 min)", "Open original (2 min)")}
        </a>
      )}
      {options && options.length === 0 && !record.confirmedReplies && (
        <p>{t("No hay una coincidencia segura. Deja una nota y consulta al responsable antes de continuar.", "No reliable match. Leave a note and ask the owner to review before proceeding.")}</p>
      )}
      {options && options.length > 0 && (
        <div className="grid gap-2 rounded-xl bg-slate-50 p-3">
          <p>{t("Compara el original con la cuenta, el buró y la fecha. Si no coinciden, no confirmes.", "Compare the original with the account, bureau and date. Do not confirm a mismatch.")}</p>
          <select className="w-full min-w-0 rounded-lg border p-2" aria-label={t("Punto y ronda", "Item and round")} value={selected} onChange={(event) => { setSelected(event.target.value); setOutcome(""); }}>
            <option value="">{t("Elegir punto y ronda", "Choose item and round")}</option>
            {options.map((o) => <option key={o.itemId} value={o.itemId}>{o.bureau} · {o.name} · {t("Ronda", "Round")} {o.round} · {o.mailedOn}</option>)}
          </select>
          <label>{t("Fecha de la respuesta", "Response date")}
            <input className="block w-full rounded-lg border p-2" type="date" min={option?.mailedOn} max={record.at.slice(0, 10)} value={date} onChange={(e) => setDate(e.target.value)} />
          </label>
          <select className="rounded-lg border p-2" aria-label={t("Resultado", "Outcome")} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
            <option value="">{t("Elegir el resultado que dice la carta", "Choose the outcome stated in the letter")}</option>
            <option value="verified">{t("Verificado", "Verified")}</option>
            <option value="corrected">{t("Corregido", "Corrected")}</option>
            <option value="deleted">{t("Eliminado", "Deleted")}</option>
          </select>
          <button type="button" className="rounded-xl bg-blue-900 px-3 py-2 text-white disabled:opacity-50" disabled={busy || !opened || !date || !option || !outcome || (!!option.expected && outcome !== option.expected)} onClick={save}>
            {t("Revisé el original y confirmo esta respuesta", "I reviewed the original and confirm this response")}
          </button>
        </div>
      )}
      {error && <p role="alert" className="text-red-700">{t("Revisa el archivo, el punto y la fecha. Actualiza el caso antes de reintentar.", "Check the document, item and date. Refresh the case before trying again.")}</p>}
    </div>
  );
}
