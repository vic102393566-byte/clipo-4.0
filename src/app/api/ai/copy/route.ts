import { NextResponse } from "next/server";
import { chatJSON, LLMError, textProvider } from "@/lib/llm";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titles", "caption", "hashtags"],
  properties: {
    titles: { type: "array", items: { type: "string" } },
    caption: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
  },
};

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  if (!textProvider()) return NextResponse.json({ error: "IA não configurada", code: "no_key" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { title?: string; text?: string; platform?: string } | null;
  if (!body?.text) return NextResponse.json({ error: "Texto do corte ausente" }, { status: 400 });
  try {
    const out = await chatJSON<{ titles: string[]; caption: string; hashtags: string[] }>({
      name: "post_copy",
      system:
        "Você escreve para criadores de conteúdo brasileiros. Tom natural e direto, sem clichês de marketing e sem exagero de emojis. Responda sempre em português do Brasil.",
      user: `Corte de vídeo curto${body.platform ? ` para ${body.platform}` : ""}.
Título atual: ${body.title ?? ""}
Fala do trecho: ${body.text.slice(0, 3000)}

Gere:
- titles: 5 ganchos diferentes para a tela nos 3 primeiros segundos (até 60 caracteres cada), variando o tipo (pergunta, número, segredo, erro, polêmica).
- caption: legenda do post (2 a 4 linhas curtas) terminando com um convite para comentar ou seguir.
- hashtags: 5 hashtags relevantes, sem o #.`,
      schema: SCHEMA,
      maxTokens: 1500,
    });
    return NextResponse.json(out);
  } catch (err) {
    const status = err instanceof LLMError ? err.status : 502;
    return NextResponse.json({ error: err instanceof Error ? err.message : "Falha na IA" }, { status });
  }
}
