// «Show score history to clients» (migration 0050, docs/BRAND.md «Score
// history», decided by the owner on 2026-12-11).
//
// On (the default, so the owner sees the feature at once): the client's Home
// shows "Your score history" below their current scores: a chart and a
// date-by-date table with each bureau's starting score, current score and
// change, always with the source note and the disclaimer.
// Off: the client's Home goes back to the plain current numbers only.
//
// The team always sees the history on the client's page, whatever the switch
// says. Who changed it and when is recorded (the database; in the demo, this
// browser's cookie), like «Offer Credalti DIY to the public» (diyLaunch.ts).
//
// Plain functions, no React, safe in the browser.

/** The demo's copy of the switch: per browser, like the rest of the demo. */
export const SCORE_HISTORY_DEMO_COOKIE = "demo_score_history";

export interface ScoreHistoryChange {
  shown: boolean;
  at: string;
  by: string;
}

export interface ScoreHistorySetting {
  /** True unless an administrator turned it off. */
  shown: boolean;
  /** The newest change, if any (who and when). */
  last: ScoreHistoryChange | null;
  /** Newest first. */
  history: ScoreHistoryChange[];
}

/** No record: on. */
export const SCORE_HISTORY_DEFAULT: ScoreHistorySetting = { shown: true, last: null, history: [] };

export function scoreHistorySetting(changes: readonly ScoreHistoryChange[]): ScoreHistorySetting {
  const history = [...changes].sort((a, b) => b.at.localeCompare(a.at));
  const last = history[0] ?? null;
  return { shown: last ? last.shown : true, last, history };
}

/** The demo cookie's value: on or off, then when and who. */
export function encodeDemoScoreHistoryCookie(change: ScoreHistoryChange): string {
  return encodeURIComponent(JSON.stringify({ s: change.shown ? 1 : 0, at: change.at, by: change.by.slice(0, 40) }));
}

export function parseDemoScoreHistoryCookie(raw: string | null | undefined): ScoreHistorySetting {
  if (!raw) return SCORE_HISTORY_DEFAULT;
  try {
    const v = JSON.parse(decodeURIComponent(raw)) as { s?: unknown; at?: unknown; by?: unknown };
    if (v.s !== 0 && v.s !== 1) return SCORE_HISTORY_DEFAULT;
    const at = typeof v.at === "string" && !Number.isNaN(Date.parse(v.at)) ? v.at : new Date(0).toISOString();
    const change = { shown: v.s === 1, at, by: typeof v.by === "string" && v.by.trim() ? v.by.trim().slice(0, 40) : "Equipo" };
    return { shown: change.shown, last: change, history: [change] };
  } catch {
    return SCORE_HISTORY_DEFAULT;
  }
}

/** This browser's demo switch (document.cookie). On when nothing is saved or outside a browser. */
export function readDemoScoreHistorySetting(): ScoreHistorySetting {
  if (typeof document === "undefined") return SCORE_HISTORY_DEFAULT;
  const raw = document.cookie
    .split("; ")
    .find((c) => c.startsWith(`${SCORE_HISTORY_DEMO_COOKIE}=`))
    ?.slice(SCORE_HISTORY_DEMO_COOKIE.length + 1);
  return parseDemoScoreHistoryCookie(raw);
}

export function writeDemoScoreHistorySetting(change: ScoreHistoryChange): void {
  document.cookie = `${SCORE_HISTORY_DEMO_COOKIE}=${encodeDemoScoreHistoryCookie(change)}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`;
}

// ── Words (the console) ──────────────────────────────────────────────────

export const SCORE_HISTORY_SETTING_TEXT = {
  title: { en: "Show score history to clients", es: "Mostrar el historial de puntajes a los clientes" },
  on: { en: "On · clients see it", es: "Encendido · los clientes lo ven" },
  off: { en: "Off · current numbers only", es: "Apagado · solo los números actuales" },
  whatOn: {
    en: "On: the client's Home shows «Your score history» under their current scores: a chart and a table with each bureau's starting score, current score and change. Always with the source (VantageScore 3.0 per the monitoring service) and the note that scores change for many reasons and nobody can promise a change.",
    es: "Encendido: el Inicio del cliente muestra «Tu historial de puntajes» debajo de sus puntajes actuales: una gráfica y una tabla con el puntaje inicial, el actual y el cambio de cada buró. Siempre con la fuente (VantageScore 3.0 según el servicio de monitoreo) y la nota de que los puntajes cambian por muchas razones y nadie puede prometer un cambio.",
  },
  whatOff: {
    en: "Off: the client's Home shows only each bureau's current number, as before.",
    es: "Apagado: el Inicio del cliente muestra solo el número actual de cada buró, como antes.",
  },
  always: {
    en: "Either way the team sees the history on each client's page. Never in ads, WhatsApp messages or the website. It changes at once, no redeploy.",
    es: "En los dos casos el equipo ve el historial en la página de cada cliente. Nunca en anuncios, mensajes de WhatsApp ni el sitio. Cambia al momento, sin volver a publicar.",
  },
  turnOn: { en: "Turn on: show the history", es: "Encender: mostrar el historial" },
  turnOff: { en: "Turn off: current numbers only", es: "Apagar: solo los números actuales" },
  changed: {
    en: (on: boolean, by: string, at: string) => `${on ? "Turned on" : "Turned off"} by ${by}, ${at}.`,
    es: (on: boolean, by: string, at: string) => `${on ? "Encendido" : "Apagado"} por ${by}, ${at}.`,
  },
  never: { en: "Never changed: on since the owner asked for it (Dec 11, 2026).", es: "Nunca se cambió: encendido desde que el dueño lo pidió (11 dic 2026)." },
  demo: {
    en: "Demo: the switch is kept in this browser; the client app in this browser follows it.",
    es: "Demo: el interruptor se guarda en este navegador; la app del cliente en este navegador lo sigue.",
  },
} as const;
