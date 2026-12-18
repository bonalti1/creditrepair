import type { SupabaseClient } from "@supabase/supabase-js";

interface Subject {
  userId?: string | null;
  phone?: string | null;
}

type Stop = { at: string; keyword: string | null; channel: string };

/** Service role only. A failed read never grants permission to send. */
export async function contactOptOut(db: SupabaseClient, { userId, phone }: Subject): Promise<Stop | null> {
  if (!userId && !phone) throw new Error("Missing message recipient");
  const { data, error } = await db.rpc("contact_opt_out", { p_user_id: userId || null, p_phone: phone || null });
  if (error || data === undefined) throw new Error("Could not verify message preferences");
  return data as Stop | null;
}

export async function contactOptedOut(db: SupabaseClient, subject: Subject): Promise<boolean> {
  return (await contactOptOut(db, subject)) !== null;
}

/** Permission must connect the specific channel to affirmative contact language.
 * A phone number, keyword, disclaimer or permission for another channel is insufficient. */
function channelConsentAt(wording: unknown, at: unknown, channel: RegExp): string | null {
  if (typeof wording !== "string" || !(typeof at === "string" || at instanceof Date)) return null;
  const time = new Date(at);
  if (!Number.isFinite(time.getTime())) return null;
  const statements = wording.split(/[.!?;\n]/).filter((s) => channel.test(s));
  if (statements.some((s) => /\b(?:do not|don['’]t|not|never|no|nunca|except|excepto|excluding|salvo|without|sin|decline|refuse|rechazo|opt out|only|solo|disclaimer|privacy policy|optional|opcional|terms|condiciones|subject to|availability|available|disponible)\b/i.test(s))) return null;
  if (!statements.some((s) => /\b(?:i (?:agree|consent|authorize)|acepto|autorizo|doy mi consentimiento)\b/i.test(s)
    && /\b(?:contact\w*|message\w*|mensajes?|escrib\w*|notifi\w*)\b/i.test(s))) return null;
  return time.toISOString();
}

export const whatsappConsentAt = (wording: unknown, at: unknown) => channelConsentAt(wording, at, /\bwhats\s*app\b/i);
export const emailConsentAt = (wording: unknown, at: unknown) => channelConsentAt(wording, at, /\b(?:e-?mail|correo)\b/i);
