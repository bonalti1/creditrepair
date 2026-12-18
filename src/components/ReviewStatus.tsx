"use client";

import { humanHelpHref } from "@/lib/ux/humanHelp";
import { useLocale } from "@/lib/i18n";

export function ClientLoading() {
  const { locale } = useLocale();
  return (
    <main aria-busy="true" className="card space-y-4 p-5">
      <p role="status" className="text-sm font-medium text-slate-700">
        {locale === "es" ? "Cargando tus datos…" : "Loading your information…"}
      </p>
      <div aria-hidden="true" className="space-y-2 motion-safe:animate-pulse">
        <div className="h-4 w-2/3 rounded-full bg-slate-100" />
        <div className="h-4 w-full rounded-full bg-slate-100" />
        <div className="h-4 w-4/5 rounded-full bg-slate-100" />
      </div>
    </main>
  );
}

export function ReviewUnavailable() {
  const { locale } = useLocale();
  const es = locale === "es";
  const human = humanHelpHref(locale);
  return (
    <section role="alert" className="card p-5 text-slate-900">
      <p>{es ? "No pudimos cargar tu información. Vuelve a intentarlo antes de continuar." : "We couldn't load your information. Please retry before continuing."}</p>
      <button className="mt-2 min-h-11 font-semibold text-blue-700" onClick={() => window.location.reload()}>
        {es ? "Volver a intentar" : "Try again"}
      </button>
      {human && (
        <a href={human} target="_blank" rel="noopener noreferrer" className="ml-3 inline-flex min-h-11 items-center font-semibold text-blue-700">
          {es ? "Equipo por WhatsApp" : "Team on WhatsApp"}
        </a>
      )}
    </section>
  );
}

export function ReviewStatus({ saving, failed }: { saving: boolean; failed: boolean }) {
  const { locale } = useLocale();
  const es = locale === "es";
  return (
    <div role="status" className="text-sm font-medium text-slate-700">
      {saving ? (es ? "Guardando respuesta…" : "Saving your answer…") :
        failed ? (es ? "No pudimos confirmar que se guardó. Revisa tu conexión y vuelve a intentarlo." : "We couldn't confirm your save. Check your connection and try again.") : null}
    </div>
  );
}
