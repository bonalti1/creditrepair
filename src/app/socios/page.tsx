import Link from "next/link";
import Icon, { type IconName } from "@/components/Icon";
import SociosContent from "@/components/partners/SociosContent";
import SiteShell from "@/components/site/SiteShell";
import { CheckList, Container, PageHero } from "@/components/site/ui";
import { requestLocale } from "@/lib/i18n/server";
import { kitFeesLine } from "@/lib/partners/portal";
import { commissionsEnabled } from "@/lib/partners/sharingServer";
import { SITE_COPY } from "@/lib/site/copy";
import { siteMetadata } from "@/lib/site/seo";
import { getAdminClient } from "@/lib/supabase/admin";

// /socios: the website's page for realtors, loan officers, tax preparers, car
// dealers, attorneys and anyone else who refers people, above the existing application (SociosContent). It describes the
// consent-based progress sharing (src/lib/partners/sharing.ts) and reads the
// "Comisiones a socios" switch (src/lib/partners/program.ts) on the server:
// while it is off, or without a database (the demo), the page says the
// program pays no referral fees.

export async function generateMetadata() {
  return siteMetadata("partners", (await requestLocale()).locale);
}

async function feesOn(): Promise<boolean> {
  const db = getAdminClient();
  if (!db) return false;
  try {
    return await commissionsEnabled(db);
  } catch {
    return false;
  }
}

const WHO_ICONS: IconName[] = ["home", "calc", "doc", "search", "book", "team"];

export default async function Socios() {
  const { locale } = await requestLocale();
  const p = SITE_COPY[locale].partners;
  const fees = await feesOn();
  const es = locale === "es";
  const referral = es
    ? {
        portal: "Abrir mi portal de socio",
        title: "Cómo hacer una presentación privada",
        example: "Un ejemplo para pedir permiso",
        quote: "¿Te gustaría que te enviara un enlace para hablar con Credalti en español o inglés? Tú puedes registrarte directamente y guardar tus documentos en privado.",
        steps: [
          "Pide permiso antes de enviar el enlace. Explica si recibirás una comisión.",
          "Cuando se apruebe tu solicitud, abre tu portal para obtener tu enlace público, código QR y mensajes en ambos idiomas.",
          "Tu cliente se registra directamente. Puedes ver el estado de la referencia. Para seguir su avance, necesitas su permiso.",
        ],
        settings: "Ya soy cliente y quiero revisar o quitar permisos",
      }
    : {
        portal: "Open my partner portal",
        title: "How to make a private introduction",
        example: "A way to ask permission",
        quote: "Would you like a link to speak with Credalti in English or Spanish? You can sign up directly and keep your documents private.",
        steps: [
          "Ask before sending a link. Explain whether you’ll receive a commission.",
          "Once approved, open your portal for a public referral link, QR code and messages in both languages.",
          "Your client signs up directly. You can see the referral status. Following case progress requires their permission.",
        ],
        settings: "I’m a client and want to review or stop sharing",
      };

  return (
    <SiteShell>
      <main>
        <PageHero eyebrow={p.eyebrow} title={p.title} lead={p.lead}>
          <div className="mt-8 flex flex-wrap items-center gap-3">
            <a href="#solicitud" className="pressable inline-flex min-h-14 items-center justify-center rounded-full bg-amber-400 px-8 py-3 text-[17px] font-semibold text-blue-900 hover:bg-amber-500">
              {p.cta}
            </a>
            <Link href="/socios/portal" className="inline-flex min-h-14 items-center rounded-full border border-white/40 px-6 py-3 text-[16px] font-semibold hover:bg-white/10">
              {referral.portal}
            </Link>
          </div>
        </PageHero>

        <section aria-labelledby="referral-guide" className="pt-12 sm:pt-16">
          <Container className="grid items-center gap-6 lg:grid-cols-[1.2fr_1fr] lg:gap-12">
            <div>
              <h2 id="referral-guide" className="font-display text-[26px] font-bold leading-tight text-blue-900 sm:text-[30px]">{referral.title}</h2>
              <ol className="mt-5 space-y-4">
                {referral.steps.map((text, i) => (
                  <li key={text} className="flex items-start gap-3 text-[16px] leading-relaxed text-slate-700">
                    <span aria-hidden="true" className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-blue-900 text-[14px] font-semibold text-white">{i + 1}</span>
                    {text}
                  </li>
                ))}
              </ol>
            </div>
            <div className="rounded-3xl bg-blue-50 p-6 sm:p-8">
              <p className="text-[13px] font-semibold uppercase tracking-wide text-blue-700">{referral.example}</p>
              <blockquote className="mt-3 text-[19px] font-medium leading-relaxed text-blue-900">“{referral.quote} {kitFeesLine(locale, fees)}”</blockquote>
            </div>
          </Container>
        </section>

        <section aria-label={p.eyebrow} className="py-12 sm:py-16">
          <Container className="grid gap-4 md:grid-cols-3">
            {p.who.map((w, i) => (
              <div key={w.title} className="card p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-blue-700">
                  <Icon name={WHO_ICONS[i] ?? "team"} size={22} />
                </span>
                <h2 className="mt-4 text-[18px] font-semibold text-blue-900">{w.title}</h2>
                <p className="mt-1.5 text-[15px] leading-relaxed text-slate-600">{w.body}</p>
              </div>
            ))}
          </Container>
        </section>

        <section aria-labelledby="sharing" className="pb-4">
          <Container>
            <div className="grid gap-6 rounded-3xl bg-blue-900 p-7 text-white sm:p-10 lg:grid-cols-[1fr_1.3fr] lg:gap-12">
              <div>
                <h2 id="sharing" className="font-display text-[26px] font-bold leading-tight sm:text-[30px]">{p.sharingTitle}</h2>
                <p className="mt-4 rounded-2xl bg-white/10 px-4 py-3 text-[15px] leading-relaxed text-blue-50" data-testid="partner-fees">
                  {fees ? p.feesOn : p.feesOff}
                </p>
              </div>
              <div>
                <CheckList items={p.sharing} onNavy />
                <Link href="/mas/compartir" className="mt-4 inline-flex min-h-11 items-center text-[15px] font-semibold underline underline-offset-4">{referral.settings}</Link>
              </div>
            </div>
          </Container>
        </section>

        <SociosContent />
      </main>
    </SiteShell>
  );
}
