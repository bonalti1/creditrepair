"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { isDemoMode } from "@/lib/supabase/config";
import {
  DIY_PUBLIC_RELEASE_ENABLED,
  DIY_DEMO_COOKIE,
  DIY_LAUNCH_OFF,
  DIY_LAUNCH_TEXT,
  diyAgreementApproved,
  diyGateMissing,
  encodeDemoDiyCookie,
  parseDemoDiyCookie,
  type DiyGate,
  type DiyLaunchState,
} from "@/lib/service/diyLaunch";
import { useStaffLocale } from "@/lib/staff/i18n/StaffLocale";
import { Chip, DemoNote, ROW_BUTTON, SECONDARY_BUTTON } from "@/components/staff/ui";

type LaunchCardProps = { diyPlanApproved: boolean; by: string };

export default function DiyLaunchCard(props: LaunchCardProps) {
  const { locale } = useStaffLocale();
  if (DIY_PUBLIC_RELEASE_ENABLED) return <FutureDiyLaunch {...props} />;
  return (
    <section className="card px-5 py-4" data-testid="diy-launch">
      <h2 className="text-[16px] font-semibold text-slate-900" data-testid="diy-launch-state">
        {locale === "es" ? "Lanzamiento de enero · Solo Credalti Complete" : "January launch · Credalti Complete only"}
      </h2>
      <p className="mt-1 text-sm text-slate-700">
        {locale === "es"
          ? "El equipo prepara y envía las cartas de disputa. DIY queda disponible para pruebas internas. Los clientes nuevos solo pueden elegir Complete. Se respetan los acuerdos ya firmados."
          : "Our team prepares and mails dispute letters. DIY stays available for internal testing. New clients can only enroll in Complete. We honor existing signed agreements."}
      </p>
    </section>
  );
}

function readDemo(): DiyLaunchState {
  if (typeof document === "undefined") return DIY_LAUNCH_OFF;
  const raw = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${DIY_DEMO_COOKIE}=`))
    ?.slice(DIY_DEMO_COOKIE.length + 1);
  return parseDemoDiyCookie(raw);
}

function FutureDiyLaunch({ diyPlanApproved, by }: LaunchCardProps) {
  const { locale } = useStaffLocale();
  const l = locale;
  const router = useRouter();
  const demo = isDemoMode();
  const [state, setState] = useState<DiyLaunchState | null>(null);
  const [gate, setGate] = useState<DiyGate>({ agreementApproved: diyAgreementApproved(), planApproved: diyPlanApproved });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const load = useCallback(async () => {
    if (demo) {
      setState(readDemo());
      setGate({ agreementApproved: diyAgreementApproved(), planApproved: diyPlanApproved });
      return;
    }
    const res = await fetch("/api/staff/diy-launch", { cache: "no-store" }).catch(() => null);
    const body = res?.ok ? ((await res.json()) as DiyLaunchState & { gate: DiyGate }) : null;
    if (!body) {
      setState(DIY_LAUNCH_OFF);
      setError(l === "es" ? "No se pudo leer el interruptor: se trata como apagado." : "Could not read the switch: treated as off.");
      return;
    }
    setState({ offered: body.offered, last: body.last, history: body.history });
    setGate(body.gate);
  }, [demo, diyPlanApproved, l]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async (offered: boolean) => {
    setBusy(true);
    setError(null);
    if (demo) {
      const change = { offered, at: new Date().toISOString(), by: by || "Equipo" };
      document.cookie = `${DIY_DEMO_COOKIE}=${encodeDemoDiyCookie(change)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
      setState(readDemo());
    } else {
      const res = await fetch("/api/staff/diy-launch", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ offered }) }).catch(() => null);
      if (!res?.ok) setError(l === "es" ? "No se pudo guardar. No cambió nada." : "Could not save. Nothing was changed.");
      else await load();
    }
    setBusy(false);
    setConfirming(false);
    // The pages (and this console's badges) read the switch on the server: refresh them.
    router.refresh();
  };

  if (!state) return null;
  const on = state.offered;
  const missing = diyGateMissing(gate);
  const when = (iso: string) => new Date(iso).toLocaleString(l === "es" ? "es-MX" : "en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "America/Chicago" });

  return (
    <div className="card px-5 py-4" data-testid="diy-launch">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="min-w-0 text-[16px] font-semibold text-slate-900">{DIY_LAUNCH_TEXT.title[l]}</p>
        <Chip tone={on ? "bg-green-50 text-green-700" : "bg-slate-100 text-slate-700"}>
          <span data-testid="diy-launch-state">{on ? DIY_LAUNCH_TEXT.on[l] : DIY_LAUNCH_TEXT.off[l]}</span>
        </Chip>
      </div>
      <ul className="mt-2 space-y-1.5 text-[13.5px] leading-snug text-slate-700">
        <li className={on ? "text-slate-500" : "font-medium text-slate-900"}>{DIY_LAUNCH_TEXT.whatOff[l]}</li>
        <li className={on ? "font-medium text-slate-900" : "text-slate-500"}>{DIY_LAUNCH_TEXT.whatOn[l]}</li>
        <li className="text-slate-600">{DIY_LAUNCH_TEXT.always[l]}</li>
      </ul>

      <div className={`mt-3 rounded-2xl px-4 py-3 text-[13.5px] leading-snug ${on && missing.length > 0 ? "bg-amber-50 text-blue-900" : "bg-slate-50 text-slate-700"}`} data-testid="diy-launch-gate">
        <p className="font-semibold">{on && missing.length > 0 ? DIY_LAUNCH_TEXT.onButMissing[l] : DIY_LAUNCH_TEXT.gate[l]}</p>
        <ul className="mt-1.5 space-y-1">
          {(["agreement", "plan"] as const).map((k) => {
            const done = !missing.includes(k);
            return (
              <li key={k} className="flex gap-2" data-testid={`diy-gate-${k}`} data-done={done}>
                <span aria-hidden="true" className={done ? "text-green-700" : "text-slate-400"}>
                  {done ? "✓" : "○"}
                </span>
                <span className="min-w-0 break-words">{DIY_LAUNCH_TEXT.missing[k][l]}</span>
              </li>
            );
          })}
        </ul>
        {missing.length === 0 && <p className="mt-1.5 font-medium text-green-700">{DIY_LAUNCH_TEXT.ready[l]}</p>}
      </div>

      <p className="mt-3 text-[12.5px] text-slate-500" data-testid="diy-launch-last">
        {state.last ? DIY_LAUNCH_TEXT.changed[l](state.last.offered, state.last.by, when(state.last.at)) : DIY_LAUNCH_TEXT.never[l]}
      </p>
      {error && (
        <p role="alert" className="mt-2 text-[13px] text-red-700">
          {error}
        </p>
      )}

      {on ? (
        <button type="button" className={`${SECONDARY_BUTTON} mt-3`} disabled={busy} onClick={() => void save(false)} data-testid="diy-launch-off">
          {DIY_LAUNCH_TEXT.turnOff[l]}
        </button>
      ) : confirming ? (
        <div className="mt-3 rounded-2xl bg-blue-50 px-4 py-3">
          <p className="text-[13.5px] font-medium leading-snug text-blue-900">{DIY_LAUNCH_TEXT.confirmOn[l]}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={ROW_BUTTON} disabled={busy} onClick={() => void save(true)} data-testid="diy-launch-confirm">
              {DIY_LAUNCH_TEXT.turnOn[l]}
            </button>
            <button type="button" className={SECONDARY_BUTTON} onClick={() => setConfirming(false)}>
              {l === "es" ? "Cancelar" : "Cancel"}
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className={`${ROW_BUTTON} mt-3`} disabled={busy} onClick={() => setConfirming(true)} data-testid="diy-launch-on">
          {DIY_LAUNCH_TEXT.turnOn[l]}
        </button>
      )}
      {demo && <DemoNote className="mt-3">{DIY_LAUNCH_TEXT.demo[l]}</DemoNote>}
    </div>
  );
}
