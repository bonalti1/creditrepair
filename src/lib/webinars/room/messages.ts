import { containsTaxpayerNumber } from "../../aftercare/itin";

// Messages in a live class (docs/WEBINAR-PLAN.md, step 4; the mockups' "Alti
// inbox"): the public chat everyone sees, questions for the host, and a
// private chat between one person, Alti and the team.
//
// The rules, all checked here before anything is stored or shown:
//   - personal details are HELD before anyone else sees them: a Social
//     Security or ITIN number, an account-like number (8+ digits), a date of
//     birth, or a score ("my score is 580"). A held message is visible to the
//     team only, and the person is invited to the private chat;
//   - in the public chat a person's message posts at once; Alti never posts
//     there on its own: it DRAFTS, and a teammate approves (or edits, or
//     skips). An approved line is labelled "Alti · AI · approved by team";
//   - in the private chat Alti answers directly (labelled as AI), but anything
//     that would change a file, book a call or answer someone upset goes to
//     "Needs a person";
//   - the same question asked many times is grouped for the host ("On air").

export type Channel = "public" | "question" | "private";

export type HoldReason = "taxpayer_number" | "account_number" | "birth_date" | "score";

/** Why a person's text is held, or null when it can be shown. */
export function holdReason(text: string): HoldReason | null {
  if (containsTaxpayerNumber(text)) return "taxpayer_number";
  if (/\d{8,}/.test(text.replace(/[\s.-]/g, ""))) return "account_number";
  if (/\b(born|birthday|dob|date of birth|nac[ií]|fecha de nacimiento|cumplea[ñn]os)\b[^\n]{0,24}\b\d{1,2}[/-]\d{1,2}[/-]\d{2,4}\b/i.test(text)) return "birth_date";
  if (/\b(score|puntaje|puntuaci[oó]n)\b[^.\d\n]{0,24}\b[3-8]\d{2}\b|\b[3-8]\d{2}\b[^.\d\n]{0,12}\b(score|puntaje|puntos)\b/i.test(text)) return "score";
  return null;
}

export type Visibility = "everyone" | "staff" | "person_and_staff";

export type MessageStatus = "posted" | "held" | "draft" | "skipped";

export interface RoomMessage {
  id: string;
  channel: Channel;
  author: "person" | "alti" | "staff";
  /** The person's id for their own messages and private chat; null for public lines by staff. */
  personId: string | null;
  text: string;
  status: MessageStatus;
  visibility: Visibility;
  holdReason: HoldReason | null;
  /** Who approved an Alti line for the public chat. */
  approvedBy: string | null;
  at: string;
}

const MAX_CHARS = 500;
const clean = (t: string) => t.replace(/\s+/g, " ").trim().slice(0, MAX_CHARS);

/** A person's message, routed: posted, or held for the team. */
export function personMessage(id: string, channel: Channel, personId: string, text: string, now: Date): RoomMessage {
  const body = clean(text);
  const reason = holdReason(body);
  const visibility: Visibility = reason ? "staff" : channel === "public" ? "everyone" : channel === "private" ? "person_and_staff" : "staff";
  return { id, channel, author: "person", personId, text: body, status: reason ? "held" : "posted", visibility, holdReason: reason, approvedBy: null, at: now.toISOString() };
}

/**
 * Alti's line. In the public chat it is a draft only the team sees; in the
 * private chat it goes straight to the person. Refused (null) when the line
 * itself would carry a personal detail or promise a result.
 */
export function altiMessage(id: string, channel: "public" | "private", personId: string | null, text: string, now: Date): RoomMessage | null {
  const body = clean(text);
  if (!body || holdReason(body) || promisesResult(body)) return null;
  const draft = channel === "public";
  return {
    id,
    channel,
    author: "alti",
    personId,
    text: body,
    status: draft ? "draft" : "posted",
    visibility: draft ? "staff" : "person_and_staff",
    holdReason: null,
    approvedBy: null,
    at: now.toISOString(),
  };
}

/** Alti never promises a result, a score or a deletion. */
export function promisesResult(text: string): boolean {
  return /\b(guarantee[ds]?|we will (remove|delete|fix)|will be (removed|deleted)|you('ll| will) (get|reach|have) (a )?\d{3}|garantiza(mos|do)?|vamos a (borrar|eliminar|quitar)|ser[aá]n? (borrad|eliminad)|llegar[aá]s? a \d{3})\b/i.test(text);
}

export type ApprovalResult = { ok: true; message: RoomMessage } | { ok: false; why: "not_a_draft" | "not_allowed" | "edit_refused" };

/** A teammate approves Alti's draft for the public chat, maybe with their own edit. */
export function approveDraft(draft: RoomMessage, staffId: string, canModerate: boolean, edited?: string): ApprovalResult {
  if (!canModerate) return { ok: false, why: "not_allowed" };
  if (draft.author !== "alti" || draft.status !== "draft") return { ok: false, why: "not_a_draft" };
  const text = edited === undefined ? draft.text : clean(edited);
  if (!text || holdReason(text) || promisesResult(text)) return { ok: false, why: "edit_refused" };
  return { ok: true, message: { ...draft, text, status: "posted", visibility: "everyone", approvedBy: staffId } };
}

export function skipDraft(draft: RoomMessage): RoomMessage {
  return draft.status === "draft" ? { ...draft, status: "skipped" } : draft;
}

/** What a viewer may see: everyone sees posted public lines; a person also sees their own private chat. */
export function visibleTo(message: RoomMessage, viewer: { personId: string | null; staff: boolean }): boolean {
  if (viewer.staff) return true;
  if (message.status !== "posted") return false;
  if (message.visibility === "everyone") return true;
  if (message.visibility === "person_and_staff") return message.personId !== null && message.personId === viewer.personId;
  return false;
}

// ── Needs a person ──

export type HandOff = "wants_call" | "upset" | "file_change" | "held_detail";

/** Private messages Alti must hand to a person instead of answering alone. */
export function handOffFor(message: Pick<RoomMessage, "text" | "status" | "author">): HandOff | null {
  if (message.author !== "person") return null;
  if (message.status === "held") return "held_detail";
  const t = message.text;
  if (/\b(talk|speak|call|llam(a|ar|en)|hablar)\b.{0,30}\b(someone|person|human|agent|alguien|persona|asesor)\b|\b(call me|ll[aá]mame|ll[aá]menme)\b/i.test(t)) return "wants_call";
  if (/\b(scam|fraud|refund|charged me|lawyer|sue|complain|estafa|fraude|reembolso|me cobraron|abogado|demand(a|ar)|queja)\b/i.test(t)) return "upset";
  if (/\b(change|update|cancel|delete|remove)\b.{0,20}\b(my|mi|mis)\b.{0,20}\b(file|account|address|plan|letter|dispute|expediente|cuenta|direcci[oó]n|carta|disputa)\b/i.test(t)) return "file_change";
  return null;
}

// ── On air: the same question asked many times ──

const STOP = new Set(
  "a an the is are do does did can could i my me to of for in on it this that how what when will would be with you your and or if about there have has get yo mi me el la los las un una de del en que como cuando es son puedo puede para por con se lo si hay tengo".split(" "),
);

export function questionWords(text: string): Set<string> {
  const words = text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOP.has(w));
  return new Set(words.map((w) => (w.length > 4 && w.endsWith("s") ? w.slice(0, -1) : w)));
}

function similarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let both = 0;
  for (const w of a) if (b.has(w)) both += 1;
  return both / Math.min(a.size, b.size);
}

export interface QuestionGroup {
  /** The first wording seen, shown on screen. */
  text: string;
  count: number;
  messageIds: string[];
}

/** Groups posted questions that share most of their words; most asked first. */
export function groupQuestions(messages: readonly Pick<RoomMessage, "id" | "text" | "status" | "channel">[], threshold = 0.6): QuestionGroup[] {
  const groups: Array<QuestionGroup & { words: Set<string> }> = [];
  for (const m of messages) {
    if (m.status !== "posted" || m.channel !== "question") continue;
    const words = questionWords(m.text);
    const g = groups.find((x) => similarity(x.words, words) >= threshold);
    if (g) {
      g.count += 1;
      g.messageIds.push(m.id);
      for (const w of words) g.words.add(w);
    } else groups.push({ text: m.text, count: 1, messageIds: [m.id], words });
  }
  return groups.sort((a, b) => b.count - a.count).map(({ text, count, messageIds }) => ({ text, count, messageIds }));
}
