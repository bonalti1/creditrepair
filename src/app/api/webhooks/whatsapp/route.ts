import { NextResponse } from "next/server";
import Anthropic from "@anthropic-ai/sdk";
import { optReply, parseOptKeyword } from "@/lib/autopilot/optout";
import { recordOptChange } from "@/lib/autopilot/store";
import { loadAutopilotSettings } from "@/lib/leads/inboxServer";
import { checkLeadReply } from "@/lib/leads/followUp";
import { containsPersonalData, isGreeting } from "@/lib/site/askAlti";
import { replyLanguage } from "@/lib/coach/language";
import { coachSystemPrompt, replyLanguageLine } from "@/lib/coach/systemPrompt";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { checkClaimGuardrails } from "@/lib/compliance/guardrails";
import { COMPLETE_RESPONSIBILITIES, offersSelfService } from "@/lib/service/clientAvailability";
import { clientOption } from "@/lib/service/server";
import { loadWhatsAppThread, storeMessage, toE164, toModelMessages } from "@/lib/chat/history";
import { CLIENT_FALLBACK_REPLIES, LEAD_GREETINGS, sendWhatsAppText } from "@/lib/integrations/whatsapp";
import { reportError } from "@/lib/observability/errors";
import { checkRateLimit } from "@/lib/security/rateLimit";
import { safeEqual, verifyMetaSignature } from "@/lib/security/signatures";
import { getAdminClient } from "@/lib/supabase/admin";
import { ensureFunnelLead, KEYWORD_SENDERS, keywordOf, optedOut, replyToKeyword } from "@/lib/live/server";

// Inbound WhatsApp (Cloud API webhook). Closes the loop on the WhatsApp layer:
// users can reply to our notifications and reach the coach without opening the
// app. Same guardrailed coach brain as /api/coach, with the last day of the
// thread as context.
//
// Trust: Meta signs each delivery with the app secret. Without a valid
// signature anyone who knows this URL could make the AI message arbitrary
// phone numbers on our account, so once WhatsApp is configured the endpoint
// refuses unsigned or wrongly signed requests.

// AI disclosure: every automated reply is visibly marked as AI (the client
// always knows). A human teammate takes over threads without the 🤖 prefix.
// The two fixed texts (the reply when the coach is unavailable, and the lead
// greeting) live with the rest of the WhatsApp copy in integrations/whatsapp.ts.
const AI_PREFIX = "🤖 ";

// Only a client can reach the coach. Control's lead autopilot handles its own
// queue, including greetings. While off, only a plain first hello gets a fixed greeting.
const LEAD_GREETING_WINDOW_MS = 24 * 60 * 60_000;

// Per-sender cap on AI replies: 12 in 5 minutes is far above a real
// conversation and stops a loop or a script from running up the model bill.
const SENDER_LIMIT = 12;
const SENDER_WINDOW_MS = 5 * 60_000;

/** Optional notification. A person's number and words stay in the inbox. */
async function notifySales(): Promise<void> {
  const url = process.env.SALES_WEBHOOK_URL;
  if (!url) return;
  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: "Nuevo mensaje de un prospecto por WhatsApp. Revisa la bandeja de Credalti Control." }),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // The lead is still in the WhatsApp inbox; a missed ping must not fail the webhook.
  }
}

export async function GET(req: Request) {
  // Meta webhook verification handshake.
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge");
  const expected = process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN;
  if (mode === "subscribe" && token && expected && safeEqual(token, expected)) {
    return new Response(challenge ?? "", { status: 200 });
  }
  return NextResponse.json({ error: "Verification failed" }, { status: 403 });
}

interface InboundMessage {
  id?: string;
  from: string;
  text?: { body: string };
  type: string;
  /** When the person sent it (Unix seconds, as Meta sends it). */
  timestamp?: string;
  /** A click-to-WhatsApp ad's referral on the first message: source_id is the Meta ad's id. */
  referral?: { source_type?: string; source_id?: string };
}

/**
 * A new number that wrote from a click-to-WhatsApp ad: its lead starts with
 * the ad in its first touch (docs/ADS.md), before the message's own trigger
 * creates it. First touch wins: a lead that already exists is left as it is.
 * Only the ad's id is kept, never the referral's other fields.
 */
async function leadFromAd(db: NonNullable<ReturnType<typeof getAdminClient>>, phone: string, msg: InboundMessage): Promise<void> {
  const adId = msg.referral?.source_type === "ad" ? String(msg.referral.source_id ?? "").trim() : "";
  if (!/^\d{3,25}$/.test(adId)) return;
  const at = new Date().toISOString();
  const { error } = await db
    .from("leads")
    .upsert({ phone_e164: phone, source: "whatsapp", first_touch: { channel: "whatsapp", at, ad: { adId, via: "ctwa" } }, created_at: at }, { onConflict: "phone_e164", ignoreDuplicates: true });
  if (error) throw new Error("Could not save the lead’s ad attribution");
}

export async function POST(req: Request) {
  const rawBody = await req.text();
  // Real deliveries are a few kilobytes.
  if (rawBody.length > 1_000_000) return NextResponse.json({ error: "Payload too large" }, { status: 413 });

  const appSecret = process.env.WHATSAPP_APP_SECRET;
  if (appSecret) {
    if (!verifyMetaSignature(rawBody, req.headers.get("x-hub-signature-256"), appSecret)) {
      return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
    }
  } else {
    // Inbound messages write leads and consent even if outbound messaging is disabled.
    await reportError(new Error("WHATSAPP_APP_SECRET is not set; inbound WhatsApp webhook is refusing requests"), {
      where: "api/webhooks/whatsapp",
    });
    return NextResponse.json({ error: "Webhook signature verification is not configured" }, { status: 503 });
  }

  let payload: { entry?: Array<{ changes?: Array<{ value?: { messages?: InboundMessage[] } }> }> } | null = null;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    payload = null;
  }

  const messages =
    payload?.entry?.flatMap((e) => e.changes ?? []).flatMap((c) => c.value?.messages ?? []) ?? [];

  const db = getAdminClient();
  let handled = 0;

  const unavailable = () => NextResponse.json({ error: "Inbound storage unavailable" }, { status: 503 });
  if (!db && messages.length) return unavailable();
  for (const msg of messages) {
    if (!db || !msg.id || typeof msg.from !== "string") continue;
    const attachment = ["image", "document", "video", "audio", "contacts", "location"].includes(msg.type);
    const original = msg.type === "text" && typeof msg.text?.body === "string" ? msg.text.body.trim() : "";
    if (!original && !attachment) continue;
    const privateData = containsPersonalData(original) || /\b(password|contraseña|passcode|clave de acceso)\b/i.test(original);
    const question = attachment ? "[attachment withheld]" : privateData ? "[private information withheld]" : original.slice(0, 4000);
    const phone = toE164(msg.from);
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) continue;
    const now = new Date();
    const sentAt = Number(msg.timestamp) * 1000;
    const timestampValid = Boolean(msg.timestamp && /^\d{9,11}$/.test(msg.timestamp) && sentAt <= now.getTime());
    const inboundAt = timestampValid ? new Date(sentAt) : now;
    const stale = now.getTime() - inboundAt.getTime() >= LEAD_GREETING_WINDOW_MS;
    const opt = parseOptKeyword(question);
    const { data: profile, error: profileError } = await db.from("profiles").select("id, locale").eq("phone_e164", phone).maybeSingle();
    if (profileError) return unavailable();
    const userId = (profile?.id as string | undefined) ?? null;
    const savedLocale = (profile?.locale as string | undefined) ?? null;
    const isLead = userId === null;
    const keyword = isLead ? keywordOf(question) : null;
    try {
      if (opt || keyword || msg.referral) {
        const previous = await db.from("chat_messages").select("id").eq("external_id", msg.id).maybeSingle();
        if (previous.error) return unavailable();
        if (previous.data) continue;
      }
      if (isLead) await leadFromAd(db, phone, msg);
      if (keyword) {
        await ensureFunnelLead(db, {
          phone,
          channel: "whatsapp",
          origin: { tag: "webinar", platform: "whatsapp", keyword: keyword.keyword.word, campaign: keyword.campaign, src: "whatsapp" },
          locale: keyword.keyword.locale,
          now,
        });
      }
      // Persist consent before acknowledging this delivery. A failed consent
      // write must remain retryable, and an old START cannot undo a newer STOP.
      if (opt && (opt.kind === "opt_out" || (timestampValid && !stale))) {
        await recordOptChange(db, { userId, phone, kind: opt.kind, channel: "whatsapp", keyword: opt.keyword,
          inboundRef: `meta:${msg.id}`, occurredAt: inboundAt.toISOString() });
      }
      // The database's unique provider id survives restarts and parallel deliveries.
      const fresh = await storeMessage(db, {
        userId,
        phoneE164: phone,
        channel: "whatsapp",
        role: "user",
        source: "journey",
        text: question,
        externalId: msg.id,
        inboundAt: inboundAt === now ? undefined : inboundAt.toISOString(),
        retryOnFailure: true,
      });
      if (!fresh) continue;
    } catch (error) {
      await reportError(error, { where: "api/webhooks/whatsapp:inbound", userId });
      return unavailable();
    }
    await db.from("events").insert({ user_id: userId, kind: "whatsapp_inbound", payload: {} }).then(() => undefined, () => undefined);
    if (stale) continue;
    if (opt) {
      try {
        // Never confirm an out-of-order START that did not take effect.
        if (opt.kind === "opt_in" && !timestampValid) continue;
        if ((await optedOut(db, phone, "whatsapp")) !== (opt.kind === "opt_out")) continue;
        const locale = ["BAJA", "PARAR", "ALTO", "NO MAS", "NO MAS MENSAJES", "CANCELAR", "ALTA", "SUSCRIBIR"].includes(opt.keyword) ? "es" : "en";
        if ((await sendWhatsAppText(phone.slice(1), optReply(opt.kind, locale), "whatsapp:opt-keyword")).sent) handled += 1;
      } catch (error) {
        await reportError(error, { where: "api/webhooks/whatsapp:opt", userId });
      }
      continue;
    }
    try {
      if (await optedOut(db, phone, "whatsapp")) continue;
    } catch (error) {
      await reportError(error, { where: "api/webhooks/whatsapp:consent", userId });
      return unavailable();
    }
    if (!checkRateLimit(`whatsapp:${phone}`, SENDER_LIMIT, SENDER_WINDOW_MS).allowed) continue;

    // Answer in the language of the message; when it does not say, the client's saved language (English otherwise).
    const language = replyLanguage(question, savedLocale === "es" ? "es" : "en");

    if (keyword) {
      try {
        const outcome = await replyToKeyword(
          db,
          { channel: "whatsapp", phone, match: keyword, inboundRef: msg.id, inboundAt: inboundAt.toISOString(), isClient: false, savedLocale: null, appUrl: process.env.NEXT_PUBLIC_APP_URL ?? "", now },
          KEYWORD_SENDERS.whatsapp,
        );
        if (outcome.sent) handled += 1;
        await notifySales();
      } catch (error) {
        await reportError(error, { where: "api/webhooks/whatsapp:live-keyword" });
      }
      continue;
    }

    if (isLead) {
      const thread = await loadWhatsAppThread(db, phone, { limit: 2 });
      if (thread.length === 1) {
        await notifySales();
        await db.from("events").insert({ kind: "whatsapp_lead", payload: {} }).then(() => undefined, () => undefined);
        if (isGreeting(question) && !(await loadAutopilotSettings(db)).enabled
            && checkRateLimit(`whatsapp-lead:${phone}`, 1, LEAD_GREETING_WINDOW_MS).allowed) {
          try {
            const greeting = AI_PREFIX + LEAD_GREETINGS[language];
            if ((await sendWhatsAppText(phone.slice(1), greeting, "whatsapp:lead-greeting")).sent) {
              await storeMessage(db, { phoneE164: phone, channel: "whatsapp", role: "assistant", source: "journey", text: greeting });
              handled += 1;
            }
          } catch (error) {
            await reportError(error, { where: "api/webhooks/whatsapp:lead" });
          }
        }
      }
      continue;
    }

    let reply = CLIENT_FALLBACK_REPLIES[language];
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (apiKey && !attachment && !privateData) {
      try {
        const thread = await loadWhatsAppThread(db, phone);
        const context = toModelMessages(thread.filter((turn) => !containsPersonalData(turn.text)));
        const mode = await clientOption(db, userId);
        const offered = await diyOffered();
        const client = new Anthropic({ apiKey });
        const response = await client.messages.create({
          model: "claude-sonnet-5",
          max_tokens: 600,
          system:
            coachSystemPrompt(mode, savedLocale === "es" ? "es" : "en", { diyOffered: offered }) +
            `\n\n${replyLanguageLine(language)}` +
            "\n\nContexto: estás respondiendo por WhatsApp. Sé breve (máximo ~4 oraciones) y cálido.",
          messages: context.length > 0 ? context : [{ role: "user", content: question }],
        });
        const text = response.content
          .filter((b): b is Anthropic.TextBlock => b.type === "text")
          .map((b) => b.text)
          .join("")
          .trim();
        if (text && !containsPersonalData(text) && checkClaimGuardrails(text, mode).length === 0 && checkLeadReply(text, language, true).length === 0) {
          reply = !offered && mode === "full_service" && offersSelfService(text) ? COMPLETE_RESPONSIBILITIES[language] : text;
        }
      } catch (error) {
        await reportError(error, { where: "api/webhooks/whatsapp:coach", userId });
      }
    }

    try {
      if (await optedOut(db, phone, "whatsapp")) continue;
      if ((await sendWhatsAppText(phone.slice(1), AI_PREFIX + reply, "whatsapp:coach-reply")).sent) {
        await storeMessage(db, {
          userId,
          phoneE164: phone,
          channel: "whatsapp",
          role: "assistant",
          source: "coach",
          text: AI_PREFIX + reply,
        });
        handled += 1;
      }
    } catch (error) {
      await reportError(error, { where: "api/webhooks/whatsapp:send", userId });
    }
  }

  return NextResponse.json({ received: messages.length, handled });
}
