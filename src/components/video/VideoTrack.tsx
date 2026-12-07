"use client";

import { useEffect, useRef } from "react";

// One video track drawn in a <video>, and one audio track played in an
// <audio>. The tracks come from useClassVideo; nothing here talks to Daily.

export function VideoTrack({ track, mirror = false, fit = "cover", className = "", label }: { track: MediaStreamTrack | null; mirror?: boolean; fit?: "cover" | "contain"; className?: string; label?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = track ? new MediaStream([track]) : null;
    if (track) void el.play().catch(() => {});
  }, [track]);
  return (
    <video
      ref={ref}
      autoPlay
      playsInline
      muted
      aria-label={label}
      className={`${className} ${fit === "cover" ? "object-cover" : "object-contain"}`}
      style={mirror ? { transform: "scaleX(-1)" } : undefined}
    />
  );
}

export function AudioTrack({ track }: { track: MediaStreamTrack | null }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.srcObject = track ? new MediaStream([track]) : null;
    if (track) void el.play().catch(() => {});
  }, [track]);
  return <audio ref={ref} autoPlay />;
}
