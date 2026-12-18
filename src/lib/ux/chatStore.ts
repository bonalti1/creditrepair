"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { isDemoMode } from "../supabase/config";
import { fromServerTurn, readStoredThread, type ChatMsg, type ServerTurn } from "./chatMessages";

// The thread with the assistant. Signed in: the server copy (chat_messages via
// /api/chat, RLS-scoped) is the source of truth, so the conversation follows
// the client across devices. Signed out / demo: localStorage only.
// Same shape as the review store in flagsStore.ts.

export { messageText, type ChatMsg } from "./chatMessages";

const STORAGE_KEY = "credalti.demo.chat.v2";
const MAX_LOCAL = 200;

function loadLocal(): ChatMsg[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return readStoredThread(raw ? (JSON.parse(raw) as unknown) : []);
  } catch {
    return [];
  }
}

function saveLocal(messages: ChatMsg[]) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_LOCAL)));
  } catch {
    // localStorage unavailable (private mode) — thread stays in memory.
  }
}

export function useChatThread() {
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const synced = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // A previous version kept every client's conversation in one browser key.
    // A real account always reads its own server history, including on shared devices.
    try {
      window.localStorage.removeItem("bonalti.chat.v1");
    } catch {
      // Storage may be disabled.
    }
    if (isDemoMode()) {
      setMessages(loadLocal());
      setHydrated(true);
      return;
    }
    fetch("/api/chat")
      .then((r) => (r.ok ? r.json() : null))
      .then((data: { authenticated: boolean; messages: ServerTurn[] } | null) => {
        if (cancelled) return;
        if (data?.authenticated) {
          synced.current = true;
          setSignedIn(true);
          setMessages(data.messages.map(fromServerTurn));
        }
      })
      .catch(() => {
        // No cross-account local fallback. This visit can continue in memory.
      })
      .finally(() => {
        if (!cancelled) setHydrated(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Add messages to the thread. `remote: false` keeps them out of /api/chat —
   * used for coach exchanges, which the server records itself.
   */
  const append = useCallback((added: ChatMsg[], options?: { remote?: boolean }) => {
    if (added.length === 0) return;
    setMessages((prev) => {
      const next = [...prev, ...added];
      if (isDemoMode()) saveLocal(next);
      return next;
    });
    if (synced.current && options?.remote !== false) {
      fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: added.map((m) => ({ role: m.role, text: m.text.slice(0, 4000) })) }),
      }).catch(() => undefined);
    }
  }, []);

  return { messages, append, hydrated, signedIn, unavailable: hydrated && !isDemoMode() && !signedIn };
}
