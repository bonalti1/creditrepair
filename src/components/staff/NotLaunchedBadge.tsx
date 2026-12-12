"use client";

import { useDiyOffered } from "@/components/service/DiyOfferProvider";
import { NOT_LAUNCHED_BADGE } from "@/lib/service/diyLaunch";
import { useStaffLocale } from "@/lib/staff/i18n/StaffLocale";

// «Not launched · hidden from clients», beside Credalti DIY wherever the
// console offers or configures it, while the switch on /equipo/planes is off
// (src/lib/service/diyLaunch.ts). Nothing once DIY is offered to the public.
// The team keeps using DIY either way; this only says clients can't see it.

export default function NotLaunchedBadge({ className = "" }: { className?: string }) {
  const offered = useDiyOffered();
  const { locale } = useStaffLocale();
  if (offered) return null;
  return (
    <span
      data-testid="diy-not-launched"
      className={`inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 align-middle text-[11.5px] font-semibold leading-tight text-slate-600 ring-1 ring-slate-200 ${className}`}
    >
      {NOT_LAUNCHED_BADGE[locale]}
    </span>
  );
}
