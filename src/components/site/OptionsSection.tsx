import OptionComparison from "@/components/service/OptionComparison";
import { Container, Lead, SectionTitle } from "@/components/site/ui";
import { monitoringNote, optionPrices } from "@/lib/site/plans";
import { offeredOptions } from "@/lib/service/diyLaunch";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { COMPLETE_SECTION_TEXT, OPTIONS_SECTION_TEXT, type ServiceOption } from "@/lib/service/options";

// The options on the website (/precios and /como-funciona). While Credalti DIY
// is not offered to the public (the switch on /equipo/planes, read per
// request), Credalti Complete alone: one card, its price and "Start with
// Credalti Complete". Once DIY is launched, the side-by-side comparison with
// each option's offered plan price (or "Price set by the team"), and "Start
// with …" into the signup chat with that option chosen.

const startHref: Record<ServiceOption, string> = { full_service: "/registro?o=complete", diy: "/registro?o=diy" };

export default async function OptionsSection({ locale, id = "opciones", diy }: { locale: "en" | "es"; id?: string; diy?: boolean }) {
  const [prices, offered] = await Promise.all([optionPrices(locale), diy ?? diyOffered()]);
  const t = offered ? OPTIONS_SECTION_TEXT[locale] : COMPLETE_SECTION_TEXT[locale];
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="py-14 sm:py-20">
      <Container>
        <SectionTitle id={`${id}-title`}>{t.title}</SectionTitle>
        <Lead className="mt-3">{t.lead}</Lead>
        <div className="mt-8">
          <OptionComparison
            locale={locale}
            prices={offered ? prices : { full_service: prices.full_service, diy: null }}
            monitoring={monitoringNote(locale)}
            startHref={offered ? startHref : { full_service: startHref.full_service, diy: startHref.full_service }}
            options={offeredOptions(offered)}
          />
        </div>
      </Container>
    </section>
  );
}
