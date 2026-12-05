"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { holdReason } from "@/lib/webinars/room/messages";
import { CLASS_COPY, DEMO_CLASS, DEMO_VOTES } from "@/lib/webinars/room/classCopy";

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
// The demo plays the mockup's made-up class. In a real class the video comes
// from the room (step 2) and the questions and chat from the server (step 3).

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

export default function LiveClass({ locale: initialLocale, host, firstName, demo, links }: { locale: "en" | "es"; host: string; firstName: string; demo: boolean; links: LiveClassLinks }) {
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

  const viewers = 118 + (tick % 5) - 2;
  const caption = demo ? d.captions[tick % d.captions.length] : null;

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
        {demo ? (
          swapped ? (
            <div className="room-rise absolute inset-x-3.5 bottom-16 top-[52px] overflow-hidden rounded-[18px] bg-white lg:inset-x-10 lg:bottom-24 lg:top-20">{slide(false)}</div>
          ) : (
            <>
              {camera}
              <div className="absolute inset-0" style={{ background: "linear-gradient(180deg,rgba(14,26,46,0.35) 0%,rgba(14,26,46,0) 25%,rgba(14,26,46,0) 60%,rgba(14,26,46,0.55) 100%)" }} />
            </>
          )
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3" data-testid="live-waiting">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/team/itzel-face.webp" alt="" className="h-16 w-16 rounded-full border-2 border-white/60 object-cover" />
            <span className="text-[13px] text-[#C3CDDB]">{c.waiting(hostName)}</span>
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
          <button type="button" onClick={() => setLocale(locale === "es" ? "en" : "es")} aria-label={locale === "es" ? "English" : "Español"} className="ml-auto min-h-8 rounded-full border border-white/25 bg-[rgba(14,26,46,0.45)] px-[11px] py-[5px] text-[12px] font-semibold text-white">
            {locale === "es" ? "EN" : "ES"}
          </button>
        </div>

        {/* right corner: the presenter's screen (tap to swap) */}
        {demo && (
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

        {/* name + live captions */}
        <div className="absolute inset-x-3 bottom-3 flex flex-col items-start gap-1.5">
          <span className="rounded-full bg-[rgba(14,26,46,0.6)] px-[11px] py-[5px] text-[12px] font-semibold backdrop-blur-[10px]">
            <span className="text-[#F4C862]">●</span> {hostName} · {c.team}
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
              {k === "alti" && tab !== "alti" && <span className="ml-1 inline-block h-1.5 w-1.5 rounded-full bg-[#EFB537] align-middle" />}
            </button>
          ))}
        </nav>

        <section className="room-scroll flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3.5 py-3" role="tabpanel">
          {tab === "q" && (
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
              {priv.map((m, k) => (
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
                  <a key={n.key} href={n.href} target="_blank" rel="noopener noreferrer" onClick={() => setPicked(n.key)} className={cls} data-testid={`live-next-${n.key}`}>
                    {body}
                  </a>
                ) : (
                  <button key={n.key} type="button" onClick={() => setPicked(n.key)} className={cls} data-testid={`live-next-${n.key}`}>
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
