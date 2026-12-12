"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { DailyCall, DailyParticipant } from "@daily-co/daily-js";

// The class's video in the browser (docs/WEBINAR-STEP3.md), for both the
// viewer's screen (LiveClass) and the team's studio (ClassStudio). Our own
// layout and branding, not Daily's: a "call object" gives us the tracks and
// we draw them. The library loads only when someone joins, so the rest of
// the page never waits for it.

export type SendKind = "video" | "audio" | "screenVideo" | "screenAudio";

export interface VideoPerson {
  sessionId: string;
  /** The id the server put in their pass: a room entry or a teammate. Never a phone. */
  userId: string;
  name: string;
  local: boolean;
  /** A teammate (their pass lets them move people). */
  team: boolean;
  video: MediaStreamTrack | null;
  audio: MediaStreamTrack | null;
  /** Their mic is sending (also for yourself, whose own audio is never played back). */
  micOn: boolean;
  screen: MediaStreamTrack | null;
  screenAudio: MediaStreamTrack | null;
  /** What they may send right now. */
  canSend: SendKind[];
}

export type VideoStatus = "idle" | "joining" | "joined" | "left" | "error";

function playable(p: DailyParticipant, kind: "video" | "audio" | "screenVideo" | "screenAudio"): MediaStreamTrack | null {
  const t = p.tracks?.[kind];
  return t && t.state === "playable" && t.persistentTrack ? t.persistentTrack : null;
}

function asList<T extends string>(v: Set<T> | boolean | undefined, all: readonly T[]): T[] {
  if (v === true) return [...all];
  if (!v) return [];
  return [...v];
}

const SEND_KINDS: readonly SendKind[] = ["video", "audio", "screenVideo", "screenAudio"];

export function toPerson(p: DailyParticipant): VideoPerson {
  const admin = asList(p.permissions?.canAdmin as Set<"participants" | "streaming" | "transcription"> | boolean | undefined, ["participants", "streaming", "transcription"]);
  return {
    sessionId: p.session_id,
    userId: p.user_id,
    name: p.user_name || "",
    local: p.local,
    team: p.owner || admin.includes("participants"),
    video: playable(p, "video"),
    audio: p.local ? null : playable(p, "audio"),
    micOn: playable(p, "audio") !== null,
    screen: playable(p, "screenVideo"),
    screenAudio: p.local ? null : playable(p, "screenAudio"),
    canSend: asList(p.permissions?.canSend as Set<SendKind> | boolean | undefined, SEND_KINDS).filter((k): k is SendKind => SEND_KINDS.includes(k)),
  };
}

export interface Pass {
  url: string;
  token: string;
}

export function useClassVideo() {
  const callRef = useRef<DailyCall | null>(null);
  const [status, setStatus] = useState<VideoStatus>("idle");
  const [people, setPeople] = useState<VideoPerson[]>([]);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    const c = callRef.current;
    if (!c) return;
    setPeople(Object.values(c.participants()).map(toPerson));
  }, []);

  const join = useCallback(
    async (pass: Pass, opts: { camera: boolean; mic: boolean }) => {
      if (callRef.current) return;
      setStatus("joining");
      setError(null);
      try {
        const Daily = (await import("@daily-co/daily-js")).default;
        const c = Daily.createCallObject({ subscribeToTracksAutomatically: true });
        callRef.current = c;
        const on = () => refresh();
        for (const e of ["participant-joined", "participant-updated", "participant-left", "track-started", "track-stopped"] as const) c.on(e, on);
        c.on("recording-started", () => setRecording(true));
        c.on("recording-stopped", () => setRecording(false));
        c.on("left-meeting", () => {
          setStatus("left");
          setPeople([]);
        });
        c.on("error", (ev) => {
          setError(String(ev?.errorMsg ?? "error"));
          setStatus("error");
        });
        await c.join({ url: pass.url, token: pass.token, startVideoOff: !opts.camera, startAudioOff: !opts.mic });
        setStatus("joined");
        refresh();
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setStatus("error");
        const c = callRef.current;
        callRef.current = null;
        await c?.destroy().catch(() => {});
      }
    },
    [refresh],
  );

  const leave = useCallback(async () => {
    const c = callRef.current;
    callRef.current = null;
    if (!c) return;
    await c.leave().catch(() => {});
    await c.destroy().catch(() => {});
    setStatus("left");
    setPeople([]);
  }, []);

  useEffect(
    () => () => {
      const c = callRef.current;
      callRef.current = null;
      if (c) void c.destroy().catch(() => {});
    },
    [],
  );

  const me = people.find((p) => p.local) ?? null;
  const controls = {
    camera: (on: boolean) => callRef.current?.setLocalVideo(on),
    mic: (on: boolean) => callRef.current?.setLocalAudio(on),
    share: (on: boolean) => (on ? callRef.current?.startScreenShare() : callRef.current?.stopScreenShare()),
    /** A teammate changes what someone may send (the stage). false = watch only, and their camera and mic go off. */
    allow: (sessionId: string, kinds: SendKind[] | false) =>
      callRef.current?.updateParticipant(sessionId, kinds === false ? { updatePermissions: { canSend: false }, setAudio: false, setVideo: false } : { updatePermissions: { canSend: kinds } }),
    mute: (sessionId: string) => callRef.current?.updateParticipant(sessionId, { setAudio: false }),
  };
  return {
    status,
    error,
    people,
    me,
    recording,
    camOn: Boolean(me?.video),
    micOn: Boolean(me?.micOn),
    sharing: Boolean(me?.screen),
    join,
    leave,
    ...controls,
  };
}

/** The stage's main picture: a shared screen first, else the first teammate on camera. */
export function mainPicture(people: readonly VideoPerson[]): { person: VideoPerson; track: MediaStreamTrack; kind: "screen" | "camera" } | null {
  const sharing = people.find((p) => p.screen);
  if (sharing) return { person: sharing, track: sharing.screen!, kind: "screen" };
  const team = people.find((p) => p.team && p.video);
  if (team) return { person: team, track: team.video!, kind: "camera" };
  return null;
}

/** Who should be allowed to send, from the class's stage (entry ids on stage): guests camera and mic, everyone else from the audience nothing. */
export function stageChanges(people: readonly VideoPerson[], onStage: ReadonlySet<string>): Array<{ sessionId: string; kinds: SendKind[] | false }> {
  const out: Array<{ sessionId: string; kinds: SendKind[] | false }> = [];
  for (const p of people) {
    if (p.local || p.team) continue;
    const wanted = onStage.has(p.userId);
    const has = p.canSend.includes("video") || p.canSend.includes("audio");
    if (wanted && !has) out.push({ sessionId: p.sessionId, kinds: ["video", "audio"] });
    if (!wanted && p.canSend.length > 0) out.push({ sessionId: p.sessionId, kinds: false });
  }
  return out;
}
