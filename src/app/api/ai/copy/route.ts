import { aiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { chatJSON, freeTextProvider, textProvider } from "@/lib/llm";
import { trialGate } from "@/lib/plan-guard";
import { copyLang, ruleCopy, shapeAiCopy, type AiCopyRaw } from "@/lib/post-copy";
import { getSession } from "@/lib/session";
import { languageLabel } from "@/engine/language";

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
  required: ["titles", "title", "caption", "hashtags", "cta", "youtube", "tiktok", "instagram", "facebook"],
  properties: {
    titles: { type: "array", items: { type: "string" } },
    title: { type: "string" },
    caption: { type: "string" },
    hashtags: { type: "array", items: { type: "string" } },
    cta: { type: "string" },
    youtube: VARIANT,
    tiktok: VARIANT,
    instagram: VARIANT,
    facebook: VARIANT,
  },
};

const CATEGORY_LABEL: Record<string, string> = {
  curiosidade: "curiosidade / investigação narrada",
  edutainment: "edutainment / notícias",
  podcast: "podcast / entrevista",
  talkshow: "talk show / humor",
  react: "react",
  gaming: "gaming / live",
  autoridade: "autoridade / opinião",
  motion: "motion / gravação de tela",
};

type Body = { title?: string; text?: string; language?: string; source?: string; category?: string; avoid?: string[] };

/** Messages shown to the creator: no provider names, keys or configuration details. */
const NOTE_RULES = "Sugestão automática do Clipo a partir das palavras do corte. Revise antes de publicar.";
const NOTE_FALLBACK = "A sugestão com IA não está disponível agora; este texto foi montado a partir das palavras do corte. Revise antes de publicar.";

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Sua sessão expirou. Entre de novo para continuar." }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  const body = (await req.json().catch(() => null)) as Body | null;
  const title = String(body?.title ?? "").slice(0, 300);
  const text = String(body?.text ?? "").slice(0, 12_000);
  // a clip without speech (music, "sem legenda", failed transcription) still gets text from its title
  if (!title.trim() && !text.trim()) return NextResponse.json({ error: "Dê um título ao corte para gerar a descrição." }, { status: 400 });
  const language = copyLang(body?.language);
  const category = typeof body?.category === "string" ? body.category.slice(0, 30) : undefined;
  const fallback = ruleCopy({ title, text, language, category });
  // the rules only rearrange the clip's own words: when they are in another language, say so
  const source = typeof body?.source === "string" ? body.source.slice(0, 5) : null;
  const otherLang = !!source && source.slice(0, 2) !== language.slice(0, 2);
  const noteRules = otherLang ? `A IA não está disponível agora para escrever em ${languageLabel(language)}; este texto foi montado com as palavras do corte, em ${languageLabel(source)}. Revise ou traduza antes de publicar.` : NOTE_RULES;
  const noteFallback = otherLang ? noteRules : NOTE_FALLBACK;

  // the free Groq tier first; Claude only when the owner configured it on purpose
  const provider = freeTextProvider() ?? textProvider();
  if (!provider) return NextResponse.json({ ...fallback, note: noteRules, translated: false });
  // too many AI calls: the free rules still answer (never an error for the creator)
  if (await aiRateLimit(session, "copy")) return NextResponse.json({ ...fallback, note: noteFallback, translated: false });

  const avoid = (Array.isArray(body?.avoid) ? body.avoid : []).map((t) => String(t).slice(0, 120)).slice(0, 10);
  const s = fallback.subject;
  try {
    const raw = await chatJSON<AiCopyRaw>({
      name: "post_copy",
      freeOnly: provider.free,
      temperature: avoid.length ? 0.8 : 0.4,
      system: `Você escreve títulos, descrições e hashtags de vídeos curtos para criadores de conteúdo. Escreva tudo em ${languageLabel(language)} (${language}), tom natural e direto.
Regras obrigatórias:
- Use só o que é dito no trecho. Não invente fatos, números, nomes, jogos, personagens ou resultados.
- O assunto principal e os nomes citados devem aparecer quando forem o centro do trecho (ex.: se o trecho é sobre Minecraft, diga Minecraft).
- Nunca prometa viralização, alcance ou resultado ("vai viralizar", "garantido").
- Hashtags sem o #, específicas do assunto e dos nomes citados. Proibido: viral, fyp, foryou, explore, trending, shorts, reels e outras genéricas.
- CTA ligado ao tema (pergunta ou convite a comentar), nunca "curta e siga".
- No máximo 2 emojis por texto.`,
      user: `Corte de vídeo curto.
Categoria: ${category ? (CATEGORY_LABEL[category] ?? category) : "não informada"}
Assunto principal detectado: ${s.topic ?? "—"}
Nomes citados no trecho: ${s.entities.join(", ") || "nenhum"}
Palavras-chave do trecho: ${s.keywords.join(", ") || "—"}
Título atual: ${title || "—"}
Fala do trecho${otherLang ? ` (em ${languageLabel(source)}; escreva em ${languageLabel(language)}, traduzindo o sentido)` : ""}: ${text.slice(0, 4000) || "(sem fala; use só o título)"}
${avoid.length ? `\nO criador pediu novas opções. Não repita estes títulos: ${avoid.join(" | ")}` : ""}

Gere:
- titles: 5 ganchos diferentes para a tela nos 3 primeiros segundos (até 60 caracteres cada), verdadeiros ao conteúdo, variando o tipo (pergunta, número, segredo, erro, polêmica).
- title, caption, hashtags (3 a 5), cta: versão geral.
- youtube: título para YouTube Shorts (até 100 caracteres, com o assunto principal); caption como descrição curta de 1 a 3 linhas; até 3 hashtags.
- tiktok: título até 90 caracteres; caption curta e direta (1 a 2 linhas, até 150 caracteres); 3 a 5 hashtags.
- instagram: título até 90 caracteres; caption mais completa (3 a 5 linhas curtas) terminando no CTA; 3 a 5 hashtags.
- facebook: título até 90 caracteres; caption de 2 a 3 linhas com contexto; até 3 hashtags.
Não escreva as hashtags dentro de caption: elas vão só no campo hashtags.`,
      schema: SCHEMA,
      maxTokens: 2200,
    });
    return NextResponse.json(shapeAiCopy(raw, fallback, provider.label, `${title} ${text}`));
  } catch (err) {
    // the AI failing never leaves the creator without text: rule-based copy, flagged
    console.warn("ai copy failed", err instanceof Error ? err.message : err);
    return NextResponse.json({ ...fallback, note: noteFallback, translated: false });
  }
}
