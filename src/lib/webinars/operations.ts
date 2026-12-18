import type { SupabaseClient } from "@supabase/supabase-js";
import { dailyConfigured, ROOM_MAX_PARTICIPANTS } from "./daily";
import { loadSummaries } from "./server";
import { endsAt } from "./time";

interface WalkIn {
  id: string;
  webinar_id: string;
  first_name: string;
  locale: "es" | "en";
  followup_at: string;
  title_en: string;
  title_es: string;
  mine: boolean | null;
  claimed: boolean;
  joined: boolean;
  failed: boolean;
}

export async function loadWebinarDesk(db: SupabaseClient, now: Date, actor: string | null) {
  const [summaries, queue] = await Promise.all([
    loadSummaries(db, db, false, now),
    db.rpc("webinar_tasks", { p_now: now.toISOString(), p_actor: actor }),
  ]);
  if (queue.error || !queue.data) throw new Error("Webinar queue unavailable");
  const { open, claimed, tasks } = queue.data as { open: number; claimed: number; tasks: WalkIn[] };
  const rooms = summaries
    .filter(({ webinar: w }) => w.status === "published" && Date.parse(endsAt(w)) > now.getTime() - 86_400_000)
    .map(({ webinar: w, phase, registered, entered = 0, joined = 0, failed = 0 }) => {
      const missing: string[] = [];
      if (phase !== "ended") {
        if (w.liveRoom) {
          if (!dailyConfigured()) missing.push("daily");
          if (!process.env.UNSUBSCRIBE_SECRET?.trim()) missing.push("pass");
          if (Math.max(registered, entered) >= ROOM_MAX_PARTICIPANTS - 3) missing.push("capacity");
        } else if (!Object.values(w.links).some(Boolean)) missing.push("link");
      }
      return { id: w.id, title: w.title, startsAt: w.startsAt, phase, internal: w.liveRoom, registered, entered, joined, failed, missing };
    });
  const summary = {
    open, claimed,
    failedJoins: rooms.reduce((n, room) => n + room.failed, 0),
    roomsAtRisk: rooms.filter((room) => room.missing.length > 0).length,
  };
  return { ...summary, tasks, rooms, capacity: ROOM_MAX_PARTICIPANTS };
}

export type WebinarDesk = Awaited<ReturnType<typeof loadWebinarDesk>>;

// Control receives counts only. The detailed queue requires leads.work.
export async function loadWebinarOperations(db: SupabaseClient, now = new Date()) {
  const { open, claimed, failedJoins, roomsAtRisk } = await loadWebinarDesk(db, now, null);
  return { open, claimed, failedJoins, roomsAtRisk };
}
