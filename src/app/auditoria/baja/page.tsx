import { BRAND } from "@/lib/brand";
import { inRequestLocale, requestLocale } from "@/lib/i18n/server";

// The unsubscribe link of a Lead Audit email, for a lead with no account
// (src/lib/audits/unsubscribe.ts). One tap records it (/api/audit) as an
// opt-out of their number, like BAJA; nothing is recorded just by opening the
// page. A client's audit email uses the clients' own link (/baja).

const COPY = {
  en: {
    title: "Stop messages",
    doneTitle: "Done",
    done: `We will no longer send you messages from ${BRAND.name}. You can still write to us any time, and a person on our team will answer.`,
    ask: `One tap stops the emails and WhatsApp messages from ${BRAND.name} about your credit report review.`,
    button: "Stop them",
    broken: "This link is not complete. Please use the link in the last email we sent you.",
  },
  es: {
    title: "Dejar de recibir mensajes",
    doneTitle: "Listo",
    done: `Ya no te enviaremos mensajes de ${BRAND.name}. Puedes seguir escribiéndonos cuando quieras y una persona del equipo te responde.`,
    ask: `Con un toque dejas de recibir los correos y mensajes de WhatsApp de ${BRAND.name} sobre la revisión de tu reporte de crédito.`,
    button: "Dejar de recibirlos",
    broken: "Este enlace no está completo. Usa el enlace del último correo que te enviamos.",
  },
} as const;

export async function generateMetadata() {
  return { title: `${await inRequestLocale({ en: COPY.en.title, es: COPY.es.title })} · ${BRAND.name}`, robots: { index: false, follow: false } };
}

export default async function AuditBaja({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const params = await searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? "";
  const done = one(params.hecho) === "1";
  const l = one(params.l);
  const t = one(params.t);
  const c = COPY[(await requestLocale()).locale];
  return (
    <main className="mx-auto max-w-md px-4 py-16">
      <h1 className="font-display text-[26px] font-bold text-blue-900">{done ? c.doneTitle : c.title}</h1>
      {done ? (
        <p className="mt-3 text-[16px] leading-relaxed text-slate-700">{c.done}</p>
      ) : l && t ? (
        <form method="post" action="/api/audit" className="mt-4">
          <p className="text-[16px] leading-relaxed text-slate-700">{c.ask}</p>
          <input type="hidden" name="l" value={l} />
          <input type="hidden" name="t" value={t} />
          <button type="submit" className="pressable mt-5 inline-flex h-12 items-center justify-center rounded-full bg-amber-400 px-6 text-[16px] font-semibold text-blue-900 hover:bg-amber-500">
            {c.button}
          </button>
        </form>
      ) : (
        <p className="mt-3 text-[16px] leading-relaxed text-slate-700">{c.broken}</p>
      )}
    </main>
  );
}
