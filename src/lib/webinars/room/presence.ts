// Attendance from the room's own join and leave events (docs/WEBINAR-PLAN.md,
// step 0 item 5), instead of a Zoom CSV. A person can join, drop and rejoin
// (a phone locking, a tunnel); their time is the union of their visits,
// counted only inside the class, and a visit with no "leave" ends at the
// class's end.

export interface PresenceEvent {
  personId: string;
  type: "join" | "leave";
  at: string;
}

export interface PresenceSummary {
  personId: string;
  firstJoin: string;
  minutes: number;
  visits: number;
  /** Stayed at least `minMinutes` (default 5): what the follow-ups count as "attended". */
  attended: boolean;
}

export function attendanceFromEvents(events: readonly PresenceEvent[], classStart: string, classEnd: string, minMinutes = 5): PresenceSummary[] {
  const start = Date.parse(classStart);
  const end = Date.parse(classEnd);
  const byPerson = new Map<string, PresenceEvent[]>();
  for (const e of events) {
    const list = byPerson.get(e.personId) ?? [];
    list.push(e);
    byPerson.set(e.personId, list);
  }
  const out: PresenceSummary[] = [];
  for (const [personId, list] of byPerson) {
    list.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    const spans: Array<[number, number]> = [];
    let openAt: number | null = null;
    let visits = 0;
    for (const e of list) {
      const t = Date.parse(e.at);
      if (e.type === "join") {
        if (openAt === null) {
          openAt = t;
          visits += 1;
        }
      } else if (openAt !== null) {
        spans.push([openAt, t]);
        openAt = null;
      }
    }
    if (openAt !== null) spans.push([openAt, Math.max(openAt, end)]);
    let ms = 0;
    for (const [a, b] of spans) {
      const from = Math.max(a, start);
      const to = Math.min(b, end);
      if (to > from) ms += to - from;
    }
    const minutes = Math.round(ms / 60000);
    const firstJoin = list.find((e) => e.type === "join")?.at ?? list[0]!.at;
    out.push({ personId, firstJoin, minutes, visits, attended: minutes >= minMinutes });
  }
  return out.sort((a, b) => b.minutes - a.minutes);
}

/** How many people were in the room at each minute (for "peak viewers at 0:31"). */
export function peakViewers(events: readonly PresenceEvent[], classStart: string): { peak: number; atMinute: number } {
  const start = Date.parse(classStart);
  const sorted = [...events].sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || (a.type === "leave" ? -1 : 1));
  const inRoom = new Set<string>();
  let peak = 0;
  let atMinute = 0;
  for (const e of sorted) {
    if (e.type === "join") inRoom.add(e.personId);
    else inRoom.delete(e.personId);
    if (inRoom.size > peak) {
      peak = inRoom.size;
      atMinute = Math.max(0, Math.floor((Date.parse(e.at) - start) / 60000));
    }
  }
  return { peak, atMinute };
}
