import type { SupabaseClient } from "@supabase/supabase-js";
import { publicOrigin } from "../launch/env";
import { dailyConfigured } from "../webinars/daily";
import { availabilityFromEnv } from "../autopilot/channels";
import { stageWebhookUrl } from "../highlevel/stages";
import { highLevelWhatsAppUrl } from "../webinars/highlevelWhatsApp";
import type { Operations } from "./operations";

export async function loadOperations(db: SupabaseClient, env = process.env): Promise<Operations | null> {
  const {data, error} = await db.rpc("control_operations");
  if (error || !data) return null;
  const ready = (...names: string[]) => names.every(k => !!env[k]?.trim());
  const channels = availabilityFromEnv(env);
  const inbound = ready("HIGHLEVEL_WEBHOOK_SECRET");
  const keyword = channels.whatsapp && ready("WHATSAPP_APP_SECRET","WHATSAPP_WEBHOOK_VERIFY_TOKEN");
  const reminderPath = env.HIGHLEVEL_WHATSAPP_WEBHOOK_URL?.trim() ? "highlevel" : channels.whatsapp ? "direct" : channels.email ? "email" : "none";
  return {
    ...data,
    reminder: reminderPath === "highlevel" ? data.highlevelReminder : reminderPath === "direct" ? data.directReminder : data.emailReminder,
    configured: {
      inbound, outbound: !!stageWebhookUrl(env), comment: ready("LIVE_FUNNEL_WEBHOOK_SECRET"), keyword,
      registration: publicOrigin(env.NEXT_PUBLIC_APP_URL),
      video: dailyConfigured({DAILY_API_KEY:env.DAILY_API_KEY}) && ready("UNSUBSCRIBE_SECRET"),
      reminder: reminderPath !== "none" && (reminderPath !== "highlevel" || (inbound && !!highLevelWhatsAppUrl(env))),
      stop: reminderPath === "highlevel" ? inbound : keyword,
    },
    reminderPath,
  };
}
