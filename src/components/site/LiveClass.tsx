"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { holdReason } from "@/lib/webinars/room/messages";
import { CLASS_COPY, DEMO_CLASS, DEMO_VOTES } from "@/lib/webinars/room/classCopy";
import type { PrivateLine, PublicLine, TapKind, ViewerSnapshot } from "@/lib/webinars/room/classRoom";
import { partFor, stepLabel } from "@/lib/webinars/room/runOfShow";
import { mainPicture, useClassVideo, type VideoPerson } from "@/components/video/useClassVideo";
import { AudioTrack, VideoTrack } from "@/components/video/VideoTrack";

// The live class (mockup 5b, "Live on a phone": Itzel live, questions, chat,
// Alti). Top: the host on camera with live captions, her shared screen in the
// top-right corner (tap to swap). Tabs: Questions (ask or vote), Live chat
// (everyone sees it; moderated), Alti · private (only the person, Alti and
// the host's team; Alti drafts, a person approves every change), Next step
// (upload the report, a 3-bureau report, talk with the team, sign up in
// writing). On a computer the same panel sits beside the video (mockup 4).
//
// Every line a person types passes the personal-info filter first
// (room/messages.ts holdReason): an account or Social Security number, a
// birth date or a score is never posted; the bar warns while it is typed.
//
// The demo plays the mockup's made-up class. A real class follows the server
// (/webinar/<slug>/sala/clase, docs/WEBINAR-STEP2.md): the screen asks every
// 3 seconds (10 when the tab is hidden) and gets the class only when it
// changed. The video (docs/WEBINAR-STEP3.md) comes from the class's Daily
// room, drawn in our own frame: a shared screen first, else the team's camera,
// the step card in the corner, guests on stage beside it. A viewer joins
// watch-only (their pass sends nothing); on stage they get camera and mic
// for that moment. Without the video set up, the area shows the part of the
// class on now.

type Tab = "q" | "chat" | "alti" | "next";

const NAVY = "#12213A";

export interface LiveClassLinks {
  upload: string;
  report: string | null;
  reportProvider: string | null;
  call: string | null;
  signup: string;
  disclosure: string;
}

export default function LiveClass({ slug, locale: initialLocale, host, firstName, demo, links }: { slug: string; locale: "en" | "es"; host: string; firstName: string; demo: boolean; links: LiveClassLinks }) {
  const [locale, setLocale] = useState(initialLocale);
  const c = CLASS_COPY[locale];
  const d = DEMO_CLASS[locale];
  const hostName = host.split(/\s+/)[0] ?? host;

  const [tab, setTab] = useState<Tab>("q");
  const [swapped, setSwapped] = useState(false);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!demo) return;
    const id = setInterval(() => setTick((t) => t + 1), 3600);
    return () => clearInterval(id);
  }, [demo]);

  // ── The real class, from the server ──
  const live = !demo;
  const base = `/webinar/${slug}/sala/clase`;
  const [snap, setSnap] = useState<ViewerSnapshot | null>(null);
  const revision = useRef<number | null>(null);
  const [pollFailure, setPollFailure] = useState(false);
  useEffect(() => {
    if (!live) return;
    let stop = false;
    let timer = 0;
    const poll = async () => {
      try {
        const res = await fetch(revision.current === null ? base : `${base}?rev=${revision.current}`, { cache: "no-store" });
        if (stop) return;
        setPollFailure(res.status !== 200 && res.status !== 204);
        if ([401, 404, 409].includes(res.status)) {
          setSnap(null);
          revision.current = null;
          return;
        }
        if (res.status === 200) {
          const next = (await res.json()) as ViewerSnapshot;
          revision.current = next.revision;
          setSnap(next);
        }
      } catch {
        if (!stop) setPollFailure(true);
      }
      if (!stop) timer = window.setTimeout(poll, (document.hidden ? 10_000 : 3_000) + Math.random() * 700);
    };
    void poll();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [live, base]);
  const refresh = useCallback(() => {
    revision.current = null;
  }, []);

  // ── The video: joined while the class runs, left when it ends ──
  const video = useClassVideo();
  // The demo joins the demo's live room when it is set up, while a host is in it (src/lib/webinars/demoVideo.ts).
  const videoWanted = (live && Boolean(snap?.started) && !snap?.ended) || demo;
  const [videoOff, setVideoOff] = useState(false);
  const [videoTry, setVideoTry] = useState(0);
  const attempted = useRef(-1);
  const [missingMedia, setMissingMedia] = useState(false);
  const { join: joinVideo, leave: leaveVideo, status: videoStatus } = video;
  useEffect(() => {
    if (!videoWanted || videoOff || videoStatus === "joined" || videoStatus === "joining") return;
    if (live && attempted.current === videoTry) return;
    if (demo && videoStatus === "error") return;
    let stop = false;
    let again: number | undefined;
    void (async () => {
      const res = await fetch(`/webinar/${slug}/sala/video${demo ? `?name=${encodeURIComponent(firstName)}` : ""}`, { cache: "no-store" }).catch(() => null);
      if (stop) return;
      if (!res || res.status !== 200) {
        // 204: the video isn't set up; the class goes on without it. 202: the demo's host isn't in yet.
        if (live || res?.status === 204) setVideoOff(true);
        else if (demo) again = window.setTimeout(() => setVideoTry((n) => n + 1), 15_000);
        return;
      }
      const pass = (await res.json().catch(() => null)) as { url?: string; token?: string } | null;
      if (stop) return;
      attempted.current = videoTry;
      if (!pass?.url || !pass.token) return setVideoOff(true);
      await joinVideo({ url: pass.url, token: pass.token }, { camera: false, mic: false });
    })();
    return () => {
      stop = true;
      window.clearTimeout(again);
    };
  }, [videoWanted, videoOff, videoStatus, slug, joinVideo, demo, firstName, videoTry, live]);
  // The demo: when the host has left for a minute, leave too (no minutes spent on an empty room), and wait for them again.
  const hostIn = video.people.some((p) => p.team);
  useEffect(() => {
    if (!demo || videoStatus !== "joined" || hostIn) return;
    const timer = window.setTimeout(() => void leaveVideo(), 60_000);
    return () => window.clearTimeout(timer);
  }, [demo, videoStatus, hostIn, leaveVideo]);
  useEffect(() => {
    if (live && !videoWanted && videoStatus === "joined") void leaveVideo();
  }, [live, videoWanted, videoStatus, leaveVideo]);

  // A room pass or a connected socket is not proof of media. Record only
  // intervals where the browser is receiving a playable track from the team.
  const playing = videoStatus === "joined" && video.people.some(p => p.team && !p.local && (p.audio || p.video || p.screen || p.screenAudio));
  useEffect(() => {
    if (!live || !videoWanted || playing || videoStatus !== "joined") return;
    const timer = window.setTimeout(() => setMissingMedia(true), 30_000);
    return () => window.clearTimeout(timer);
  }, [live, videoWanted, playing, videoStatus]);
  const videoFailed = live && videoWanted && !playing && (videoOff || videoStatus === "error" || videoStatus === "left" || missingMedia);
  async function retryVideo() {
    await leaveVideo();
    setVideoOff(false);
    setMissingMedia(false);
    setVideoTry(n => n + 1);
  }
  const picture = mainPicture(video.people);
  const others = video.people.filter((p) => !p.local && p.video && p.video !== picture?.track).slice(0, 3);
  const onStageNow = Boolean(video.me && (video.me.canSend.includes("video") || video.me.canSend.includes("audio")));

  // Their votes, kept on this device too (the server counts one per person).
  const voteKey = `credalti-votes:${slug}`;
  const [myVotes, setMyVotes] = useState<string[]>([]);
  useEffect(() => {
    if (!live) return;
    try {
      setMyVotes(JSON.parse(window.localStorage.getItem(voteKey) ?? "[]") as string[]);
    } catch {
      setMyVotes([]);
    }
  }, [live, voteKey]);
  const [myIds, setMyIds] = useState<string[]>([]);
  const [myHeld, setMyHeld] = useState<Array<{ channel: "public" | "question"; text: string }>>([]);
  const [thread, setThread] = useState<PrivateLine[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [hand, setHand] = useState(false);

  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const res = await fetch(base, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      const data = res ? ((await res.json().catch(() => ({}))) as Record<string, unknown>) : {};
      return { ok: Boolean(res?.ok), status: res?.status ?? 0, data };
    },
    [base],
  );
  useEffect(() => {
    if (!live || !videoWanted || (!playing && !videoFailed)) return;
    const beat = () => void post({ action: "presence", playing });
    beat();
    const timer = window.setInterval(beat, playing ? 30_000 : 60_000);
    return () => window.clearInterval(timer);
  }, [live, videoWanted, playing, videoFailed, post]);

  const problem = useCallback(
    (status: number) => setNotice(status === 429 ? CLASS_COPY[locale].tooMany : status === 409 ? CLASS_COPY[locale].ended : CLASS_COPY[locale].failed),
    [locale],
  );

  // The private chat: loaded when the tab opens, then every 8 seconds while it is open (a teammate may answer).
  useEffect(() => {
    if (!live || tab !== "alti") return;
    let stop = false;
    let timer = 0;
    const load = async () => {
      const res = await fetch(`${base}?mine=1`, { cache: "no-store" }).catch(() => null);
      if (res?.ok) {
        const data = (await res.json().catch(() => null)) as { thread?: PrivateLine[] } | null;
        if (!stop && data?.thread) setThread(data.thread);
      }
      if (!stop) timer = window.setTimeout(load, 8_000);
    };
    void load();
    return () => {
      stop = true;
      window.clearTimeout(timer);
    };
  }, [live, tab, base]);

  const toggleVote = async (id: string) => {
    const on = !myVotes.includes(id);
    const next = on ? [...myVotes, id] : myVotes.filter((x) => x !== id);
    setMyVotes(next);
    try {
      window.localStorage.setItem(voteKey, JSON.stringify(next.slice(-200)));
    } catch {
      // Private browsing: the server still counts the vote.
    }
    const r = await post({ action: "vote", id, on });
    if (!r.ok) problem(r.status);
    refresh();
  };

  const tap = (kind: TapKind) => {
    if (live) void post({ action: "tap", kind });
  };

  const toggleHand = async () => {
    const raise = !hand;
    setHand(raise);
    const r = await post({ action: "hand", raise });
    if (!r.ok) {
      setHand(!raise);
      problem(r.status);
    }
    refresh();
  };

  // Questions: the demo's five, the person's votes, and what they ask.
  const [votes] = useState<number[]>(demo ? [...DEMO_VOTES] : []);
  const [mine, setMine] = useState<number[]>([]);
  const [asked, setAsked] = useState<Array<{ text: string; held: boolean }>>([]);
  // Public chat and the private chat with Alti.
  const [myPub, setMyPub] = useState<string[]>([]);
  const [priv, setPriv] = useState<Array<{ alti: boolean; text: string }>>([{ alti: true, text: "" }]);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const [picked, setPicked] = useState<string | null>(null);
  const timers = useRef<number[]>([]);
  useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  const listEnd = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listEnd.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [priv.length, myPub.length, typing]);

  const warn = draft.trim() !== "" && holdReason(draft) !== null;
  const questionTexts = demo ? d.questions : [];
  const order = useMemo(() => votes.map((n, i) => ({ n: n + (mine.includes(i) ? 1 : 0), i })).sort((a, b) => b.n - a.n), [votes, mine]);
  const answering = demo ? questionTexts[0] : null;

  const send = () => {
    const text = draft.trim();
    if (!text || holdReason(text) !== null) return;
    setDraft("");
    if (live) {
      void sendLive(text);
      return;
    }
    if (tab === "chat") {
      setMyPub((m) => [...m, text]);
      return;
    }
    if (tab === "q") {
      setAsked((a) => [...a, { text, held: false }]);
      return;
    }
    const n = priv.filter((m) => m.alti).length - 1;
    setPriv((p) => [...p, { alti: false, text }]);
    if (demo) {
      setTyping(true);
      timers.current.push(
        window.setTimeout(() => {
          setTyping(false);
          setPriv((p) => [...p, { alti: true, text: d.replies[n % d.replies.length]! }]);
        }, 1500),
      );
    }
  };

  async function sendLive(text: string) {
    setNotice(null);
    if (tab === "alti") {
      setThread((t) => [...t, { id: `local-${Date.now()}`, author: "person", name: firstName, text, held: false, at: new Date().toISOString() }]);
      setTyping(true);
      const r = await post({ action: "private", text });
      setTyping(false);
      if (r.ok && Array.isArray(r.data.thread)) setThread(r.data.thread as PrivateLine[]);
      else problem(r.status);
      return;
    }
    const channel = tab === "q" ? "question" : "public";
    const r = await post({ action: "line", channel, text });
    if (!r.ok) {
      problem(r.status);
      setDraft(text);
      return;
    }
    if (r.data.held) setMyHeld((h) => [...h, { channel, text }]);
    else if (typeof r.data.id === "string") setMyIds((ids) => [...ids, r.data.id as string]);
    refresh();
  }

  const viewers = 118 + (tick % 5) - 2;
  const caption = demo ? d.captions[tick % d.captions.length] : null;

  const part = snap ? partFor(snap.step) : null;
  const liveSlide = part ? (
    <div className="room-rise absolute inset-x-3.5 bottom-16 top-[52px] flex flex-col gap-2.5 overflow-hidden rounded-[18px] bg-white p-4 text-[#12213A] lg:inset-x-10 lg:bottom-24 lg:top-20 lg:p-8" data-testid="live-slide">
      <span className="text-[10px] font-semibold tracking-[0.14em] text-[#8A5C08] lg:text-[12px]">{stepLabel(part.n, locale)}</span>
      <strong className="font-display text-[19px] leading-[1.15] lg:text-[34px]">{part.slide[locale]}</strong>
      <span className="mt-auto text-[12px] text-[#4D5F7A]">{c.waiting(hostName)}</span>
    </div>
  ) : null;

  const slide = (small: boolean) => (
    <span className={`flex h-full w-full flex-col text-left text-[#12213A] ${small ? "gap-1 p-2" : "gap-2.5 p-4"}`}>
      <span className={`font-semibold tracking-[0.14em] text-[#8A5C08] ${small ? "text-[7px]" : "text-[10px]"}`}>{d.step}</span>
      <strong className={`font-display leading-[1.15] ${small ? "text-[10px] font-semibold" : "pr-[124px] text-[19px] lg:pr-0 lg:text-[34px]"}`}>{d.slideH}</strong>
      <span className={`flex flex-wrap ${small ? "gap-[3px]" : "gap-1.5"}`}>
        {d.flow.map((f) => (
          <span key={f} className={`rounded-full bg-[#EEF1F6] font-semibold ${small ? "px-[5px] py-0.5 text-[6px]" : "px-2.5 py-1.5 text-[12px] lg:text-[14px]"}`}>
            {f}
          </span>
        ))}
      </span>
    </span>
  );

  const camera = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/team/itzel-live@1x.webp"
      srcSet="/brand/team/itzel-live@1x.webp 800w, /brand/team/itzel-live@2x.webp 1600w"
      sizes="(min-width: 1024px) 70vw, 100vw"
      alt={locale === "es" ? `${hostName} en vivo desde la oficina de Credalti` : `${hostName} live from the Credalti office`}
      className="room-kb absolute inset-0 h-full w-full object-cover"
      style={{ objectPosition: "47% 30%" }}
    />
  );

  const tabs: Array<[Tab, string]> = [
    ["q", c.tabs.q],
    ["chat", c.tabs.chat],
    ["alti", c.tabs.alti],
    ["next", c.tabs.next],
  ];

  const nextItems: Array<{ key: string; icon: string; h: string; p: string; href: string | null }> = [
    { key: "upload", icon: "📄", h: c.next.upload.h, p: c.next.upload.p, href: links.upload },
    { key: "report", icon: "🔎", h: c.next.report.h, p: c.next.report.p(links.reportProvider), href: links.report },
    { key: "call", icon: "📞", h: c.next.call.h, p: c.next.call.p, href: links.call },
    { key: "signup", icon: "✍️", h: c.next.signup.h, p: c.next.signup.p, href: links.signup },
  ];

  return (
    <div className="flex h-[100dvh] flex-col overflow-hidden bg-[#F5F6F8] text-[#12213A] lg:flex-row lg:gap-4 lg:p-4" data-testid="live-class">
      {/* ===== The live video ===== */}
      <section
        className="relative h-[330px] shrink-0 overflow-hidden text-white lg:h-auto lg:min-w-0 lg:flex-1 lg:rounded-3xl"
        style={{ background: "radial-gradient(380px 300px at 45% 35%,#3A4A63 0%,#12213A 70%)" }}
        aria-label={locale === "es" ? "Video en vivo" : "Live video"}
      >
        {demo && !picture ? (
          swapped ? (
            <div className="room-rise absolute inset-x-3.5 bottom-16 top-[52px] overflow-hidden rounded-[18px] bg-white lg:inset-x-10 lg:bottom-24 lg:top-20">{slide(false)}</div>
          ) : (
            <>
              {camera}
              <div className="absolute inset-0" style={{ background: "linear-gradient(180deg,rgba(14,26,46,0.35) 0%,rgba(14,26,46,0) 25%,rgba(14,26,46,0) 60%,rgba(14,26,46,0.55) 100%)" }} />
            </>
          )
        ) : !demo && snap?.ended ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center" data-testid="live-ended">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/characters/alti_thumbsup@1x.webp" alt="" className="h-24 w-auto" />
            <span className="text-[15px] font-semibold">{c.ended}</span>
          </div>
        ) : picture ? (
          <>
            <VideoTrack track={picture.track} fit={picture.kind === "screen" ? "contain" : "cover"} className="absolute inset-0 h-full w-full bg-[#0E1A2E]" label={picture.person.name} />
            <div className="pointer-events-none absolute inset-0" style={{ background: "linear-gradient(180deg,rgba(14,26,46,0.35) 0%,rgba(14,26,46,0) 25%,rgba(14,26,46,0) 70%,rgba(14,26,46,0.5) 100%)" }} />
          </>
        ) : liveSlide && snap?.started ? (
          liveSlide
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" data-testid="live-waiting">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/team/itzel-face.webp" alt="" className="h-16 w-16 rounded-full border-2 border-white/60 object-cover" />
            <span className="text-[13px] text-[#C3CDDB]">{c.waiting(hostName)}</span>
          </div>
        )}

        {live && (pollFailure || videoFailed) && (
          <div className="absolute inset-x-4 top-16 z-30 mx-auto max-w-sm rounded-xl bg-white p-4 text-sm text-slate-900 shadow-lg" role="alert" data-testid="class-connection-error">
            {pollFailure
              ? locale === "es" ? "Se perdió la conexión con la clase." : "Class connection lost."
              : locale === "es" ? "No recibimos el audio o video del equipo. Puedes usar el chat." : "No audio or video from the team yet. You can still use chat."}
            <button type="button" className="mt-2 block min-h-10 rounded-full bg-slate-900 px-4 font-semibold text-white" onClick={() => pollFailure ? window.location.reload() : void retryVideo()}>
              {locale === "es" ? "Volver a conectar" : "Reconnect"}
            </button>
          </div>
        )}
        {/* top bar */}
        <div className="absolute inset-x-3 top-3 flex items-center gap-2">
          <span className="flex items-center gap-1.5 rounded-lg bg-[#E5484D] px-[9px] py-[5px] text-[12px] font-semibold tracking-[0.08em]">
            <span className="room-ldot h-[7px] w-[7px] rounded-full bg-white" />
            {c.live}
          </span>
          {demo && (
            <span className="rounded-lg bg-[rgba(14,26,46,0.55)] px-[9px] py-[5px] text-[12px] font-semibold tabular-nums backdrop-blur-[10px]" data-testid="live-viewers">
              {viewers} {c.watching}
            </span>
          )}
          {snap?.recording && (
            <span className="flex items-center gap-1.5 rounded-lg bg-[rgba(14,26,46,0.55)] px-[9px] py-[5px] text-[11px] font-semibold backdrop-blur-[10px]" data-testid="live-recording" title={c.recording}>
              <span className="h-[7px] w-[7px] rounded-full bg-[#E5484D]" aria-hidden="true" />
              REC<span className="sr-only"> · {c.recording}</span>
            </span>
          )}
          <button type="button" onClick={() => setLocale(locale === "es" ? "en" : "es")} aria-label={locale === "es" ? "English" : "Español"} className="ml-auto min-h-8 rounded-full border border-white/25 bg-[rgba(14,26,46,0.45)] px-[11px] py-[5px] text-[12px] font-semibold text-white">
            {locale === "es" ? "EN" : "ES"}
          </button>
        </div>

        {/* right corner: the presenter's screen (tap to swap) */}
        {demo && !picture && (
          <button
            type="button"
            onClick={() => setSwapped((s) => !s)}
            aria-label={c.swapLabel}
            aria-pressed={swapped}
            className="absolute right-3 top-[50px] h-[84px] w-32 overflow-hidden rounded-xl border-2 border-white/85 bg-white p-0 shadow-[0_10px_24px_rgba(0,0,0,0.35)] lg:top-16 lg:h-[126px] lg:w-48"
            data-testid="live-swap"
          >
            {swapped ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src="/brand/team/itzel-live@1x.webp" alt="" className="absolute inset-0 h-full w-full object-cover" style={{ objectPosition: "47% 25%" }} />
            ) : (
              <span className="absolute inset-0">{slide(true)}</span>
            )}
            <span className="absolute bottom-1 left-1 rounded-md bg-[rgba(14,26,46,0.75)] px-1.5 py-0.5 text-[9px] font-semibold text-white">{swapped ? hostName : c.screen(hostName)}</span>
          </button>
        )}

        {(live || demo) && picture && (
          <div className="absolute right-3 top-[50px] flex flex-col items-end gap-2 lg:top-16" data-testid="live-video-corner">
            {picture.kind === "screen" ? (
              <TeamCamera people={video.people} />
            ) : (
              part && (
                <div className="flex h-[84px] w-32 flex-col gap-1 overflow-hidden rounded-xl border-2 border-white/85 bg-white p-2 text-left text-[#12213A] shadow-[0_10px_24px_rgba(0,0,0,0.35)] lg:h-[126px] lg:w-48 lg:p-3" data-testid="live-step-card">
                  <span className="text-[7px] font-semibold tracking-[0.14em] text-[#8A5C08] lg:text-[9px]">{stepLabel(part.n, locale)}</span>
                  <strong className="font-display text-[10px] leading-[1.15] lg:text-[14px]">{part.slide[locale]}</strong>
                </div>
              )
            )}
            {others
              .filter((p) => !(picture.kind === "screen" && p.team))
              .map((p) => (
                <div key={p.sessionId} className="relative h-[64px] w-24 overflow-hidden rounded-xl border-2 border-white/85 bg-[#12213A] lg:h-[96px] lg:w-36">
                  <VideoTrack track={p.video} className="absolute inset-0 h-full w-full" label={p.name} />
                  <span className="absolute bottom-1 left-1 rounded-md bg-[rgba(14,26,46,0.75)] px-1.5 py-0.5 text-[9px] font-semibold text-white">{p.name.split(" ")[0]}</span>
                </div>
              ))}
          </div>
        )}
        {video.people
          .filter((p) => !p.local)
          .map((p) => (
            <span key={p.sessionId} className="hidden">
              <AudioTrack track={p.audio} />
              {p.screenAudio && <AudioTrack track={p.screenAudio} />}
            </span>
          ))}
        {(live || demo) && picture && (
          // Credalti's mark on the live picture.
          // eslint-disable-next-line @next/next/no-img-element
          <img src="/brand/logo/credalti-logo-white.svg" alt="" className="pointer-events-none absolute bottom-3 right-3 h-4 opacity-80 lg:h-5" />
        )}
        {onStageNow && (
          <div className="room-rise absolute inset-x-3 bottom-14 flex flex-wrap items-center gap-2 rounded-2xl bg-[rgba(14,26,46,0.88)] px-3 py-2.5 text-[12px] leading-[1.35] backdrop-blur-[10px] lg:bottom-20" data-testid="live-on-stage">
            <p className="m-0 min-w-0 flex-1">
              <strong className="block text-[13px] text-[#F4C862]" data-on-navy>{c.onStage}</strong>
              {c.stageNote}
            </p>
            <button type="button" onClick={() => video.camera(!video.camOn)} className="min-h-9 rounded-full bg-white px-3 text-[12px] font-semibold text-[#12213A]">{video.camOn ? c.cameraOff : c.cameraOn}</button>
            <button type="button" onClick={() => video.mic(!video.micOn)} className="min-h-9 rounded-full border border-white/40 px-3 text-[12px] font-semibold text-white">{video.micOn ? c.micOff : c.micOn}</button>
          </div>
        )}

        {/* name + live captions */}
        <div className="absolute inset-x-3 bottom-3 flex flex-col items-start gap-1.5">
          <span className="rounded-full bg-[rgba(14,26,46,0.6)] px-[11px] py-[5px] text-[12px] font-semibold backdrop-blur-[10px]">
            <span className="text-[#F4C862]">●</span> {picture ? picture.person.name.split(" ")[0] || hostName : hostName} · {c.team}
          </span>
          {caption && (
            <div key={caption} className="room-cap max-w-full rounded-xl bg-[rgba(14,26,46,0.72)] px-2.5 py-[7px] text-[13px] leading-[1.4] text-white backdrop-blur-[10px] lg:text-[15px]" aria-live="polite" data-testid="live-caption">
              {caption}
            </div>
          )}
        </div>
      </section>

      {/* ===== The panel ===== */}
      <aside className="flex min-h-0 flex-1 flex-col lg:w-[380px] lg:flex-none lg:overflow-hidden lg:rounded-3xl lg:bg-white">
        <nav role="tablist" className="flex shrink-0 gap-1 border-b border-[#EEF1F6] bg-white px-2.5 py-2">
          {tabs.map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              onClick={() => setTab(k)}
              className={`min-h-9 flex-1 whitespace-nowrap rounded-full border-0 px-1 py-2 text-[12px] font-semibold ${tab === k ? "bg-[#12213A] text-white" : "bg-transparent text-[#3A4A63]"}`}
              data-testid={`live-tab-${k}`}
            >
              {label}
              {((k === "alti" && tab !== "alti") || (k === "next" && tab !== "next" && snap?.nextStepShown)) && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[#EFB537] align-middle" data-testid={`live-dot-${k}`} />}
            </button>
          ))}
        </nav>

        <section className="room-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3.5 py-3" role="tabpanel">
          {live && snap?.recording && tab !== "next" && (
            <div className="rounded-xl bg-[#EEF1F6] px-2.5 py-1.5 text-[11px] font-semibold text-[#3A4A63]">● {c.recording}</div>
          )}
          {live && snap?.nextStepShown && tab !== "next" && (
            <button type="button" onClick={() => setTab("next")} className="room-rise flex items-center gap-2 rounded-2xl border-0 bg-[#EFB537] px-3 py-2.5 text-left text-[13px] font-semibold text-[#12213A]" data-testid="live-next-banner">
              {c.tabs.next} ›
            </button>
          )}
          {notice && (
            <p className="m-0 rounded-xl bg-[#FDECEC] px-2.5 py-2 text-[12px] font-semibold text-[#B42318]" role="alert">
              {notice}
            </p>
          )}
          {live && tab === "q" && (
            <>
              {snap?.onAir && (
                <div className="rounded-2xl px-3 py-2.5 text-[13px] leading-[1.4] text-white" style={{ background: NAVY }} data-testid="live-on-air">
                  <span className="text-[10px] font-semibold tracking-[0.12em] text-[#F4C862]">{c.nowK(hostName)}</span>
                  <br />
                  {snap.onAir.text}
                </div>
              )}
              <span className="text-[12px] font-semibold text-[#4D5F7A]">{c.qHint}</span>
              {(snap?.questions ?? []).map((q) => {
                const on = myVotes.includes(q.id);
                const mineQ = myIds.includes(q.id);
                return (
                  <div key={q.id} className="flex flex-col gap-1.5">
                    <button
                      type="button"
                      onClick={() => void toggleVote(q.id)}
                      className={`flex items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-[#12213A] ${on || mineQ ? "border border-[#F4C862] bg-[#FDF7E9]" : "border border-[#DFE5EE] bg-white"} ${q.answered ? "opacity-70" : ""}`}
                      aria-pressed={on}
                      data-testid="live-question"
                    >
                      <span className="flex-1 text-left text-[14px] leading-[1.35]">
                        {q.text}
                        <span className="mt-0.5 block text-[11px] text-[#4D5F7A]">{q.answered ? `✓ ${c.answered}` : mineQ ? `✓ ${c.sent(hostName)}` : on ? `✓ ${c.votes}` : `${q.name} · ${c.votes}`}</span>
                      </span>
                      <span className="flex min-w-[34px] flex-col items-center text-[12px] font-semibold">
                        ▲<span className="tabular-nums">{q.votes}</span>
                      </span>
                    </button>
                    {q.answers.map((a) => (
                      <AnswerLine key={a.id} line={a} c={c} />
                    ))}
                  </div>
                );
              })}
              {myHeld
                .filter((m) => m.channel === "question")
                .map((m, k) => (
                  <HeldLine key={k} text={m.text} note={c.held} />
                ))}
              <button type="button" onClick={() => void toggleHand()} aria-pressed={hand} className={`min-h-11 self-start rounded-full px-4 text-[13px] font-semibold ${hand ? "border-0 bg-[#12213A] text-white" : "border border-[#DFE5EE] bg-white text-[#12213A]"}`} data-testid="live-hand">
                ✋ {hand ? c.handDown : c.hand}
              </button>
              {hand && <span className="text-[12px] text-[#4D5F7A]">{c.handUp(hostName)}</span>}
            </>
          )}

          {!live && tab === "q" && (
            <>
              {answering && (
                <div className="rounded-2xl px-3 py-2.5 text-[13px] leading-[1.4] text-white" style={{ background: NAVY }}>
                  <span className="text-[10px] font-semibold tracking-[0.12em] text-[#F4C862]">{c.nowK(hostName)}</span>
                  <br />
                  {answering}
                </div>
              )}
              <span className="text-[12px] font-semibold text-[#4D5F7A]">{c.qHint}</span>
              {order
                .filter((q) => q.i !== 0)
                .map(({ n, i }) => {
                  const on = mine.includes(i);
                  return (
                    <button
                      key={i}
                      type="button"
                      onClick={() => !on && setMine((m) => [...m, i])}
                      className={`flex items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-[#12213A] ${on ? "border border-[#F4C862] bg-[#FDF7E9]" : "border border-[#DFE5EE] bg-white"}`}
                      aria-pressed={on}
                    >
                      <span className="flex-1 text-left text-[14px] leading-[1.35]">
                        {questionTexts[i]}
                        <span className="mt-0.5 block text-[11px] text-[#4D5F7A]">{on ? `✓ ${c.sent(hostName)}` : c.votes}</span>
                      </span>
                      <span className="flex min-w-[34px] flex-col items-center text-[12px] font-semibold">
                        ▲<span className="tabular-nums">{n}</span>
                      </span>
                    </button>
                  );
                })}
              {asked.map((q, k) => (
                <div key={k} className="room-rise flex items-center gap-2.5 rounded-[14px] border border-[#F4C862] bg-[#FDF7E9] px-3 py-2.5">
                  <span className="flex-1 text-[14px] leading-[1.35]">
                    {q.text}
                    <span className="mt-0.5 block text-[11px] text-[#4D5F7A]">✓ {c.sent(hostName)}</span>
                  </span>
                  <span className="flex min-w-[34px] flex-col items-center text-[12px] font-semibold">
                    ▲<span className="tabular-nums">1</span>
                  </span>
                </div>
              ))}
            </>
          )}

          {tab === "chat" && (
            <>
              <div className="flex items-center gap-2 rounded-xl border border-[#FBEDCB] bg-[#FDF7E9] px-2.5 py-2 text-[12px] leading-[1.4] text-[#3A4A63]">🔒 {c.pubNote}</div>
              <ChatLine av="C" avClass="bg-[#12213A] text-[#EFB537]" who={locale === "es" ? "Equipo Credalti" : "Credalti team"} tag={c.pinned} text={c.welcome(hostName)} />
              {live &&
                (snap?.chat ?? []).map((l) =>
                  l.author === "alti" ? (
                    <ChatLine key={l.id} av="AI" avClass="bg-[#EFB537] text-[#12213A]" who="Alti" tag={l.alti === "auto" ? c.auto : c.approved} text={l.text} />
                  ) : l.author === "staff" ? (
                    <ChatLine key={l.id} av="C" avClass="bg-[#12213A] text-[#EFB537]" who={l.name} tag={c.team2} text={l.text} />
                  ) : (
                    <ChatLine key={l.id} av={(l.name[0] ?? "·").toUpperCase()} avClass="bg-[#DFE5EE] text-[#2E3C52]" who={l.name} text={l.text} />
                  ),
                )}
              {live &&
                myHeld
                  .filter((m) => m.channel === "public")
                  .map((m, k) => <HeldLine key={k} text={m.text} note={c.held} />)}
              {demo &&
                d.chat.map(([who, text]) =>
                  who === "Alti" ? <ChatLine key={text} av="AI" avClass="bg-[#EFB537] text-[#12213A]" who="Alti" tag={c.approved} text={text} /> : <ChatLine key={text} av={who[0]!} avClass="bg-[#DFE5EE] text-[#2E3C52]" who={who} text={text} />,
                )}
              {myPub.map((text, k) => (
                <ChatLine key={k} av={(firstName[0] ?? "Y").toUpperCase()} avClass="bg-[#C3CDDB] text-[#2E3C52]" who={`${firstName} (${c.you})`} text={text} />
              ))}
            </>
          )}

          {tab === "alti" && (
            <>
              <div className="flex items-center gap-2.5 rounded-[14px] border border-[#DFE5EE] bg-white px-2.5 py-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src="/brand/team/itzel-face.webp" alt="" className="h-[34px] w-[34px] shrink-0 rounded-full object-cover" />
                <span className="text-[12px] leading-[1.4] text-[#3A4A63]">
                  <strong className="text-[#12213A]">{c.privH(hostName)}</strong>
                  <br />
                  {c.privP(hostName)}
                </span>
              </div>
              {live && (
                <div className="room-rise flex justify-start">
                  <div className="max-w-[82%] rounded-[16px_16px_16px_6px] border border-[#DFE5EE] bg-white px-3 py-2.5 text-[13px] leading-[1.45]">
                    <span className="mb-0.5 block text-[10px] font-semibold tracking-[0.08em] text-[#8A5C08]">ALTI · {c.ai}</span>
                    {c.altiHello}
                  </div>
                </div>
              )}
              {live &&
                thread.map((m) => (
                  <div key={m.id} className={`room-rise flex ${m.author === "person" ? "justify-end" : "justify-start"}`} data-testid={`live-private-${m.author}`}>
                    <div className={m.author === "person" ? "max-w-[78%] rounded-[16px_16px_6px_16px] px-3 py-2.5 text-[13px] leading-[1.45] text-white" : "max-w-[82%] rounded-[16px_16px_16px_6px] border border-[#DFE5EE] bg-white px-3 py-2.5 text-[13px] leading-[1.45]"} style={m.author === "person" ? { background: NAVY } : undefined}>
                      {m.author === "alti" && <span className="mb-0.5 block text-[10px] font-semibold tracking-[0.08em] text-[#8A5C08]">ALTI · {c.ai}</span>}
                      {m.author === "staff" && <span className="mb-0.5 block text-[10px] font-semibold tracking-[0.08em] text-[#8A5C08]">{m.name.toUpperCase()} · {c.team2}</span>}
                      {m.text}
                      {m.held && <span className="mt-1 block text-[10px] text-[#F4C862]">{c.held}</span>}
                    </div>
                  </div>
                ))}
              {live && <span className="self-center text-[10px] text-[#4D5F7A]">{c.seen}</span>}
              {demo && priv.map((m, k) => (
                <div key={k} className={`room-rise flex ${m.alti ? "justify-start" : "justify-end"}`}>
                  <div className={m.alti ? "max-w-[82%] rounded-[16px_16px_16px_6px] border border-[#DFE5EE] bg-white px-3 py-2.5 text-[13px] leading-[1.45]" : "max-w-[78%] rounded-[16px_16px_6px_16px] px-3 py-2.5 text-[13px] leading-[1.45] text-white"} style={m.alti ? undefined : { background: NAVY }}>
                    {m.alti && <span className="mb-0.5 block text-[10px] font-semibold tracking-[0.08em] text-[#8A5C08]">ALTI · {c.ai}</span>}
                    {k === 0 && m.alti ? c.altiHello : m.text}
                    {m.alti && <span className="mt-1 block text-[10px] text-[#4D5F7A]">✓ {c.checked}</span>}
                  </div>
                </div>
              ))}
              {typing && (
                <div className="self-start rounded-[16px_16px_16px_6px] border border-[#DFE5EE] bg-white px-3 py-2.5" aria-label="Alti…">
                  <span className="room-ty" />
                  <span className="room-ty" style={{ animationDelay: ".15s" }} />
                  <span className="room-ty" style={{ animationDelay: ".3s" }} />
                </div>
              )}
            </>
          )}

          {tab === "next" && (
            <>
              {nextItems.map((n, i) => {
                const cls = `flex min-h-16 items-center gap-3 rounded-2xl px-3.5 py-3 text-left text-[#12213A] no-underline ${i === 0 ? "border-0 bg-[#EFB537]" : "border border-[#DFE5EE] bg-white"}`;
                const body = (
                  <>
                    <span className="w-[30px] text-center text-[22px]" aria-hidden="true">
                      {n.icon}
                    </span>
                    <span className="flex-1">
                      <strong className="block text-[15px]">{n.h}</strong>
                      <span className="text-[12px] leading-[1.4] opacity-80">{n.p}</span>
                    </span>
                    <span className="text-[18px]" aria-hidden="true">
                      ›
                    </span>
                  </>
                );
                return n.href ? (
                  <a key={n.key} href={n.href} target="_blank" rel="noopener noreferrer" onClick={() => { setPicked(n.key); tap(n.key as TapKind); }} className={cls} data-testid={`live-next-${n.key}`}>
                    {body}
                  </a>
                ) : (
                  <button key={n.key} type="button" onClick={() => { setPicked(n.key); tap(n.key as TapKind); }} className={cls} data-testid={`live-next-${n.key}`}>
                    {body}
                  </button>
                );
              })}
              {picked && (
                <div className="room-rise flex items-center gap-2.5 rounded-[14px] px-3 py-2.5 text-[13px] leading-[1.4] text-white" style={{ background: NAVY }}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src="/brand/characters/alti_thumbsup@1x.webp" alt={locale === "es" ? "Alti, pulgar arriba" : "Alti, thumbs up"} className="h-[54px] w-auto" />
                  {nextItems.find((n) => n.key === picked)?.href ? c.nextDone : c.noCall}
                </div>
              )}
              <p className="m-0 text-[11px] leading-[1.45] text-[#4D5F7A]">{c.fine}</p>
              <p className="m-0 text-[11px] leading-[1.45] text-[#4D5F7A]">{links.disclosure}</p>
            </>
          )}
          <div ref={listEnd} />
        </section>

        {tab !== "next" && (
          <div className="flex shrink-0 flex-col gap-1.5 border-t border-[#EEF1F6] bg-white px-2.5 pb-3.5 pt-2">
            {warn && (
              <span className="text-[11px] font-semibold text-[#B42318]" role="alert" data-testid="live-warn">
                {c.warn}
              </span>
            )}
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                send();
              }}
            >
              <input
                aria-label={tab === "alti" ? c.phPriv : tab === "q" ? c.askPlaceholder : c.phPub}
                placeholder={tab === "alti" ? c.phPriv : tab === "q" ? c.askPlaceholder : c.phPub}
                value={draft}
                maxLength={300}
                onChange={(e) => setDraft(e.target.value)}
                className="min-w-0 flex-1 rounded-full border border-[#DFE5EE] bg-[#F5F6F8] px-3.5 py-[11px] text-[16px] text-[#12213A] outline-[#EFB537] lg:text-[14px]"
                data-testid="live-input"
              />
              <button type="submit" aria-label={c.send} disabled={warn} className="h-[42px] w-[42px] shrink-0 rounded-full border-0 bg-[#EFB537] text-[18px] font-semibold text-[#12213A] disabled:opacity-50" data-testid="live-send">
                ↑
              </button>
            </form>
          </div>
        )}
      </aside>
    </div>
  );
}

/** The team's camera in the corner while a screen is shared. */
function TeamCamera({ people }: { people: VideoPerson[] }) {
  const cam = people.find((p) => p.team && p.video);
  if (!cam) return null;
  return (
    <div className="relative h-[84px] w-32 overflow-hidden rounded-xl border-2 border-white/85 bg-[#12213A] shadow-[0_10px_24px_rgba(0,0,0,0.35)] lg:h-[126px] lg:w-48">
      <VideoTrack track={cam.video} className="absolute inset-0 h-full w-full" label={cam.name} />
      <span className="absolute bottom-1 left-1 rounded-md bg-[rgba(14,26,46,0.75)] px-1.5 py-0.5 text-[9px] font-semibold text-white">{cam.name.split(" ")[0]}</span>
    </div>
  );
}

function AnswerLine({ line, c }: { line: PublicLine; c: (typeof CLASS_COPY)["en" | "es"] }) {
  return (
    <div className="ml-4 rounded-[14px] border border-[#FBEDCB] bg-white px-3 py-2 text-[13px] leading-[1.4]" data-testid="live-answer">
      <span className="mb-0.5 block text-[10px] font-semibold tracking-[0.08em] text-[#8A5C08]">{line.author === "alti" ? `ALTI · ${line.alti === "auto" ? c.auto : c.approved}` : `${line.name.toUpperCase()} · ${c.team2}`}</span>
      {line.text}
    </div>
  );
}

function HeldLine({ text, note }: { text: string; note: string }) {
  return (
    <div className="room-rise rounded-[14px] border border-dashed border-[#F4C862] bg-[#FDF7E9] px-3 py-2.5 text-[13px] leading-[1.4]" data-testid="live-held">
      {text}
      <span className="mt-0.5 block text-[11px] text-[#8A5C08]">{note}</span>
    </div>
  );
}

function ChatLine({ av, avClass, who, tag, text }: { av: string; avClass: string; who: string; tag?: string; text: string }) {
  return (
    <div className="room-rise flex items-start gap-2">
      <span className={`flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${avClass}`}>{av}</span>
      <div className="min-w-0 text-[13px] leading-[1.4]">
        <strong>{who}</strong> {tag && <span className="rounded-md bg-[#FBEDCB] px-[5px] py-px text-[9px] font-semibold tracking-[0.06em] text-[#8A5C08]">{tag}</span>}
        <br />
        <span className="text-[#2E3C52]">{text}</span>
      </div>
    </div>
  );
}
