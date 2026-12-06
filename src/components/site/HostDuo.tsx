"use client";

import { useEffect, useState } from "react";
import { AltiWaveLoop } from "@/components/Character";

// Mockup 1's hero picture: Alti (the real waving loop) and the host side by
// side, in proportion, with one glass bubble where they take turns talking.
// The bubble moves on by itself every few seconds; a tap shows the next line
// and stops the timer. Only Itzel's cut-out exists, so another host's class
// shows Alti alone.

const MASK = { WebkitMaskImage: "linear-gradient(to bottom,#000 74%,transparent 97%)", maskImage: "linear-gradient(to bottom,#000 74%,transparent 97%)" } as const;

export default function HostDuo({ lines, withItzel, itzelAlt, altiTag, hostTag, nextLabel }: { lines: ReadonlyArray<readonly [string, string]>; withItzel: boolean; itzelAlt: string; altiTag: string; hostTag: string; nextLabel: string }) {
  const [say, setSay] = useState(0);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (held || lines.length < 2 || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
    const id = setInterval(() => setSay((s) => (s + 1) % lines.length), 4200);
    return () => clearInterval(id);
  }, [held, lines.length]);
  const line = lines[say % lines.length]!;
  const hostTalking = withItzel && say === 1;

  return (
    <div className="relative mx-auto h-[500px] w-full max-w-[420px] shrink-0 sm:h-[620px] sm:max-w-[540px] lg:-mb-[50px] lg:h-[720px] lg:w-[680px] lg:max-w-none" data-testid="webinar-alti">
      <div aria-hidden="true" className="absolute inset-x-0 bottom-10 top-[60px]" style={{ background: "radial-gradient(closest-side,rgba(154,169,190,0.36),rgba(77,95,122,0.16) 55%,transparent 100%)" }} />
      <div aria-hidden="true" className="room-halo absolute left-[19%] top-10 aspect-square w-[65%] rounded-full" style={{ background: "radial-gradient(closest-side,rgba(244,200,98,0.2),transparent 70%)" }} />
      <div aria-hidden="true" className="absolute inset-x-2.5 bottom-[22px] h-[50px] rounded-[50%]" style={{ background: "radial-gradient(closest-side,rgba(239,181,55,0.32),transparent 75%)" }} />
      <div className={`absolute bottom-[30px] ${withItzel ? "left-0" : "left-1/2 -translate-x-1/2"}`} style={{ ...MASK, filter: "drop-shadow(0 24px 34px rgba(0,0,0,0.4))" }}>
        <AltiWaveLoop height={590} heightClassName="h-[340px] sm:h-[440px] lg:h-[590px]" priority decorative />
      </div>
      {withItzel && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src="/brand/team/itzel-cutout@1x.webp"
          srcSet="/brand/team/itzel-cutout@1x.webp 1x, /brand/team/itzel-cutout@2x.webp 2x"
          width={362}
          height={620}
          alt={itzelAlt}
          className="absolute bottom-[20px] right-0 h-[358px] w-auto sm:h-[462px] lg:h-[620px]"
          style={{ ...MASK, filter: "drop-shadow(0 0 1px rgba(255,255,255,0.35)) drop-shadow(0 24px 40px rgba(0,0,0,0.35))" }}
          draggable={false}
        />
      )}
      <button
        key={say}
        type="button"
        onClick={() => {
          setHeld(true);
          setSay((s) => (s + 1) % lines.length);
        }}
        aria-live="polite"
        aria-label={`${line[1]} · ${nextLabel}`}
        className={`room-pop absolute top-0 z-[2] max-w-[250px] cursor-pointer border border-white/20 px-4 py-3 text-left text-[15px] leading-[1.4] text-white shadow-[0_18px_40px_rgba(0,0,0,0.3)] backdrop-blur-[16px] ${hostTalking ? "right-[6%] rounded-[20px_20px_6px_20px] lg:left-[196px] lg:right-auto" : "left-[6%] rounded-[20px_20px_20px_6px] lg:left-24"}`}
        style={{ background: "rgba(18,33,58,0.62)" }}
      >
        <span className="mb-[3px] block text-[11px] font-semibold tracking-[0.08em] text-[#F4C862]">{line[0]}</span>
        {line[1]}
        {lines.length > 1 && (
          <span className="mt-2 flex gap-[5px]" aria-hidden="true">
            {lines.map((_, i) => (
              <span key={i} className="h-1.5 rounded-full transition-[width] duration-300" style={{ width: i === say ? 16 : 6, background: i === say ? "#EFB537" : "rgba(255,255,255,0.35)" }} />
            ))}
          </span>
        )}
      </button>
      <div className="absolute inset-x-0 bottom-0 flex justify-between pl-2 pr-2 lg:pl-10 lg:pr-[60px]">
        <span className="rounded-full border border-white/[0.16] bg-white/10 px-3.5 py-2 text-[13px] font-semibold backdrop-blur-[10px]">{altiTag}</span>
        {withItzel && <span className="rounded-full border border-white/[0.16] bg-white/10 px-3.5 py-2 text-[13px] font-semibold backdrop-blur-[10px]">{hostTag}</span>}
      </div>
    </div>
  );
}
