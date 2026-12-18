"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLocale } from "@/lib/i18n";
import Icon, { type IconName } from "@/components/Icon";
import LocaleToggle from "@/components/LocaleToggle";
import Logo from "@/components/Logo";
import { aiByline, BRAND } from "@/lib/brand";
import { isDemoMode } from "@/lib/supabase/config";
import WhatsHappening from "@/components/case/WhatsHappening";

type Destination = { href: string; label: string; icon: IconName; children?: string[] };

export default function AppNav() {
  const pathname = usePathname();
  const { d, locale } = useLocale();
  const es = locale === "es";
  const nav: Destination[] = [
    { href: "/dashboard", label: d.nav.home, icon: "home" },
    { href: "/audit", label: es ? "Mi crédito" : "My Credit", icon: "chart", children: ["/items"] },
    { href: "/caso", label: es ? "Mi caso" : "My Case", icon: "clipboard", children: ["/attack", "/rounds", "/acuerdo", "/pagos", "/confirmar-direccion", "/documentos"] },
    { href: "/construir", label: es ? "Metas" : "Goals", icon: "sparkle", children: ["/goal", "/aprende"] },
    { href: "/mas", label: d.nav.more, icon: "grid" },
  ];
  const links = nav.map(({ href, icon, label, children = [] }) => {
    const active = [href, ...children].some((p) => pathname === p || pathname.startsWith(p + "/"));
    return (
      <Link
        key={href}
        href={href}
        aria-current={active ? (pathname === href ? "page" : "location") : undefined}
        className={`pressable flex min-h-11 flex-1 flex-col items-center justify-center gap-1 py-2 text-center text-[11px] leading-tight lg:flex-none lg:flex-row lg:gap-1.5 lg:rounded-full lg:px-2 lg:text-sm xl:px-3 ${
          active ? "bg-blue-50 font-semibold text-blue-700" : "font-medium text-slate-600 hover:bg-slate-100"
        }`}
      >
        <Icon name={icon} size={22} strokeWidth={active ? 2.1 : 1.75} className="lg:hidden xl:block xl:size-[17px]" />
        {label}
      </Link>
    );
  });

  return (
    <>
      <header className="sticky top-0 z-30 border-b hairline bg-white/95 backdrop-blur-xl print:hidden">
        <div className="@container mx-auto flex h-14 max-w-6xl items-center justify-between gap-1 px-2 sm:px-5">
          <Link href="/dashboard" aria-label={BRAND.name} className="flex h-11 min-w-11 items-center justify-center">
            <Logo size={23} priority className="hidden @[345px]:block" />
            <Logo size={24} variant="check" className="@[345px]:hidden" />
          </Link>
          <nav aria-label={es ? "Principal" : "Main"} className="hidden items-center lg:flex">{links}</nav>
          <div className="flex items-center gap-1 @[430px]:gap-2">
            {isDemoMode() && (
              <span className="rounded-full bg-slate-100 px-1 py-1 text-[11px] font-semibold text-slate-600 @[345px]:px-2">
                {d.nav.demo}
              </span>
            )}
            <Link
              href="/asistente"
              aria-label={aiByline(locale)}
              aria-current={pathname === "/asistente" ? "page" : undefined}
              className="pressable flex h-11 items-center gap-1 rounded-full bg-blue-700 px-2.5 text-sm font-semibold text-white hover:bg-blue-900"
            >
              <Icon name="chat" size={16} className="hidden @[390px]:block" />
              {BRAND.assistant}
              <span className="text-[11px] text-blue-100">{es ? "IA" : "AI"}</span>
            </Link>
            <WhatsHappening />
            <div className="[&>button]:px-1.5 [&_svg]:hidden @[390px]:[&>button]:px-3 @[390px]:[&_svg]:block">
              <LocaleToggle />
            </div>
          </div>
        </div>
      </header>
      <nav
        aria-label={es ? "Principal" : "Main"}
        className="fixed inset-x-0 bottom-0 z-30 border-t hairline bg-white/95 backdrop-blur-xl lg:hidden print:hidden"
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        <div className="mx-auto flex max-w-xl">{links}</div>
      </nav>
    </>
  );
}
