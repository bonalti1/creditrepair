import Anthropic from "@anthropic-ai/sdk";
import { reportError } from "../observability/errors";
import {
  answerBeforeModel,
  answerWithoutModel,
  ASK_MODEL,
  askSystemPrompt,
  containsPersonalData,
  offTopicReply,
  replyProblem,
  type AskReply,
} from "./askAlti";

// Alti's answer to one question, on the server: the same rules wherever Alti
// answers in public (the website's "Ask Alti", and the live class). Personal
// data, greetings and off-topic questions never reach a model; without
// ANTHROPIC_API_KEY the answer comes from the site's own library; every model
// reply is checked (askAlti.ts replyProblem) and replaced when it fails. It
// stores nothing.

/** The system prompt: the same for everyone, so it is built once and cached by the API. */
const SYSTEM: Record<string, string> = {};

export interface AskTurn {
  role: "user" | "assistant";
  content: string;
}

export async function askAltiReply(
  messages: readonly AskTurn[],
  locale: "en" | "es",
  opts: {
    where: string;
    /** A second, short system block for where Alti is answering (the live class). The first block stays cached. */
    context?: string;
    env?: Record<string, string | undefined>;
    /** Credalti DIY is offered to the public (the switch, src/lib/service/diyLaunchServer.ts). Off when not given. */
    diy?: boolean;
  },
): Promise<AskReply> {
  const question = messages[messages.length - 1]!;
  const diy = opts.diy === true;
  const early = answerBeforeModel(question.content, locale, diy);
  if (early) return early;

  const apiKey = (opts.env ?? process.env).ANTHROPIC_API_KEY;
  if (!apiKey) return answerWithoutModel(question.content, locale, "no_key", diy);

  // Earlier turns that carried personal data are dropped, never forwarded.
  // (Earlier "assistant" turns may come from a browser and could be forged; the
  // reply is checked all the same, so they can't get past the rules.)
  const history = messages.slice(0, -1).filter((m) => !containsPersonalData(m.content));
  const turns: Anthropic.MessageParam[] = [...history, question].map((m) => ({ role: m.role, content: m.content }));
  // The API wants the first turn to be the person's.
  while (turns.length > 1 && turns[0]!.role !== "user") turns.shift();

  let text = "";
  try {
    const client = new Anthropic({ apiKey, timeout: 25_000, maxRetries: 1 });
    SYSTEM[String(diy)] ??= askSystemPrompt(diy);
    const system: Anthropic.TextBlockParam[] = [{ type: "text", text: SYSTEM[String(diy)]!, cache_control: { type: "ephemeral" } }];
    if (opts.context) system.push({ type: "text", text: opts.context });
    const params: Anthropic.MessageCreateParamsNonStreaming = { model: ASK_MODEL, max_tokens: 2_000, system, messages: turns };
    // Effort: a short, factual chat answer needs little thinking. The installed
    // SDK (0.56) does not type output_config yet, so it is added untyped.
    const response = await client.messages.create({ ...params, output_config: { effort: "low" } } as Anthropic.MessageCreateParamsNonStreaming);
    if ((response.stop_reason as string) === "refusal") return answerWithoutModel(question.content, locale, "rejected", diy);
    text = response.content
      .filter((b): b is Anthropic.TextBlock => b.type === "text")
      .map((b) => b.text)
      .join("")
      .trim();
  } catch (error) {
    await reportError(error, { where: opts.where });
    return answerWithoutModel(question.content, locale, "rejected", diy);
  }

  const problem = replyProblem(text, { diy });
  if (problem === "off_topic") return offTopicReply(locale);
  if (problem) {
    console.warn(`Alti reply replaced (${opts.where}):`, problem);
    return answerWithoutModel(question.content, locale, "rejected", diy);
  }
  return { reply: text, source: "model" };
}
