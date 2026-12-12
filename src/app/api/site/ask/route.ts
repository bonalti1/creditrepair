import { NextResponse } from "next/server";
import { z } from "zod";
import { replyLanguage } from "@/lib/coach/language";
import { readJsonBody } from "@/lib/security/body";
import { rateLimit } from "@/lib/security/rateLimit";
import { diyOffered } from "@/lib/service/diyLaunchServer";
import { ASK_LIMITS, countAsk, suggestionsAfter, type AskReply } from "@/lib/site/askAlti";
import { askAltiReply } from "@/lib/site/askAltiServer";

// "Ask Alti" on the public website (docs/WEBSITE.md). Anyone can call it, so:
// per-IP rate limit, a small body limit, a strict schema, personal data and
// off-topic questions answered before any model, every model reply checked
// (askAlti.ts: replyProblem) and replaced when it fails. Nothing is stored:
// no question, no reply, only counts.
//
// The key is read and the route degrades the way /api/coach does: without
// ANTHROPIC_API_KEY the answer comes from the site's own library (the FAQ and
// live.ts), which is a normal state, not an error. With a key, a model error
// also falls back to the library, so a visitor always gets an answer.

const bodySchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(ASK_LIMITS.maxChars) }))
    .min(1)
    .max(ASK_LIMITS.maxMessages),
  /** The page's language: the fallback when a question doesn't say. */
  locale: z.enum(["es", "en"]).optional(),
});

export async function POST(req: Request) {
  const limited = rateLimit(req, "site-ask", { limit: ASK_LIMITS.perIp, windowMs: ASK_LIMITS.windowMs });
  if (limited) {
    countAsk("limited");
    return limited;
  }

  const body = await readJsonBody(req, ASK_LIMITS.maxBodyBytes);
  if (!body.ok) {
    countAsk("invalid");
    return NextResponse.json({ error: "Invalid request body" }, { status: body.status });
  }
  const parsed = bodySchema.safeParse(body.data);
  if (!parsed.success) {
    countAsk("invalid");
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const messages = parsed.data.messages;
  const question = messages[messages.length - 1]!;
  if (question.role !== "user") return NextResponse.json({ error: "The last message must be the visitor's" }, { status: 400 });
  const locale = replyLanguage(question.content, parsed.data.locale ?? "en");

  const answer = (reply: AskReply) => {
    countAsk(reply.source);
    return NextResponse.json({ ...reply, locale, suggestions: suggestionsAfter(question.content, locale) });
  };

  // Personal data, greetings and off-topic questions never reach a model (askAltiServer.ts).
  // Credalti DIY is mentioned only while it is offered to the public (the switch, read per request).
  const diy = await diyOffered();
  return answer(await askAltiReply(messages, locale, { where: "api/site/ask", diy }));
}
