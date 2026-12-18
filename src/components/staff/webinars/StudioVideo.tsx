"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTx } from "@/lib/staff/i18n/StaffLocale";
import type { HandRow } from "@/lib/webinars/room/classRoom";
import { mainPicture, stageChanges, useClassVideo } from "@/components/video/useClassVideo";
import { AudioTrack, VideoTrack } from "@/components/video/VideoTrack";

// The studio's video (docs/WEBINAR-STEP3.md): the teammate joins the class's
// Daily room with camera and mic, can share their screen (the slides), sees
// what every viewer sees, the guests on stage (with a mute button), and the
// recording. While a teammate is in the room, their screen keeps the room's
// permissions in step with the class: whoever the team brought on stage may
// send camera and mic; everyone else from the audience sends nothing.
//
// On the demo (no database) the same panel runs on the demo's live room
// (src/lib/webinars/demoVideo.ts) for whoever types the host code; without
// it, or when the demo's video isn't set up, it shows the sample.

const BTN = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full border border-white/20 px-3.5 text-[13.5px] font-medium text-white hover:bg-white/10 disabled:opacity-50";
const BTN_ON = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-white px-3.5 text-[13.5px] font-semibold text-blue-950 disabled:opacity-50";
const GOLD = "inline-flex min-h-10 items-center justify-center gap-1.5 rounded-full bg-amber-400 px-4 text-[13.5px] font-semibold text-blue-950 hover:bg-amber-300 disabled:opacity-50";

type Setup = { configured: false } | { configured: true; url?: string; token?: string; error?: string };
const DEMO_API = "/api/webinars/demo-video";
const CODE_KEY = "credalti-demo-host-code";

type Recording = { id: string; startedAt: string | null; minutes: number | null; status: string };

export default function StudioVideo({ webinarId, demo, hands, recordingWanted, live }: { webinarId: string; demo: boolean; hands: HandRow[]; recordingWanted: boolean; live: boolean }) {
  const t = useTx();
  const video = useClassVideo();
  const [setup, setSetup] = useState<Setup | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [recordings, setRecordings] = useState<Recording[] | null>(null);
  const base = `/api/staff/webinars/${webinarId}/class/video`;

  // The demo's live room: is it set up, and the host code typed on this tab.
  const [demoReady, setDemoReady] = useState(false);
  const [code, setCode] = useState("");
  useEffect(() => {
    if (!demo) return;
    setCode(window.sessionStorage.getItem(CODE_KEY) ?? "");
    void fetch(DEMO_API, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { ready?: boolean } | null) => setDemoReady(Boolean(d?.ready)))
      .catch(() => null);
  }, [demo]);
  const demoPost = useCallback(
    (payload: Record<string, unknown>) =>
      fetch(DEMO_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: window.sessionStorage.getItem(CODE_KEY) ?? "", ...payload }), cache: "no-store" }).catch(() => null),
    [],
  );

  const join = async () => {
    setNote(null);
    let data: Setup | null;
    if (demo) {
      window.sessionStorage.setItem(CODE_KEY, code.trim());
      const res = await demoPost({ action: "pass", name: t("Anfitriona", "Host") });
      if (res?.status === 403) {
        setNote(t("Ese código de anfitrión no es correcto.", "That host code isn't right."));
        return;
      }
      const pass = res?.ok ? ((await res.json().catch(() => null)) as { url?: string; token?: string } | null) : null;
      data = { configured: true, url: pass?.url, token: pass?.token };
    } else {
      const res = await fetch(base, { cache: "no-store" }).catch(() => null);
      data = res ? ((await res.json().catch(() => null)) as Setup | null) : null;
    }
    setSetup(data);
    if (!data || typeof data.configured !== "boolean") {
      setNote(t("No se pudo verificar el acceso al video. Intenta otra vez.", "Could not verify video access. Please retry."));
      return;
    }
    if (!data.configured) return;
    if (!data.url || !data.token) {
      setNote(t("Daily no dio acceso. Revisa la clave DAILY_API_KEY e intenta otra vez.", "Daily didn't give a pass. Check the DAILY_API_KEY and try again."));
      return;
    }
    if (video.status === "error" || video.status === "left") await video.leave();
    await video.join({ url: data.url, token: data.token }, { camera: true, mic: true });
  };

  // Joined: make the recording match the class (Daily records only while someone is in the room).
  const synced = useRef<string>("");
  useEffect(() => {
    const key = `${video.status}:${recordingWanted}:${live}`;
    if (video.status !== "joined" || synced.current === key) return;
    synced.current = key;
    if (demo) void demoPost({ action: "record", on: recordingWanted && live });
    else void fetch(base, { method: "POST" }).catch(() => null);
  }, [demo, video.status, recordingWanted, live, base, demoPost]);

  // The stage: who may send, from the class's raised hands.
  const onStage = useMemo(() => new Set(hands.filter((h) => h.state === "on_stage").map((h) => h.entryId)), [hands]);
  const { people, allow, status } = video;
  useEffect(() => {
    if (status !== "joined") return;
    for (const change of stageChanges(people, onStage)) allow(change.sessionId, change.kinds);
  }, [people, onStage, allow, status]);

  const loadRecordings = useCallback(async () => {
    const res = demo ? await demoPost({ action: "recordings" }) : await fetch(`${base}?recordings=1`, { cache: "no-store" }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { recordings?: Recording[] } | null) : null;
    setRecordings(data?.recordings ?? []);
  }, [base, demo, demoPost]);
  const download = async (id: string) => {
    const res = demo ? await demoPost({ action: "download", id }) : await fetch(`${base}?download=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { url?: string } | null) : null;
    if (data?.url) window.open(data.url, "_blank", "noopener,noreferrer");
    else setNote(t("Esa grabación todavía no está lista.", "That recording isn't ready yet."));
  };

  const picture = mainPicture(video.people);
  const guests = video.people.filter((p) => !p.team && !p.local && (p.canSend.length > 0 || p.video));
  const joined = video.status === "joined";

  if (demo && !demoReady)
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4" data-testid="studio-video">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{t("Tu cámara", "Your camera")}</p>
        <div className="relative mt-2 aspect-video overflow-hidden rounded-xl bg-[#12213A]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/team/itzel-live@1x.webp" alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: "47% 25%" }} />
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/logo/credalti-logo-white.svg" alt="" className="absolute bottom-2 right-2 h-4 opacity-80" />
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          <span className={BTN_ON}>{t("Micrófono", "Mic")}</span>
          <span className={BTN_ON}>{t("Cámara", "Camera")}</span>
          <span className={BTN}>{t("Compartir pantalla", "Share screen")}</span>
        </div>
        <p className="mt-2 text-[12px] text-slate-400">{t("Muestra: para video real en la demo, configura DAILY_API_KEY y DEMO_VIDEO_CODE (docs/WEBINAR-STEP3.md).", "Sample: for real video on the demo, set DAILY_API_KEY and DEMO_VIDEO_CODE (docs/WEBINAR-STEP3.md).")}</p>
      </div>
    );

  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-4" data-testid="studio-video">
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{t("Video de la clase", "Class video")}</p>
        {video.recording && <span className="rounded bg-red-500/90 px-1.5 text-[11px] font-semibold">REC</span>}
        <button type="button" className="ml-auto min-h-8 rounded-full px-2 text-[12px] text-slate-300 hover:bg-white/10" onClick={() => void loadRecordings()} data-testid="studio-recordings">
          {t("Grabaciones", "Recordings")}
        </button>
      </div>

      {setup && !setup.configured && (
        <p className="mt-2 rounded-xl bg-white/5 px-3 py-2 text-[13px] text-slate-300">{t("El video no está configurado (falta DAILY_API_KEY). Configúralo antes de empezar la clase.", "The video isn't set up (DAILY_API_KEY is missing). Configure it before starting the class.")}</p>
      )}
      {(note || video.error) && <p className="mt-2 rounded-xl bg-red-500/15 px-3 py-2 text-[13px] text-red-200" role="alert">{note ?? video.error}</p>}

      {!joined ? (
        <div className="mt-2 flex flex-wrap items-center gap-3">
          {demo && (
            <label className="flex items-center gap-2 text-[12.5px] text-slate-300">
              {t("Código de anfitrión", "Host code")}
              <input type="password" autoComplete="off" value={code} onChange={(e) => setCode(e.target.value)} className="min-h-10 w-40 rounded-full border border-white/20 bg-white/5 px-3 text-[13.5px] text-white" data-testid="studio-host-code" />
            </label>
          )}
          <button type="button" className={GOLD} disabled={video.status === "joining" || (demo && code.trim().length < 8)} onClick={() => void join()} data-testid="studio-join">
            {video.status === "joining" ? t("Entrando…", "Joining…") : t("Entrar con cámara y micrófono", "Join with camera and mic")}
          </button>
          <span className="text-[12.5px] text-slate-400">{t("Lo que compartas lo ven todos. La grabación sigue el botón «Grabar la clase».", "What you share, everyone sees. The recording follows “Record the class”.")}</span>
        </div>
      ) : (
        <>
          <div className="relative mt-2 aspect-video overflow-hidden rounded-xl bg-[#12213A]">
            {picture ? (
              <VideoTrack track={picture.track} fit={picture.kind === "screen" ? "contain" : "cover"} mirror={picture.person.local && picture.kind === "camera"} className="absolute inset-0 h-full w-full" label={picture.person.name} />
            ) : (
              <p className="absolute inset-0 flex items-center justify-center text-[13px] text-slate-400">{t("Prende tu cámara o comparte pantalla: es lo que verán todos.", "Turn on your camera or share your screen: it's what everyone will see.")}</p>
            )}
            <span className="absolute left-2 top-2 rounded-md bg-black/50 px-1.5 py-0.5 text-[11px]">{t("Lo que ve el público", "What the audience sees")}</span>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/logo/credalti-logo-white.svg" alt="" className="absolute bottom-2 right-2 h-4 opacity-80" />
          </div>
          {guests.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2" data-testid="studio-guests">
              {guests.map((g) => (
                <div key={g.sessionId} className="w-36 overflow-hidden rounded-xl bg-[#12213A]">
                  <div className="relative aspect-video">
                    <VideoTrack track={g.video} className="absolute inset-0 h-full w-full" label={g.name} />
                  </div>
                  <div className="flex items-center gap-1 px-2 py-1 text-[12px]">
                    <span className="min-w-0 flex-1 truncate">{g.name}</span>
                    <button type="button" onClick={() => video.mute(g.sessionId)} className="rounded-full px-2 py-0.5 text-[11.5px] text-slate-300 hover:bg-white/10">{t("Silenciar", "Mute")}</button>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" className={video.micOn ? BTN_ON : BTN} aria-pressed={video.micOn} onClick={() => video.mic(!video.micOn)} data-testid="studio-mic">{t("Micrófono", "Mic")}</button>
            <button type="button" className={video.camOn ? BTN_ON : BTN} aria-pressed={video.camOn} onClick={() => video.camera(!video.camOn)} data-testid="studio-camera">{t("Cámara", "Camera")}</button>
            <button type="button" className={video.sharing ? BTN_ON : BTN} aria-pressed={video.sharing} onClick={() => video.share(!video.sharing)} data-testid="studio-share">{video.sharing ? t("Dejar de compartir", "Stop sharing") : t("Compartir pantalla", "Share screen")}</button>
            <button type="button" className={BTN} onClick={() => void video.leave()}>{t("Salir del video", "Leave video")}</button>
          </div>
        </>
      )}

      {video.people
        .filter((p) => !p.local)
        .map((p) => (
          <span key={p.sessionId} className="hidden">
            <AudioTrack track={p.audio} />
          </span>
        ))}

      {recordings && (
        <div className="mt-3 rounded-xl bg-white/5 p-3" data-testid="studio-recording-list">
          <p className="text-[12px] font-semibold text-slate-300">{t("Grabaciones de esta clase", "This class's recordings")}</p>
          {recordings.length === 0 ? (
            <p className="mt-1 text-[12.5px] text-slate-400">{t("Todavía no hay grabaciones. Aparecen unos minutos después de terminar.", "No recordings yet. They show up a few minutes after the class ends.")}</p>
          ) : (
            <ul className="mt-1 space-y-1">
              {recordings.map((r) => (
                <li key={r.id} className="flex items-center gap-2 text-[13px]">
                  <span className="min-w-0 flex-1">{r.startedAt ? new Date(r.startedAt).toLocaleString() : "—"}{r.minutes !== null ? ` · ${r.minutes} min` : ""} · {r.status}</span>
                  <button type="button" className={BTN} onClick={() => void download(r.id)}>{t("Descargar", "Download")}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
