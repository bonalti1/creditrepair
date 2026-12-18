import { NextResponse } from "next/server";
import { parseOptKeyword } from "@/lib/autopilot/optout";
import { recordOptChange } from "@/lib/autopilot/store";
import { reportError } from "@/lib/observability/errors";
import { rateLimit } from "@/lib/security/rateLimit";
import { safeEqual } from "@/lib/security/signatures";
import { normalizePhone } from "@/lib/staff/team";
import { getAdminClient } from "@/lib/supabase/admin";
import { parseHighLevelOptMessage } from "@/lib/webinars/highlevelWhatsApp";

// STOP / BAJA (or ALTA / START) answered on Credalti's WhatsApp, which lives
// in HighLevel (docs/HIGHLEVEL.md §6). A HighLevel workflow ("Customer
// replied" on WhatsApp → Custom Webhook) posts { phone, message } here with
// the same shared secret as the lead webhook. A message that is only a
// keyword is recorded in message_opt_outs for that number, so the class
// reminders (and every other automatic message to that number) stop from the
// next run. Any other message is answered 200 and nothing is stored.

const MAX_BYTES = 4_000;

function authorized(req: Request, secret: string): boolean {
  const header = req.headers.get("x-credalti-secret");
  if (header !== null && safeEqual(header, secret)) return true;
  const auth = req.headers.get("authorization") ?? "";
  return auth.startsWith("Bearer ") && safeEqual(auth.slice(7), secret);
}

export async function POST(req: Request) {
  const limited = rateLimit(req, "webhook-highlevel-optout", { limit: 120, windowMs: 60_000 });
  if (limited) return limited;
  const secret = process.env.HIGHLEVEL_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  if (!authorized(req, secret)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const raw = await req.text().catch(() => null);
  if (raw === null || Buffer.byteLength(raw, "utf8") > MAX_BYTES) return NextResponse.json({ error: "Invalid request body" }, { status: 400 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const parsed = parseHighLevelOptMessage(body, parseOptKeyword, normalizePhone);
  if (!parsed.ok) {
    if (parsed.why === "not_a_keyword") return NextResponse.json({ ok: true, recorded: false });
    return NextResponse.json({ error: "Invalid opt-out", problem: parsed.why }, { status: 422 });
  }
  const db = getAdminClient();
  if (!db) return NextResponse.json({ error: "Supabase not configured" }, { status: 503 });
  try {
    const fields = body as Record<string, unknown>;
    const messageId = typeof fields.messageId === "string" ? fields.messageId.trim() : "";
    const sentAt = typeof fields.sentAt === "string" ? Date.parse(fields.sentAt) : NaN;
    const validTime = Number.isFinite(sentAt) && sentAt <= Date.now();
    const ref = /^[a-zA-Z0-9_.:-]{1,200}$/.test(messageId) ? `highlevel:${messageId}` : undefined;
    // A STOP is always accepted. An unidentifiable or stale START could be a
    // replay of permission given before the latest STOP.
    if (parsed.kind === "opt_in" && (!ref || !validTime || Date.now() - sentAt > 86_400_000)) {
      return NextResponse.json({ ok: true, recorded: false, reason: "fresh_message_id_and_sent_at_required" });
    }
    await recordOptChange(db, { userId: null, phone: parsed.phone, kind: parsed.kind, channel: "whatsapp", keyword: parsed.keyword,
      inboundRef: ref, occurredAt: validTime ? new Date(sentAt).toISOString() : undefined });
    return NextResponse.json({ ok: true, recorded: true, kind: parsed.kind });
  } catch (error) {
    await reportError(error, { where: "api/webhooks/highlevel/optout" });
    return NextResponse.json({ error: "Not recorded. HighLevel may retry." }, { status: 500 });
  }
}
