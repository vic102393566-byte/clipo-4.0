import { aiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { chatJSON, textProvider } from "@/lib/llm";
import { trialGate } from "@/lib/plan-guard";
import { ruleCopy, shapeAiCopy, type AiCopyRaw } from "@/lib/post-copy";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

const VARIANT = {
  type: "object",
  additionalProperties: false,
  required: ["title", "caption", "hashtags"],
  properties: { title: { type: "string" }, caption: { type: "string" }, hashtags: { type: "array", items: { type: "string" } } },
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["titles", "title", "caption", "hashtags", "cta", "tiktok", "instagram", "youtube"],
  properties: {
    titles: { type: "array", items: { type: "string" } },
    title: { type: "string" },
    caption: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
    cta: { type: "string" },
    tiktok: VARIANT,
    instagram: VARIANT,
    youtube: VARIANT,
  },
};

const LANG_NAME: Record<string, string> = { pt: "português do Brasil", en: "inglês", es: "espanhol" };

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  const limited = await aiRateLimit(session, "copy");
  if (limited) return limited;
  const body = (await req.json().catch(() => null)) as { title?: string; text?: string; language?: string } | null;
  if (!body?.text) return NextResponse.json({ error: "Texto do corte ausente" }, { status: 400 });
  const language = body.language === "en" || body.language === "es" ? body.language : "pt";
  const fallback = ruleCopy({ title: String(body.title ?? ""), text: body.text, language });

  // no AI key: the free rule-based copy, built only from words said in the clip
  const provider = textProvider();
  if (!provider) return NextResponse.json({ ...fallback, note: "Gerado pelas regras do Clipo (sem IA configurada)." });

  try {
    const raw = await chatJSON<AiCopyRaw>({
      name: "post_copy",
      system: `Você escreve textos de publicação para criadores de conteúdo. Tom natural e direto, no idioma ${LANG_NAME[language]}.
Regras obrigatórias:
- Use só o que é dito no trecho. Não invente fatos, números, nomes ou resultados.
- Nunca prometa viralização, alcance ou resultado ("vai viralizar", "garantido").
- Hashtags: de 3 a 5, específicas do assunto falado no trecho, sem o #. Proibido: viral, fyp, foryou, explore, trending e similares genéricas.
- O CTA deve ser ligado ao conteúdo (uma pergunta ou convite a comentar sobre o tema), nunca "curta e siga".
- Sem excesso de emojis (no máximo 2).`,
      user: `Corte de vídeo curto.
Título atual: ${body.title ?? ""}
Fala do trecho: ${body.text.slice(0, 3000)}

Gere:
- titles: 5 ganchos diferentes para a tela nos 3 primeiros segundos (até 60 caracteres cada), verdadeiros ao conteúdo, variando o tipo (pergunta, número, segredo, erro, polêmica).
- title: título do post (até 90 caracteres).
- caption: descrição contextualizada de 2 a 4 linhas curtas.
- hashtags: 3 a 5 hashtags do assunto.
- cta: uma frase de chamada ligada ao tema.
- tiktok: texto curto e direto, título até 90 caracteres, 3 a 5 hashtags.
- instagram: descrição um pouco mais completa (até 5 linhas), 3 a 5 hashtags.
- youtube: title até 100 caracteres (para Shorts), caption como descrição, até 3 hashtags.`,
      schema: SCHEMA,
      maxTokens: 1800,
    });
    return NextResponse.json(shapeAiCopy(raw, fallback, provider.label));
  } catch (err) {
    // the AI failing never leaves the creator without text: rule-based copy, flagged
    console.warn("ai copy failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ ...fallback, note: "A IA não respondeu agora; texto gerado pelas regras do Clipo." });
  }
}
