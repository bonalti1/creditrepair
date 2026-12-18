import { isDemoMode } from "@/lib/supabase/config";
import { getAdminClient } from "@/lib/supabase/admin";
import { demoWebinars } from "@/lib/webinars/demo";
import { loadPublicWebinar } from "@/lib/webinars/server";
import type { Webinar } from "@/lib/webinars/types";

/** The class behind /webinar/<slug>/sala: from the database, or the demo's sample classes when there is none. */
export async function loadRoomWebinar(slug: string, now: Date): Promise<{ webinar: Webinar | null; demo: boolean }> {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return { webinar: null, demo: false };
  const db = getAdminClient();
  if (!db && !isDemoMode()) return { webinar: null, demo: false };
  if (!db) return { webinar: demoWebinars(now).find((w) => w.slug === slug && w.status !== "draft") ?? null, demo: true };
  try {
    return { webinar: await loadPublicWebinar(db, slug), demo: false };
  } catch {
    return { webinar: null, demo: false };
  }
}
