"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Icon from "@/components/Icon";
import { useTx } from "@/lib/staff/i18n/StaffLocale";

// A dialog over the console, in the Ads drawer's look (ads/AdDrawer.tsx): a
// sheet from the bottom on a phone, a centred panel from a tablet up. Escape
// or the backdrop closes it, and focus goes back where it was.

export default function StaffDialog({ title, onClose, children, testId, wide = false }: { title: string; onClose: () => void; children: React.ReactNode; testId?: string; wide?: boolean }) {
  const t = useTx();
  const panel = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  // The latest onClose, so a parent's new function on each render does not move the focus again.
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    setMounted(true);
    const opener = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close.current();
    };
    window.addEventListener("keydown", onKey);
    requestAnimationFrame(() => panel.current?.focus());
    return () => {
      window.removeEventListener("keydown", onKey);
      opener?.focus?.();
    };
  }, []);

  if (!mounted) return null;
  return createPortal(
    <div className="console console-fade fixed inset-0 z-50 flex items-end justify-center bg-blue-900/30 print:hidden md:items-center md:p-6" onClick={onClose} role="presentation">
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="staff-dialog-title"
        onClick={(e) => e.stopPropagation()}
        className={`flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-[20px] bg-slate-50 outline-none md:rounded-[16px] ${wide ? "md:max-w-3xl" : "md:max-w-xl"}`}
        style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
        data-testid={testId}
      >
        <div className="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-slate-300 md:hidden" />
        <div className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 md:px-5">
          <p id="staff-dialog-title" className="min-w-0 flex-1 text-[17px] font-semibold leading-snug text-slate-900">
            {title}
          </p>
          <button type="button" onClick={onClose} className="pressable inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100" aria-label={t("Cerrar", "Close")} data-testid="dialog-close">
            <Icon name="close" size={20} />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
