import { aiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { LANGUAGES, languageLabel } from "@/engine/language";
import { chatJSON, freeTextProvider, LLMError } from "@/lib/llm";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

// Optional caption translation. Only a free provider is used (Groq free tier):
// no paid service is called for this extra. The audio is never translated.

const MAX_LINES = 80;
const MAX_CHARS = 9000;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["lines"],
  properties: { lines: { type: "array", items: { type: "string" } } },
};

/** Whether translation is offered at all (a free provider is configured). Reveals no key. */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const p = freeTextProvider();
  return NextResponse.json({ available: !!p, provider: p?.label ?? null });
}

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  const limited = await aiRateLimit(session, "translate");
  if (limited) return limited;
  const provider = freeTextProvider();
  if (!provider) return NextResponse.json({ error: "A tradução de legendas não está disponível no momento. As legendas continuam no idioma falado.", code: "no_free_ai" }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { lines?: unknown; target?: unknown; source?: unknown } | null;
  const target = String(body?.target ?? "");
  if (!LANGUAGES.some((l) => l.id === target && l.id !== "auto")) return NextResponse.json({ error: "Idioma de destino inválido" }, { status: 400 });
  const lines = Array.isArray(body?.lines) ? body.lines.map((l) => String(l ?? "").slice(0, 400)) : [];
  if (!lines.length || lines.length > MAX_LINES || lines.join("").length > MAX_CHARS) return NextResponse.json({ error: "Envie de 1 a 80 frases por vez" }, { status: 400 });
  const source = body?.source ? languageLabel(String(body.source)) : "o idioma original";

  try {
    const out = await chatJSON<{ lines: string[] }>({
      name: "caption_translation",
      freeOnly: true,
      maxTokens: 4000,
      system:
        `You translate short-video captions from ${source} into ${languageLabel(target)} (${target}). ` +
        "Return exactly one translated line per input line, in the same order, same count. Keep it natural and spoken, " +
        "short like a caption, no explanations, no quotes. Keep names, numbers and brands. Never add content.",
      user: JSON.stringify({ lines }),
      schema: SCHEMA,
    });
    const tr = Array.isArray(out.lines) ? out.lines.map((l) => String(l ?? "").trim()) : [];
    if (tr.length !== lines.length) return NextResponse.json({ error: "A tradução voltou incompleta. Tente de novo." }, { status: 502 });
    return NextResponse.json({ lines: tr, provider: provider.label });
  } catch (e) {
    const status = e instanceof LLMError ? e.status : 502;
    return NextResponse.json({ error: "Não foi possível traduzir agora." }, { status: status >= 400 && status < 600 ? status : 502 });
  }
}
