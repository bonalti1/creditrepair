import type { Metadata, Viewport } from "next";
import { Inter, Poppins } from "next/font/google";
import "./globals.css";
import { APP_ICONS, BRAND } from "@/lib/brand";
import { TEXT_SIZE_SCRIPT } from "@/lib/ux/textSizeCore";
import { documentLang, inRequestLocale } from "@/lib/i18n/server";
import { siteUrl } from "@/lib/site/routes";
import AttributionCapture from "@/components/AttributionCapture";
import DiyOfferProvider from "@/components/service/DiyOfferProvider";
import { diyOffered } from "@/lib/service/diyLaunchServer";

// The brand kit's typefaces (brand/typography/TYPOGRAPHY.md, confirmed by the
// owner): Inter for body and interface text, Poppins for headings and display
// (`font-display`). next/font downloads both at build time and serves them from
// this site, so no visitor's browser asks Google for anything. latin-ext covers
// Spanish accents, ñ, ¿ and ¡. Only these weights exist: a heavier class would
// make the browser fake a bold, so the tests keep 800/900 out of src/. Neither
// font is ever used to imitate the logo, which is a file
// (src/components/Logo.tsx). See docs/BRAND.md, "Typography".
const inter = Inter({
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500", "600"],
  display: "swap",
  variable: "--font-inter",
});
const poppins = Poppins({
  subsets: ["latin", "latin-ext"],
  weight: ["600", "700"],
  display: "swap",
  variable: "--font-poppins",
});

// Icons come from Next's file conventions in this folder: favicon.ico,
// icon.svg and apple-icon.png (the brand kit's favicon set, unchanged), and
// manifest.ts. Nothing to list here.
// metadataBase: the site's public origin (src/lib/site/routes.ts), so the
// Open Graph image (opengraph-image.tsx) and the canonical links are absolute.
export async function generateMetadata(): Promise<Metadata> {
  const text = await inRequestLocale({
    en: {
      title: BRAND.title,
      description:
        "Credit services in English and Spanish. You tell us what is wrong on your report; our team prepares and mails the letters for you. Results vary.",
    },
    es: {
      title: BRAND.titleEs,
      description:
        "Servicio de crédito en inglés y en español. Tú nos dices qué está mal en tu reporte; nuestro equipo prepara y envía las cartas por ti. Los resultados varían.",
    },
  });
  return { ...text, metadataBase: new URL(siteUrl()) };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  // The brand navy, as in the kit's favicon set and the manifest.
  themeColor: APP_ICONS.themeColor,
};

// The page's language is decided per request (src/lib/i18n/server.ts): the
// visitor's saved choice, else their browser's language, else English. The
// staff console stays Spanish.
export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const [lang, offered] = await Promise.all([documentLang(), diyOffered()]);
  return (
    // suppressHydrationWarning: the "Letra grande" script below may set data-text-size before React loads.
    <html lang={lang} className={`${inter.variable} ${poppins.variable}`} suppressHydrationWarning>
      <head>
        {/* "Letra grande" (src/lib/ux/textSize.ts): applied before the first paint, so nothing jumps. */}
        <script dangerouslySetInnerHTML={{ __html: TEXT_SIZE_SCRIPT }} />
      </head>
      <body className="font-sans">
        {/* Whether Credalti DIY is offered to the public (the switch on /equipo/planes, read per request). */}
        <DiyOfferProvider offered={offered}>{children}</DiyOfferProvider>
        {/* An ad link's marketing tags, kept so the signup can credit the lead to its ad (src/lib/ads/capture.ts). */}
        <AttributionCapture />
      </body>
    </html>
  );
}
