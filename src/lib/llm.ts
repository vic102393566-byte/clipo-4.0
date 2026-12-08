import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { env } from "./env";

// One small interface over the AI providers we can use.
// Claude when an Anthropic key exists; otherwise Groq's free tier.

export type Provider = { id: "claude" | "groq"; label: string; free: boolean };

const GROQ_TEXT = "openai/gpt-oss-120b";
const GROQ_VISION = "qwen/qwen3.8-27b";

export function textProvider(): Provider | null {
  if (env.anthropicKey) return { id: "claude", label: `Claude (${env.claudeModel})`, free: false };
  if (env.groqKey) return { id: "groq", label: "Groq · gpt-oss-120b", free: true };
  return null;
}

export function visionProvider(): Provider | null {
  if (env.anthropicKey) return { id: "claude", label: `Claude (${env.claudeModel})`, free: false };
  if (env.groqKey) return { id: "groq", label: "Groq · Qwen (visão)", free: true };
  return null;
}

type JsonSchema = Record<string, unknown>;

export class LLMError extends Error {
  constructor(
    message: string,
    public status = 502,
  ) {
    super(message);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function groqChat(body: Record<string, unknown>, attempt = 0): Promise<string> {
  const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${env.groqKey}`, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (r.status === 429 && attempt < 2) {
    const wait = Math.min(30, Number(r.headers.get("retry-after") ?? 8)) * 1000;
    await sleep(wait);
    return groqChat(body, attempt + 1);
  }
  if (!r.ok) {
    const detail = await r.text().catch(() => "");
    throw new LLMError(`Groq ${r.status}: ${detail.slice(0, 200)}`, r.status === 429 ? 429 : 502);
  }
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? "";
}

let anthropic: Anthropic | null = null;

async function claudeJSON(system: string, content: Anthropic.Beta.Messages.BetaContentBlockParam[] | string, schema: JsonSchema, maxTokens: number) {
  anthropic ??= new Anthropic({ apiKey: env.anthropicKey });
  const res = await anthropic.beta.messages.create({
    model: env.claudeModel,
    max_tokens: maxTokens,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    system,
    output_config: { effort: "low", format: { type: "json_schema", schema } },
    messages: [{ role: "user", content }],
  });
  if (res.stop_reason === "refusal") throw new LLMError("A IA recusou este pedido.");
  const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return text;
}

function parse<T>(text: string): T {
  const cleaned = text.trim().replace(/^```(json)?/i, "").replace(/```$/, "").trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    const m = cleaned.match(/\{[\s\S]*\}/);
    if (m) return JSON.parse(m[0]) as T;
    throw new LLMError("A IA respondeu em formato inválido.");
  }
}

/** A text AI that costs nothing per call (Groq free tier), or null. Used by optional extras like caption translation. */
export function freeTextProvider(): Provider | null {
  return env.groqKey ? { id: "groq", label: "Groq · gpt-oss-120b", free: true } : null;
}

export async function chatJSON<T>(opts: { system: string; user: string; schema: JsonSchema; name: string; maxTokens?: number; freeOnly?: boolean; temperature?: number }): Promise<T> {
  const p = opts.freeOnly ? freeTextProvider() : textProvider();
  if (!p) throw new LLMError(opts.freeOnly ? "Nenhuma IA gratuita configurada" : "Nenhuma IA configurada", 503);
  const maxTokens = opts.maxTokens ?? 3000;
  if (p.id === "claude") {
    try {
      return parse<T>(await claudeJSON(opts.system, opts.user, opts.schema, maxTokens));
    } catch (e) {
      if (e instanceof Anthropic.APIError && env.groqKey) {
        // fall through to Groq when Claude has no credit / is rate limited
      } else throw e;
    }
  }
  const text = await groqChat({
    model: GROQ_TEXT,
    temperature: opts.temperature ?? 0.3,
    reasoning_effort: "low",
    max_completion_tokens: maxTokens,
    response_format: { type: "json_schema", json_schema: { name: opts.name, strict: true, schema: opts.schema } },
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content: opts.user },
    ],
  });
  return parse<T>(text);
}

export async function visionJSON<T>(opts: { system: string; prompt: string; images: string[]; schema: JsonSchema; name: string; maxTokens?: number }): Promise<T> {
  const p = visionProvider();
  if (!p) throw new LLMError("Nenhuma IA configurada", 503);
  const maxTokens = opts.maxTokens ?? 1500;
  if (p.id === "claude") {
    const blocks: Anthropic.Beta.Messages.BetaContentBlockParam[] = [
      ...opts.images.map((d) => ({
        type: "image" as const,
        source: { type: "base64" as const, media_type: "image/jpeg" as const, data: d.replace(/^data:image\/\w+;base64,/, "") },
      })),
      { type: "text" as const, text: opts.prompt },
    ];
    try {
      return parse<T>(await claudeJSON(opts.system, blocks, opts.schema, maxTokens));
    } catch (e) {
      if (!(e instanceof Anthropic.APIError && env.groqKey)) throw e;
    }
  }
  // only the key names: a full JSON schema costs tokens the free tier doesn't have
  const keys = Object.keys((opts.schema.properties as Record<string, unknown>) ?? {}).join(", ");
  const content = [{ type: "text", text: `${opts.prompt}\n\nResponda SOMENTE com um objeto JSON com as chaves: ${keys}.` }, ...opts.images.map((url) => ({ type: "image_url", image_url: { url } }))];
  const text = await groqChat({
    model: GROQ_VISION,
    temperature: 0.2,
    max_completion_tokens: maxTokens,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: opts.system },
      { role: "user", content },
    ],
  });
  return parse<T>(text);
}
