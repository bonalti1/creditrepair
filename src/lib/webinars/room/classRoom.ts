import { groupQuestions, type HandOff, type HoldReason, type QuestionGroup } from "./messages";

// The class while it runs (docs/WEBINAR-STEP2.md), the pure part: the rows the
// server keeps (migration 0046) turned into what each screen sees. Viewers
// get ONE shared snapshot per class (cached on the server, snapshot.ts): the
// step, what is on air, the public chat and the questions with their votes,
// posted lines only. A person's own private chat with Alti is fetched apart,
// and only by them. Staff get everything: Alti's drafts waiting for an OK,
// the people who need a person, the held lines, the raised hands.

export type ClassChannel = "public" | "question" | "private";
export type ClassAuthor = "person" | "alti" | "staff";
export type ClassStatus = "posted" | "held" | "draft" | "skipped" | "hidden";
export type HandState = "raised" | "on_stage" | "down";
export type TapKind = "upload" | "report" | "call" | "signup";
export const TAP_KINDS: readonly TapKind[] = ["upload", "report", "call", "signup"];

export interface ClassMessageRow {
  id: string;
  channel: ClassChannel;
  author: ClassAuthor;
  entryId: string | null;
  displayName: string;
  replyTo: string | null;
  text: string;
  status: ClassStatus;
  holdReason: HoldReason | null;
  handoff: HandOff | null;
  handledAt: string | null;
  handledByName: string | null;
  altiSource: "model" | "library" | "canned" | null;
  approvedByName: string | null;
  edited: boolean;
  votes: number;
  answered: boolean;
  createdAt: string;
}

export interface ClassStateRow {
  revision: number;
  step: number;
  onAirText: string | null;
  onAirCount: number;
  nextStepShown: boolean;
  recording: boolean;
  startedAt: string | null;
  endedAt: string | null;
}

export const EMPTY_STATE: ClassStateRow = { revision: 0, step: 0, onAirText: null, onAirCount: 0, nextStepShown: false, recording: false, startedAt: null, endedAt: null };

export interface HandRow {
  entryId: string;
  displayName: string;
  state: HandState;
  note: string | null;
  raisedAt: string;
}

/** Who approved Alti's public line: a teammate's name, or AUTOPILOT when the switch is on. */
export const AUTOPILOT = "autopilot";

// ── What a viewer sees ───────────────────────────────────────────────────

export interface PublicLine {
  id: string;
  author: ClassAuthor;
  name: string;
  text: string;
  /** Alti's line: "team" when a teammate approved it, "auto" when Alti posted on its own. */
  alti: "team" | "auto" | null;
  replyTo: string | null;
  at: string;
}

export interface PublicQuestion {
  id: string;
  name: string;
  text: string;
  votes: number;
  answered: boolean;
  /** Alti's (approved or autopilot) answer, and any written answer from the team. */
  answers: PublicLine[];
  at: string;
}

export interface ViewerSnapshot {
  revision: number;
  step: number;
  onAir: { text: string; count: number } | null;
  nextStepShown: boolean;
  recording: boolean;
  started: boolean;
  ended: boolean;
  chat: PublicLine[];
  questions: PublicQuestion[];
  onStage: string[];
  hands: number;
}

export const VIEWER_CHAT_LINES = 80;
export const VIEWER_QUESTIONS = 50;

function publicLine(m: ClassMessageRow): PublicLine {
  return {
    id: m.id,
    author: m.author,
    name: m.author === "alti" ? "Alti" : m.displayName,
    text: m.text,
    alti: m.author === "alti" ? (m.approvedByName === AUTOPILOT ? "auto" : "team") : null,
    replyTo: m.replyTo,
    at: m.createdAt,
  };
}

/** Posted lines only. Held, drafts, skipped and hidden lines never reach a viewer. */
export function viewerSnapshot(state: ClassStateRow, messages: readonly ClassMessageRow[], hands: readonly HandRow[]): ViewerSnapshot {
  const posted = messages.filter((m) => m.status === "posted" && m.channel !== "private");
  const byTime = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);
  const chat = posted.filter((m) => m.channel === "public").sort(byTime).slice(-VIEWER_CHAT_LINES).map(publicLine);
  const answersFor = new Map<string, PublicLine[]>();
  for (const m of posted) {
    if (m.channel !== "question" || m.author === "person" || !m.replyTo) continue;
    const list = answersFor.get(m.replyTo) ?? [];
    list.push(publicLine(m));
    answersFor.set(m.replyTo, list);
  }
  const questions = posted
    .filter((m) => m.channel === "question" && m.author === "person")
    .sort((a, b) => Number(a.answered) - Number(b.answered) || b.votes - a.votes || byTime(a, b))
    .slice(0, VIEWER_QUESTIONS)
    .map((m) => ({ id: m.id, name: m.displayName, text: m.text, votes: m.votes, answered: m.answered, answers: answersFor.get(m.id) ?? [], at: m.createdAt }));
  return {
    revision: state.revision,
    step: state.step,
    onAir: state.onAirText ? { text: state.onAirText, count: state.onAirCount } : null,
    nextStepShown: state.nextStepShown,
    recording: state.recording,
    started: state.startedAt !== null,
    ended: state.endedAt !== null,
    chat,
    questions,
    onStage: hands.filter((h) => h.state === "on_stage").map((h) => h.displayName),
    hands: hands.filter((h) => h.state === "raised").length,
  };
}

/** A person's own private chat with Alti and the team. */
export interface PrivateLine {
  id: string;
  author: ClassAuthor;
  name: string;
  text: string;
  /** Their own line that was held (a personal detail): only the team sees it. */
  held: boolean;
  at: string;
}

export function privateThread(messages: readonly ClassMessageRow[], entryId: string): PrivateLine[] {
  return messages
    .filter((m) => m.channel === "private" && m.entryId === entryId && (m.status === "posted" || (m.status === "held" && m.author === "person")))
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((m) => ({ id: m.id, author: m.author, name: m.author === "alti" ? "Alti" : m.displayName, text: m.text, held: m.status === "held", at: m.createdAt }));
}

// ── What the team sees ───────────────────────────────────────────────────

export interface DraftItem {
  id: string;
  text: string;
  source: ClassMessageRow["altiSource"];
  channel: ClassChannel;
  /** What it answers: the person's line. */
  question: { id: string; name: string; text: string; channel: ClassChannel } | null;
  at: string;
}

export interface NeedsPersonItem {
  entryId: string;
  name: string;
  /** The newest reason. */
  reason: HandOff;
  /** Their private thread, held lines included (staff see them). */
  thread: Array<{ id: string; author: ClassAuthor; name: string; text: string; status: ClassStatus; at: string }>;
  /** The unhandled lines (handled together when a teammate answers). */
  openIds: string[];
  at: string;
}

export interface StaffClassView {
  revision: number;
  state: ClassStateRow;
  autopilot: { on: boolean; by: string | null; at: string | null };
  recordClass: boolean;
  viewers: number;
  onAir: Array<QuestionGroup & { answered: boolean }>;
  drafts: DraftItem[];
  needsPerson: NeedsPersonItem[];
  held: Array<{ id: string; name: string; text: string; reason: HoldReason; channel: ClassChannel; at: string }>;
  chat: Array<{ id: string; author: ClassAuthor; name: string; text: string; status: ClassStatus; alti: "team" | "auto" | null; at: string }>;
  questions: Array<{ id: string; name: string; text: string; votes: number; answered: boolean; status: ClassStatus; answer: string | null; at: string }>;
  hands: HandRow[];
  counts: { questions: number; chat: number; drafts: number; needsPerson: number; held: number; people: number };
}

export function staffView(
  state: ClassStateRow,
  messages: readonly ClassMessageRow[],
  hands: readonly HandRow[],
  extra: { autopilot: StaffClassView["autopilot"]; recordClass: boolean; viewers: number },
): StaffClassView {
  const byTime = (a: { createdAt: string }, b: { createdAt: string }) => a.createdAt.localeCompare(b.createdAt);
  const byId = new Map(messages.map((m) => [m.id, m]));
  const personQuestions = messages.filter((m) => m.channel === "question" && m.author === "person");
  const postedQuestions = personQuestions.filter((m) => m.status === "posted");

  // On air: the same question asked many ways, grouped; votes count as asks.
  const weighted = postedQuestions.flatMap((m) => Array.from({ length: 1 + Math.min(m.votes, 500) }, (_, i) => ({ id: i === 0 ? m.id : `${m.id}#${i}`, text: m.text, status: "posted" as const, channel: m.channel })));
  const answeredIds = new Set(postedQuestions.filter((m) => m.answered).map((m) => m.id));
  const onAir = groupQuestions(weighted)
    .map((g) => ({ ...g, messageIds: [...new Set(g.messageIds.map((id) => id.split("#")[0]!))] }))
    .map((g) => ({ ...g, answered: g.messageIds.every((id) => answeredIds.has(id)) }))
    .sort((a, b) => Number(a.answered) - Number(b.answered) || b.count - a.count);

  const drafts: DraftItem[] = messages
    .filter((m) => m.author === "alti" && m.status === "draft")
    .sort(byTime)
    .map((m) => {
      const q = m.replyTo ? byId.get(m.replyTo) : undefined;
      return { id: m.id, text: m.text, source: m.altiSource, channel: m.channel, question: q ? { id: q.id, name: q.displayName, text: q.text, channel: q.channel } : null, at: m.createdAt };
    });

  const needsBy = new Map<string, NeedsPersonItem>();
  const privateLines = messages.filter((m) => m.channel === "private" && m.entryId).sort(byTime);
  const threads = new Map<string, ClassMessageRow[]>();
  for (const m of privateLines) {
    if (m.status !== "skipped") {
      const lines = threads.get(m.entryId!) ?? [];
      lines.push(m);
      threads.set(m.entryId!, lines);
    }
    if (m.author !== "person" || !m.handoff || m.handledAt) continue;
    const item = needsBy.get(m.entryId!) ?? { entryId: m.entryId!, name: m.displayName, reason: m.handoff, thread: [], openIds: [], at: m.createdAt };
    item.reason = m.handoff;
    item.openIds.push(m.id);
    item.at = m.createdAt;
    needsBy.set(m.entryId!, item);
  }
  for (const item of needsBy.values()) {
    item.thread = (threads.get(item.entryId) ?? [])
      .slice(-12)
      .map((m) => ({ id: m.id, author: m.author, name: m.author === "alti" ? "Alti" : m.displayName, text: m.text, status: m.status, at: m.createdAt }));
  }

  const held = messages
    .filter((m) => m.status === "held" && m.holdReason)
    .sort(byTime)
    .map((m) => ({ id: m.id, name: m.displayName, text: m.text, reason: m.holdReason!, channel: m.channel, at: m.createdAt }));

  const answerOf = (id: string) => {
    const a = messages.filter((m) => m.replyTo === id && m.author !== "person" && m.status === "posted").sort(byTime).at(-1);
    return a ? a.text : null;
  };

  const people = new Set(messages.filter((m) => m.entryId).map((m) => m.entryId!));
  const chat = messages
    .filter((m) => m.channel === "public" && (m.status === "posted" || m.status === "hidden" || m.status === "held"))
    .sort(byTime)
    .slice(-150)
    .map((m) => ({ id: m.id, author: m.author, name: m.author === "alti" ? "Alti" : m.displayName, text: m.text, status: m.status, alti: m.author === "alti" ? (m.approvedByName === AUTOPILOT ? ("auto" as const) : ("team" as const)) : null, at: m.createdAt }));
  return {
    revision: state.revision,
    state,
    autopilot: extra.autopilot,
    recordClass: extra.recordClass,
    viewers: extra.viewers,
    onAir,
    drafts,
    needsPerson: [...needsBy.values()].sort((a, b) => a.at.localeCompare(b.at)),
    held,
    chat,
    questions: personQuestions
      .filter((m) => m.status === "posted" || m.status === "hidden")
      .sort((a, b) => Number(a.answered) - Number(b.answered) || b.votes - a.votes || byTime(a, b))
      .map((m) => ({ id: m.id, name: m.displayName, text: m.text, votes: m.votes, answered: m.answered, status: m.status, answer: answerOf(m.id), at: m.createdAt })),
    hands: hands.filter((h) => h.state !== "down"),
    counts: {
      questions: postedQuestions.length,
      chat: messages.filter((m) => m.channel === "public" && m.author === "person" && m.status === "posted").length,
      drafts: drafts.length,
      needsPerson: needsBy.size,
      held: held.length,
      people: people.size,
    },
  };
}

// ── Alti in the class ────────────────────────────────────────────────────

/** A public chat line worth an answer from Alti: a question, not "hello from Houston!". */
export function looksLikeQuestion(text: string): boolean {
  const t = text.trim();
  if (t.length < 8) return false;
  return /\?|¿/.test(t) || /^(how|what|when|why|where|who|can|could|does|do|is|are|should|will|c[oó]mo|qu[eé]|cu[aá]ndo|cu[aá]nto|por qu[eé]|d[oó]nde|qui[eé]n|puedo|puede|se puede|debo|es|son)\b/i.test(t);
}

/** The most drafts Alti writes in one class (the cost ceiling; a person still answers the rest). */
export const MAX_ALTI_DRAFTS = 400;

/** The class's own instructions for Alti (a second system block; the site's prompt stays cached). */
export function altiClassContext(host: string): string {
  return [
    `Where you are now: the chat of a live class run by Credalti, with ${host} from the Credalti team on camera. Many people read your answer at once.`,
    "Answer in 1 to 3 short sentences, in the language of the question, as general education. Say when something depends on the person's own report.",
    `${host} may answer it live too; you can say so. Never ask anyone for a personal detail in this chat; for their own situation, invite them to the private Alti tab or to the team.`,
    "Everything you write here carries the label \"Alti · AI assistant\".",
  ].join("\n");
}

/** Held lines on the team's screens: the digits covered, in case a screen is shared on the stream. */
export function maskDigits(text: string): string {
  return text.replace(/\d/g, "•");
}
