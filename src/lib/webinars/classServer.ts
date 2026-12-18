import type { SupabaseClient } from "@supabase/supabase-js";
import { allPages } from "../live/paging";
import { replyLanguage } from "../coach/language";
import { checkClaimGuardrails } from "../compliance/guardrails";
import type { AskReply } from "../site/askAlti";
import type { AskTurn } from "../site/askAltiServer";
import { altiClassContext, AUTOPILOT, EMPTY_STATE, looksLikeQuestion, MAX_ALTI_DRAFTS, privateThread, staffView, viewerSnapshot, type ClassChannel, type ClassMessageRow, type ClassStateRow, type HandRow, type HandState, type PrivateLine, type StaffClassView, type TapKind, type ViewerSnapshot } from "./room/classRoom";
import { CLASS_COPY } from "./room/classCopy";
import { readPass } from "./room/door";
import { handOffFor, holdReason, personMessage, promisesResult } from "./room/messages";
import { SnapshotCache } from "./room/snapshot";
import type { Webinar } from "./types";

// The live class on the server (migration 0046, room/classRoom.ts). Writes go
// through the service role after the route's checks: a viewer is the room
// entry their pass names (the door's cookie, never a phone); a teammate has
// webinars.view (moderate) or webinars.manage (run the show).
//
// Load: hundreds of phones ask for the class every few seconds. Each server
// keeps one snapshot per class (room/snapshot.ts SnapshotCache): it reads the
// class's revision at most once a second and rebuilds only when it moved, so
// the database sees about one small read a second per class, not one per phone.

type Row = Record<string, unknown>;
type Db = SupabaseClient;
export type Ask = (messages: readonly AskTurn[], locale: "en" | "es", opts: { where: string; context?: string }) => Promise<AskReply>;

const iso = (v: unknown) => (v ? new Date(String(v)).toISOString() : null);

function messageFromRow(r: Row): ClassMessageRow {
  return {
    id: String(r.id),
    channel: r.channel as ClassChannel,
    author: r.author as ClassMessageRow["author"],
    entryId: (r.entry_id as string | null) ?? null,
    displayName: String(r.display_name ?? ""),
    replyTo: (r.reply_to as string | null) ?? null,
    text: String(r.text ?? ""),
    status: r.status as ClassMessageRow["status"],
    holdReason: (r.hold_reason as ClassMessageRow["holdReason"]) ?? null,
    handoff: (r.handoff as ClassMessageRow["handoff"]) ?? null,
    handledAt: iso(r.handled_at),
    handledByName: (r.handled_by_name as string | null) ?? null,
    altiSource: (r.alti_source as ClassMessageRow["altiSource"]) ?? null,
    approvedByName: (r.approved_by_name as string | null) ?? null,
    edited: r.edited === true,
    votes: Number(r.votes ?? 0),
    answered: r.answered === true,
    createdAt: iso(r.created_at) ?? "",
  };
}

function stateFromRow(r: Row | null): ClassStateRow {
  if (!r) return EMPTY_STATE;
  return {
    revision: Number(r.revision ?? 0),
    step: Number(r.step ?? 0),
    onAirText: (r.on_air_text as string | null) ?? null,
    onAirCount: Number(r.on_air_count ?? 0),
    nextStepShown: r.next_step_shown === true,
    recording: r.recording === true,
    startedAt: iso(r.started_at),
    endedAt: iso(r.ended_at),
  };
}

function handFromRow(r: Row): HandRow {
  return { entryId: String(r.entry_id), displayName: String(r.display_name ?? ""), state: r.state as HandState, note: (r.note as string | null) ?? null, raisedAt: iso(r.raised_at) ?? "" };
}

async function must<T>(p: PromiseLike<{ data: T | null; error: { message: string; code?: string } | null }>, what: string): Promise<T | null> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

// ── Reading ──────────────────────────────────────────────────────────────

export async function readRevision(db: Db, webinarId: string): Promise<number> {
  const row = await must(db.from("webinar_class_state").select("revision").eq("webinar_id", webinarId).maybeSingle(), "webinar_class_state");
  return row ? Number((row as Row).revision ?? 0) : 0;
}

async function readAll(db: Db, webinarId: string, opts: { includePrivate: boolean }) {
  // Retain older questions, drafts and private handoffs even when a busy
  // chat has already passed the REST page limit. No private row is loaded
  // into the shared viewer snapshot.
  const [state, messages, hands] = await Promise.all([
    must(db.from("webinar_class_state").select("*").eq("webinar_id", webinarId).maybeSingle(), "webinar_class_state"),
    allPages("id", async (after, limit) => {
      let q = db.from("webinar_class_messages").select("*").eq("webinar_id", webinarId);
      if (!opts.includePrivate) q = q.neq("channel", "private").eq("status", "posted");
      if (after) q = q.gt("id", after);
      return await must(q.order("id").limit(limit), "webinar_class_messages") ?? [];
    }),
    allPages("entry_id", async (after, limit) => {
      let q = db.from("webinar_class_hands").select("*").eq("webinar_id", webinarId).neq("state", "down");
      if (after) q = q.gt("entry_id", after);
      return await must(q.order("entry_id").limit(limit), "webinar_class_hands") ?? [];
    }),
  ]);
  return { state: stateFromRow(state as Row | null),
    messages: messages.map(messageFromRow).sort((a,b) => a.createdAt.localeCompare(b.createdAt)),
    hands: hands.map(handFromRow).sort((a,b) => a.raisedAt.localeCompare(b.raisedAt)) };
}

export async function loadViewerSnapshot(db: Db, webinarId: string): Promise<ViewerSnapshot> {
  const { state, messages, hands } = await readAll(db, webinarId, { includePrivate: false });
  return viewerSnapshot(state, messages, hands);
}

// One cache per class on this server.
const caches = new Map<string, SnapshotCache<ViewerSnapshot>>();

export function viewerCache(db: Db, webinarId: string, now: () => number = Date.now): SnapshotCache<ViewerSnapshot> {
  let cache = caches.get(webinarId);
  if (!cache) {
    cache = new SnapshotCache<ViewerSnapshot>({ readRevision: () => readRevision(db, webinarId), load: () => loadViewerSnapshot(db, webinarId), revisionTtlMs: 1000, now });
    caches.set(webinarId, cache);
  }
  return cache;
}

/** A teammate changed something on this server: viewers here see it on their next poll. */
export function invalidateViewers(webinarId: string): void {
  caches.get(webinarId)?.invalidate();
}

// Who is watching, counted on this server from the viewers' polls (no write per poll).
const seen = new Map<string, Map<string, number>>();
const SEEN_MS = 20_000;

export function markSeen(webinarId: string, entryId: string, now = Date.now()): void {
  let m = seen.get(webinarId);
  if (!m) seen.set(webinarId, (m = new Map()));
  m.set(entryId, now);
}

export function viewersNow(webinarId: string, now = Date.now()): number {
  const m = seen.get(webinarId);
  if (!m) return 0;
  let n = 0;
  for (const [id, at] of m) {
    if (now - at < SEEN_MS) n += 1;
    else m.delete(id);
  }
  return n;
}

export async function loadPrivateThread(db: Db, webinarId: string, entryId: string): Promise<PrivateLine[]> {
  const rows = await must(db.from("webinar_class_messages").select("*").eq("webinar_id", webinarId).eq("channel", "private").eq("entry_id", entryId).order("created_at", { ascending: false }).limit(200), "webinar_class_messages");
  return privateThread(((rows as Row[] | null) ?? []).reverse().map(messageFromRow), entryId);
}

export async function readAutopilot(db: Db): Promise<StaffClassView["autopilot"]> {
  const row = await must(db.from("team_settings").select("class_alti_autopilot, class_alti_autopilot_by, class_alti_autopilot_at").eq("id", true).maybeSingle(), "team_settings");
  const r = (row as Row | null) ?? {};
  return { on: r.class_alti_autopilot === true, by: (r.class_alti_autopilot_by as string | null) ?? null, at: iso(r.class_alti_autopilot_at) };
}

export async function loadStaffView(db: Db, webinar: Pick<Webinar, "id" | "recordClass">): Promise<StaffClassView> {
  const [{ state, messages, hands }, autopilot] = await Promise.all([readAll(db, webinar.id, { includePrivate: true }), readAutopilot(db)]);
  return staffView(state, messages, hands, { autopilot, recordClass: webinar.recordClass, viewers: viewersNow(webinar.id) });
}

// ── The viewer ───────────────────────────────────────────────────────────

export interface ClassPerson {
  entryId: string;
  firstName: string;
  locale: "en" | "es";
}

/** The person the door's cookie names, for this class only, or null. */
export async function personFromCookie(db: Db, webinarId: string, cookie: string | null | undefined, secret: string | undefined): Promise<ClassPerson | null> {
  const pass = readPass(cookie ?? null, webinarId, secret);
  if (!pass || pass.kind !== "entry") return null;
  const row = await must(db.from("webinar_room_entries").select("id, first_name, locale").eq("id", pass.id).eq("webinar_id", webinarId).maybeSingle(), "webinar_room_entries");
  if (!row) return null;
  const r = row as Row;
  return { entryId: String(r.id), firstName: String(r.first_name ?? "").split(/\s+/)[0] ?? "", locale: r.locale === "en" ? "en" : "es" };
}

async function insertLine(db: Db, row: Row): Promise<ClassMessageRow> {
  const data = await must(db.from("webinar_class_messages").insert(row).select("*").single(), "webinar_class_messages");
  return messageFromRow(data as unknown as Row);
}

export type PostResult = { ok: true; id: string; held: boolean; altiDue: boolean } | { ok: false; why: "empty" | "ended" | "too_many" };

/** A question or a public chat line. Held lines (a personal detail) only the team sees. */
export async function postLine(db: Db, webinarId: string, person: ClassPerson, channel: "public" | "question", text: string, now = new Date()): Promise<PostResult> {
  const m = personMessage("x", channel, person.entryId, text, now);
  if (!m.text) return { ok: false, why: "empty" };
  const state = await must(db.from("webinar_class_state").select("ended_at").eq("webinar_id", webinarId).maybeSingle(), "webinar_class_state");
  if (state && (state as Row).ended_at) return { ok: false, why: "ended" };
  // Slow mode: at most 6 lines a minute per person.
  const since = new Date(now.getTime() - 60_000).toISOString();
  const { count } = await db.from("webinar_class_messages").select("id", { count: "exact", head: true }).eq("webinar_id", webinarId).eq("entry_id", person.entryId).gte("created_at", since);
  if ((count ?? 0) >= 6) return { ok: false, why: "too_many" };
  const line = await insertLine(db, { webinar_id: webinarId, channel, author: "person", entry_id: person.entryId, display_name: person.firstName.slice(0, 60) || "—", text: m.text, status: m.status === "held" ? "held" : "posted", hold_reason: m.holdReason, created_at: now.toISOString() });
  const altiDue = line.status === "posted" && (channel === "question" || looksLikeQuestion(line.text));
  return { ok: true, id: line.id, held: line.status === "held", altiDue };
}

/**
 * Alti's answer to a posted question or chat line. A draft for the team to
 * approve, or posted at once when the team turned the autopilot on. Only an
 * answer from the model or the site's own library; "I don't know" and
 * off-topic lines are not drafted (a person answers those). Never twice for
 * the same line, never past the class's ceiling.
 */
export async function draftAltiAnswer(db: Db, webinar: Pick<Webinar, "id" | "host">, lineId: string, ask: Ask, now = new Date()): Promise<"drafted" | "posted" | "skipped"> {
  const line = await must(db.from("webinar_class_messages").select("*").eq("id", lineId).eq("webinar_id", webinar.id).maybeSingle(), "webinar_class_messages");
  if (!line) return "skipped";
  const q = messageFromRow(line as Row);
  if (q.author !== "person" || q.status !== "posted" || q.channel === "private") return "skipped";
  const { count: already } = await db.from("webinar_class_messages").select("id", { count: "exact", head: true }).eq("reply_to", q.id).eq("author", "alti");
  if ((already ?? 0) > 0) return "skipped";
  const { count: total } = await db.from("webinar_class_messages").select("id", { count: "exact", head: true }).eq("webinar_id", webinar.id).eq("author", "alti").neq("channel", "private");
  if ((total ?? 0) >= MAX_ALTI_DRAFTS) return "skipped";

  const host = (webinar.host || "").split(/\s+/)[0] || "our team";
  const locale = replyLanguage(q.text, "es");
  const reply = await ask([{ role: "user", content: q.text }], locale, { where: "class:alti-draft", context: altiClassContext(host) });
  if (reply.source !== "model" && reply.source !== "library") return "skipped";
  const text = reply.reply.replace(/\s+/g, " ").trim().slice(0, 1200);
  if (!text || holdReason(text) || promisesResult(text)) return "skipped";
  const autopilot = (await readAutopilot(db)).on;
  await insertLine(db, {
    webinar_id: webinar.id,
    channel: q.channel,
    author: "alti",
    entry_id: null,
    display_name: "Alti",
    reply_to: q.id,
    text,
    status: autopilot ? "posted" : "draft",
    alti_source: reply.source,
    approved_by_name: autopilot ? AUTOPILOT : null,
    created_at: now.toISOString(),
  });
  return autopilot ? "posted" : "drafted";
}

/**
 * The private Alti tab: the person's line, then Alti's answer, at once. What
 * Alti must not handle alone (a call, someone upset, a change to their file,
 * a personal detail) goes to "Needs a person" with a short holding answer.
 */
export async function privateChat(db: Db, webinar: Pick<Webinar, "id" | "host">, person: ClassPerson, text: string, ask: Ask, now = new Date()): Promise<{ ok: true; thread: PrivateLine[] } | { ok: false; why: "empty" | "too_many" }> {
  const m = personMessage("x", "private", person.entryId, text, now);
  if (!m.text) return { ok: false, why: "empty" };
  const since = new Date(now.getTime() - 60_000).toISOString();
  const { count } = await db.from("webinar_class_messages").select("id", { count: "exact", head: true }).eq("webinar_id", webinar.id).eq("entry_id", person.entryId).gte("created_at", since);
  if ((count ?? 0) >= 6) return { ok: false, why: "too_many" };

  const handoff = handOffFor({ text: m.text, status: m.status, author: "person" });
  const history = await loadPrivateThread(db, webinar.id, person.entryId);
  await insertLine(db, {
    webinar_id: webinar.id,
    channel: "private",
    author: "person",
    entry_id: person.entryId,
    display_name: person.firstName.slice(0, 60) || "—",
    text: m.text,
    status: m.status === "held" ? "held" : "posted",
    hold_reason: m.holdReason,
    handoff,
    created_at: now.toISOString(),
  });
  const host = (webinar.host || "").split(/\s+/)[0] || "our team";
  const locale = replyLanguage(m.text, person.locale);
  let answer: { text: string; source: "model" | "library" | "canned" };
  if (handoff) {
    answer = { text: CLASS_COPY[locale].handoffReply(host), source: "canned" };
  } else {
    const turns: AskTurn[] = [...history.filter((l) => !l.held).slice(-6).map((l) => ({ role: l.author === "person" ? ("user" as const) : ("assistant" as const), content: l.text })), { role: "user", content: m.text }];
    const reply = await ask(turns, locale, { where: "class:alti-private", context: altiClassContext(host) + "\nThis is the person's PRIVATE chat with you; only they and the team see it." });
    answer = { text: reply.reply, source: reply.source === "model" ? "model" : reply.source === "library" ? "library" : "canned" };
  }
  const safe = answer.text && !holdReason(answer.text) && !promisesResult(answer.text) ? answer : { text: CLASS_COPY[locale].handoffReply(host), source: "canned" as const };
  await insertLine(db, { webinar_id: webinar.id, channel: "private", author: "alti", entry_id: person.entryId, display_name: "Alti", text: safe.text.slice(0, 1200), status: "posted", alti_source: safe.source, created_at: new Date(now.getTime() + 1).toISOString() });
  return { ok: true, thread: await loadPrivateThread(db, webinar.id, person.entryId) };
}

/** One vote per person per question; voting again takes it back. */
export async function vote(db: Db, webinarId: string, person: ClassPerson, messageId: string, on: boolean): Promise<boolean> {
  const target = await must(db.from("webinar_class_messages").select("id, channel, status, author").eq("id", messageId).eq("webinar_id", webinarId).maybeSingle(), "webinar_class_messages");
  const t = target as Row | null;
  if (!t || t.channel !== "question" || t.status !== "posted" || t.author !== "person") return false;
  if (on) {
    const { error } = await db.from("webinar_class_votes").insert({ message_id: messageId, entry_id: person.entryId });
    if (error && error.code !== "23505") throw new Error(`webinar_class_votes: ${error.message}`);
  } else {
    const { error } = await db.from("webinar_class_votes").delete().eq("message_id", messageId).eq("entry_id", person.entryId);
    if (error) throw new Error(`webinar_class_votes: ${error.message}`);
  }
  return true;
}

export async function raiseHand(db: Db, webinarId: string, person: ClassPerson, raise: boolean, now = new Date()): Promise<void> {
  const existing = await must(db.from("webinar_class_hands").select("state").eq("webinar_id", webinarId).eq("entry_id", person.entryId).maybeSingle(), "webinar_class_hands");
  const at = now.toISOString();
  if (!existing) {
    if (!raise) return;
    await must(db.from("webinar_class_hands").insert({ webinar_id: webinarId, entry_id: person.entryId, display_name: person.firstName.slice(0, 60) || "—", state: "raised", raised_at: at, updated_at: at }), "webinar_class_hands");
    return;
  }
  const state = (existing as Row).state;
  // On stage, a person may step down; only the team brings them up.
  const next = raise ? (state === "on_stage" ? "on_stage" : "raised") : "down";
  await must(db.from("webinar_class_hands").update({ state: next, ...(raise && state === "down" ? { raised_at: at } : {}), updated_at: at, updated_by_name: null }).eq("webinar_id", webinarId).eq("entry_id", person.entryId), "webinar_class_hands");
}

export async function recordTap(db: Db, webinarId: string, person: ClassPerson, kind: TapKind): Promise<void> {
  const { error } = await db.from("webinar_class_taps").insert({ webinar_id: webinarId, entry_id: person.entryId, kind });
  if (error && error.code !== "23505") throw new Error(`webinar_class_taps: ${error.message}`);
}

// ── The team ─────────────────────────────────────────────────────────────

export type StaffAction =
  | { action: "approve"; id: string; text?: string }
  | { action: "skip"; id: string }
  | { action: "hide"; id: string }
  | { action: "answered"; ids: string[]; value: boolean }
  | { action: "on_air"; text: string | null; count?: number }
  | { action: "step"; step: number }
  | { action: "next_step"; show: boolean }
  | { action: "hand"; entryId: string; state: HandState }
  | { action: "reply"; entryId: string; text: string }
  | { action: "handled"; entryId: string }
  | { action: "post"; text: string }
  | { action: "autopilot"; on: boolean }
  | { action: "record_class"; on: boolean }
  | { action: "start" }
  | { action: "end" };

/**
 * Everyone on the webinar team (webinars.view: the host, whoever approves
 * Alti, the producer) runs the class together. Only Alti's autopilot, one
 * switch for every class, needs an administrator (webinars.manage).
 */
export const ADMIN_ONLY: ReadonlySet<StaffAction["action"]> = new Set(["autopilot"]);

export type StaffResult = { ok: true } | { ok: false; status: number; code: string };

const NOT_FOUND: StaffResult = { ok: false, status: 404, code: "not_found" };

async function ensureState(db: Db, webinarId: string): Promise<void> {
  const { error } = await db.from("webinar_class_state").upsert({ webinar_id: webinarId }, { onConflict: "webinar_id", ignoreDuplicates: true });
  if (error) throw new Error(`webinar_class_state: ${error.message}`);
}

async function setState(db: Db, webinarId: string, patch: Row, by: string): Promise<void> {
  await ensureState(db, webinarId);
  await must(db.from("webinar_class_state").update({ ...patch, updated_at: new Date().toISOString(), updated_by_name: by.slice(0, 80) }).eq("webinar_id", webinarId), "webinar_class_state");
}

/** The team's words in public pass the same claim rules as everything we publish. */
export function staffWordsProblem(text: string): "empty" | "personal" | "claims" | null {
  const t = text.trim();
  if (!t) return "empty";
  if (holdReason(t)) return "personal";
  if (promisesResult(t) || checkClaimGuardrails(t, "full_service").length > 0) return "claims";
  return null;
}

export async function staffAction(db: Db, webinar: Pick<Webinar, "id">, actor: { name: string; admin: boolean }, a: StaffAction, now = new Date()): Promise<StaffResult> {
  if (ADMIN_ONLY.has(a.action) && !actor.admin) return { ok: false, status: 403, code: "admin_only" };
  const by = actor.name.slice(0, 80) || "team";
  const message = async (id: string) => {
    const row = await must(db.from("webinar_class_messages").select("*").eq("id", id).eq("webinar_id", webinar.id).maybeSingle(), "webinar_class_messages");
    return row ? messageFromRow(row as Row) : null;
  };
  switch (a.action) {
    case "approve": {
      const m = await message(a.id);
      if (!m) return NOT_FOUND;
      if (m.author !== "alti" || m.status !== "draft") return { ok: false, status: 409, code: "not_a_draft" };
      const text = a.text === undefined ? m.text : a.text.replace(/\s+/g, " ").trim().slice(0, 1200);
      if (staffWordsProblem(text)) return { ok: false, status: 422, code: "edit_refused" };
      await must(db.from("webinar_class_messages").update({ text, edited: text !== m.text, status: "posted", approved_by_name: by }).eq("id", m.id).eq("status", "draft"), "webinar_class_messages");
      return { ok: true };
    }
    case "skip": {
      const m = await message(a.id);
      if (!m) return NOT_FOUND;
      if (m.status !== "draft") return { ok: false, status: 409, code: "not_a_draft" };
      await must(db.from("webinar_class_messages").update({ status: "skipped", approved_by_name: by }).eq("id", m.id).eq("status", "draft"), "webinar_class_messages");
      return { ok: true };
    }
    case "hide": {
      const m = await message(a.id);
      if (!m) return NOT_FOUND;
      await must(db.from("webinar_class_messages").update({ status: "hidden", approved_by_name: by }).eq("id", m.id), "webinar_class_messages");
      return { ok: true };
    }
    case "answered": {
      if (a.ids.length === 0) return { ok: true };
      await must(db.from("webinar_class_messages").update({ answered: a.value }).in("id", a.ids.slice(0, 200)).eq("webinar_id", webinar.id).eq("channel", "question"), "webinar_class_messages");
      return { ok: true };
    }
    case "on_air": {
      const text = a.text ? a.text.replace(/\s+/g, " ").trim().slice(0, 500) : null;
      if (text && holdReason(text)) return { ok: false, status: 422, code: "personal" };
      await setState(db, webinar.id, { on_air_text: text, on_air_count: text ? Math.max(0, Math.min(100000, a.count ?? 1)) : 0 }, by);
      return { ok: true };
    }
    case "step":
      await setState(db, webinar.id, { step: Math.max(0, Math.min(50, Math.floor(a.step))) }, by);
      return { ok: true };
    case "next_step":
      await setState(db, webinar.id, { next_step_shown: a.show }, by);
      return { ok: true };
    case "start": {
      // Recording follows the class's switch (off by default). The video room starts it from step F on;
      // until then "recording" is what every screen announces, so nobody is recorded without the notice.
      const w = await must(db.from("webinars").select("record_class").eq("id", webinar.id).maybeSingle(), "webinars");
      await setState(db, webinar.id, { started_at: now.toISOString(), ended_at: null, step: 1, recording: (w as Row | null)?.record_class === true }, by);
      return { ok: true };
    }
    case "end":
      await setState(db, webinar.id, { ended_at: now.toISOString(), recording: false, on_air_text: null, on_air_count: 0 }, by);
      return { ok: true };
    case "hand": {
      const row = await must(db.from("webinar_class_hands").select("state").eq("webinar_id", webinar.id).eq("entry_id", a.entryId).maybeSingle(), "webinar_class_hands");
      if (!row) return NOT_FOUND;
      if (a.state === "on_stage") {
        const { count } = await db.from("webinar_class_hands").select("entry_id", { count: "exact", head: true }).eq("webinar_id", webinar.id).eq("state", "on_stage");
        if ((count ?? 0) >= 3 && (row as Row).state !== "on_stage") return { ok: false, status: 409, code: "stage_full" };
      }
      await must(db.from("webinar_class_hands").update({ state: a.state, updated_at: now.toISOString(), updated_by_name: by }).eq("webinar_id", webinar.id).eq("entry_id", a.entryId), "webinar_class_hands");
      return { ok: true };
    }
    case "reply": {
      const text = a.text.replace(/\s+/g, " ").trim().slice(0, 1200);
      if (staffWordsProblem(text)) return { ok: false, status: 422, code: "edit_refused" };
      const entry = await must(db.from("webinar_room_entries").select("id").eq("id", a.entryId).eq("webinar_id", webinar.id).maybeSingle(), "webinar_room_entries");
      if (!entry) return NOT_FOUND;
      await insertLine(db, { webinar_id: webinar.id, channel: "private", author: "staff", entry_id: a.entryId, display_name: by.split(/\s+/)[0]!.slice(0, 60), text, status: "posted", created_at: now.toISOString() });
      await markHandled(db, webinar.id, a.entryId, by, now);
      return { ok: true };
    }
    case "handled":
      await markHandled(db, webinar.id, a.entryId, by, now);
      return { ok: true };
    case "post": {
      const text = a.text.replace(/\s+/g, " ").trim().slice(0, 1200);
      if (staffWordsProblem(text)) return { ok: false, status: 422, code: "edit_refused" };
      await insertLine(db, { webinar_id: webinar.id, channel: "public", author: "staff", entry_id: null, display_name: by.split(/\s+/)[0]!.slice(0, 60), text, status: "posted", created_at: now.toISOString() });
      return { ok: true };
    }
    case "autopilot":
      await must(db.from("team_settings").update({ class_alti_autopilot: a.on, class_alti_autopilot_by: by, class_alti_autopilot_at: now.toISOString() }).eq("id", true), "team_settings");
      // Seen on every teammate's next poll; viewers never see the switch, only Alti's posted lines.
      return { ok: true };
    case "record_class":
      await must(db.from("webinars").update({ record_class: a.on }).eq("id", webinar.id), "webinars");
      // During the class the switch stops or starts the recording now; before it, it decides what "start" does.
      const st = await must(db.from("webinar_class_state").select("started_at, ended_at").eq("webinar_id", webinar.id).maybeSingle(), "webinar_class_state");
      const live = Boolean(st && (st as Row).started_at && !(st as Row).ended_at);
      if (live) await setState(db, webinar.id, { recording: a.on }, by);
      return { ok: true };
  }
}

async function markHandled(db: Db, webinarId: string, entryId: string, by: string, now: Date): Promise<void> {
  const open = await must(db.from("webinar_class_messages").select("id, handoff").eq("webinar_id", webinarId).eq("entry_id", entryId).eq("channel", "private").is("handled_at", null), "webinar_class_messages");
  const ids = ((open as Row[] | null) ?? []).filter((r) => r.handoff).map((r) => String(r.id));
  if (ids.length) await must(db.from("webinar_class_messages").update({ handled_at: now.toISOString(), handled_by_name: by }).in("id", ids), "webinar_class_messages");
}
