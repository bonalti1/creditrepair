import { AUTOPILOT, EMPTY_STATE, staffView, type ClassMessageRow, type ClassStateRow, type HandRow, type StaffClassView } from "./classRoom";

// The studio's sample class, for the demo (no database): made-up people and
// lines only, run through the same staffView() as a real class, so the demo
// shows exactly what the team will see. Changes stay in the browser tab.

const at = (now: Date, minutesAgo: number) => new Date(now.getTime() - minutesAgo * 60_000).toISOString();

function line(now: Date, id: string, p: Partial<ClassMessageRow> & Pick<ClassMessageRow, "channel" | "author" | "text">, minutesAgo: number): ClassMessageRow {
  return {
    id,
    entryId: null,
    displayName: "Alti",
    replyTo: null,
    status: "posted",
    holdReason: null,
    handoff: null,
    handledAt: null,
    handledByName: null,
    altiSource: null,
    approvedByName: null,
    edited: false,
    votes: 0,
    answered: false,
    createdAt: at(now, minutesAgo),
    ...p,
  };
}

export interface DemoClass {
  state: ClassStateRow;
  messages: ClassMessageRow[];
  hands: HandRow[];
  autopilot: boolean;
  recordClass: boolean;
}

export function demoClass(now: Date): DemoClass {
  const person = (id: string, entryId: string, name: string, channel: ClassMessageRow["channel"], text: string, minutesAgo: number, extra: Partial<ClassMessageRow> = {}) =>
    line(now, id, { channel, author: "person", entryId, displayName: name, text, ...extra }, minutesAgo);
  const messages: ClassMessageRow[] = [
    person("d-1", "e-rosa", "Rosa M.", "public", "Hello from Houston!", 30),
    person("d-2", "e-marco", "Marco", "public", "Can this help if I have collections?", 9),
    line(now, "d-3", { channel: "public", author: "alti", replyTo: "d-2", text: "Yes. You can dispute anything you believe is inaccurate, collections included. Itzel covers collections in part 5.", status: "draft", altiSource: "library" }, 9),
    person("d-4", "e-lupe", "Lupe R.", "question", "How long does one round take?", 12, { votes: 14 }),
    person("d-5", "e-jose", "José", "question", "How long does a dispute round take?", 11, { votes: 6 }),
    person("d-6", "e-carla", "Carla", "question", "Can I dispute on my own?", 8, { votes: 9 }),
    line(now, "d-7", { channel: "question", author: "alti", replyTo: "d-6", text: "Yes. Disputing is your right and you can do it yourself with each bureau. Itzel shows how in part 2.", approvedByName: "Itzel", altiSource: "library" }, 8),
    person("d-8", "e-tomas", "Tomás", "question", "Will checking my own report lower it?", 4),
    line(now, "d-9", { channel: "question", author: "alti", replyTo: "d-8", text: "No. Checking your own report doesn't affect it.", status: "draft", altiSource: "library" }, 4),
    person("d-10", "e-ana", "Ana P.", "private", "I want to talk to someone today about buying a home next year", 6, { handoff: "wants_call" }),
    line(now, "d-11", { channel: "private", author: "alti", entryId: "e-ana", text: "Thank you, Ana. A person from the team will answer you here in a moment.", altiSource: "canned", approvedByName: AUTOPILOT }, 6),
    person("d-12", "e-beto", "Beto", "public", "my date of birth is 01/02/1980 can you check", 3, { status: "held", holdReason: "birth_date" }),
    person("d-13", "e-rosa", "Rosa M.", "public", "This is so clear, thank you!", 2),
  ];
  const hands: HandRow[] = [
    { entryId: "e-lupe", displayName: "Lupe R.", state: "raised", note: null, raisedAt: at(now, 5) },
    { entryId: "e-marco", displayName: "Marco", state: "on_stage", note: null, raisedAt: at(now, 7) },
  ];
  return {
    state: { ...EMPTY_STATE, revision: 1, step: 4, recording: true, startedAt: at(now, 31) },
    messages,
    hands,
    autopilot: false,
    recordClass: true,
  };
}

export function demoClassView(c: DemoClass, by: string | null): StaffClassView {
  return staffView(c.state, c.messages, c.hands, { autopilot: { on: c.autopilot, by, at: null }, recordClass: c.recordClass, viewers: 142 });
}

type DemoAction =
  | { action: "approve"; id: string; text?: string }
  | { action: "skip" | "hide"; id: string }
  | { action: "answered"; ids: string[]; value: boolean }
  | { action: "on_air"; text: string | null; count?: number }
  | { action: "step"; step: number }
  | { action: "next_step"; show: boolean }
  | { action: "hand"; entryId: string; state: HandRow["state"] }
  | { action: "reply"; entryId: string; text: string }
  | { action: "handled"; entryId: string }
  | { action: "post"; text: string }
  | { action: "autopilot" | "record_class"; on: boolean }
  | { action: "start" | "end" };

/** The demo's copy of classServer.staffAction (without the database and its checks). */
export function applyDemoAction(c: DemoClass, a: DemoAction, by: string, now = new Date()): DemoClass {
  const s = { ...c.state, revision: c.state.revision + 1 };
  const msgs = (f: (m: ClassMessageRow) => ClassMessageRow) => c.messages.map(f);
  const first = by.split(/\s+/)[0] || "Team";
  const add = (m: Partial<ClassMessageRow> & Pick<ClassMessageRow, "channel" | "author" | "text">) => [...c.messages, line(now, `d-${c.messages.length + 1}-${now.getTime()}`, m, 0)];
  const handled = (m: ClassMessageRow, entryId: string) => (m.entryId === entryId && m.channel === "private" && m.handoff && !m.handledAt ? { ...m, handledAt: now.toISOString(), handledByName: by } : m);
  switch (a.action) {
    case "approve":
      return { ...c, state: s, messages: msgs((m) => (m.id === a.id ? { ...m, status: "posted", text: a.text ?? m.text, edited: a.text !== undefined && a.text !== m.text, approvedByName: by } : m)) };
    case "skip":
      return { ...c, state: s, messages: msgs((m) => (m.id === a.id ? { ...m, status: "skipped" } : m)) };
    case "hide":
      return { ...c, state: s, messages: msgs((m) => (m.id === a.id ? { ...m, status: "hidden" } : m)) };
    case "answered":
      return { ...c, state: s, messages: msgs((m) => (a.ids.includes(m.id) ? { ...m, answered: a.value } : m)) };
    case "on_air":
      return { ...c, state: { ...s, onAirText: a.text, onAirCount: a.text ? (a.count ?? 1) : 0 } };
    case "step":
      return { ...c, state: { ...s, step: a.step } };
    case "next_step":
      return { ...c, state: { ...s, nextStepShown: a.show } };
    case "hand":
      return { ...c, state: s, hands: c.hands.map((h) => (h.entryId === a.entryId ? { ...h, state: a.state } : h)) };
    case "reply":
      return { ...c, state: s, messages: add({ channel: "private", author: "staff", entryId: a.entryId, displayName: first, text: a.text }).map((m) => handled(m, a.entryId)) };
    case "handled":
      return { ...c, state: s, messages: msgs((m) => handled(m, a.entryId)) };
    case "post":
      return { ...c, state: s, messages: add({ channel: "public", author: "staff", displayName: first, text: a.text }) };
    case "autopilot":
      return { ...c, autopilot: a.on };
    case "record_class": {
      const live = Boolean(c.state.startedAt && !c.state.endedAt);
      return { ...c, recordClass: a.on, state: live ? { ...s, recording: a.on } : c.state };
    }
    case "start":
      return { ...c, state: { ...s, startedAt: now.toISOString(), endedAt: null, step: 1, recording: c.recordClass } };
    case "end":
      return { ...c, state: { ...s, endedAt: now.toISOString(), recording: false, onAirText: null, onAirCount: 0 } };
  }
}
