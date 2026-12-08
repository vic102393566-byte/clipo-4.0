import { aiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { CAPTION_STYLES } from "@/engine/captions";
import { EDIT_PRESETS } from "@/engine/presets";
import { LLMError, visionJSON, visionProvider } from "@/lib/llm";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";

export const maxDuration = 60;

const ZOOM = ["off", "punch", "emphasis", "push", "mix"] as const;
const TRANSITION = ["none", "flash", "zoom", "whip", "glitch", "fade"] as const;
const FILTER = ["natural", "vibrante", "quente", "frio", "cinema", "pb", "retro", "drama"] as const;
const HOOK = ["card", "banner", "sticker", "neon", "minimal"] as const;
const SFX = ["off", "suave", "viral", "gamer"] as const;

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["captionStyle", "preset", "zoomMode", "transition", "filter", "hookStyle", "sfx", "captionPosition", "wordsPerPage", "uppercase", "emojis", "keywordHighlight", "summary"],
  properties: {
    captionStyle: { type: "string" },
    preset: { type: "string" },
    zoomMode: { type: "string", enum: [...ZOOM] },
    transition: { type: "string", enum: [...TRANSITION] },
    filter: { type: "string", enum: [...FILTER] },
    hookStyle: { type: "string", enum: [...HOOK] },
    sfx: { type: "string", enum: [...SFX] },
    captionPosition: { type: "string", enum: ["top", "middle", "bottom"] },
    wordsPerPage: { type: "integer" },
    uppercase: { type: "boolean" },
    emojis: { type: "boolean" },
    keywordHighlight: { type: "boolean" },
    summary: { type: "string" },
  },
};

type Out = {
  captionStyle: string;
  preset: string;
  zoomMode: (typeof ZOOM)[number];
  transition: (typeof TRANSITION)[number];
  filter: (typeof FILTER)[number];
  hookStyle: (typeof HOOK)[number];
  sfx: (typeof SFX)[number];
  captionPosition: "top" | "middle" | "bottom";
  wordsPerPage: number;
  uppercase: boolean;
  emojis: boolean;
  keywordHighlight: boolean;
  summary: string;
};

const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  const limited = await aiRateLimit(session, "style");
  if (limited) return limited;
  if (!visionProvider()) return NextResponse.json({ error: "A leitura de vídeo de referência não está disponível no momento. Escolha um estilo da lista.", code: "no_key" }, { status: 503 });
  const body = (await req.json().catch(() => null)) as { frames?: string[]; cutsPerMinute?: number; avgShot?: number; motion?: number; vertical?: boolean } | null;
  const frames = (body?.frames ?? []).filter((f) => typeof f === "string" && f.startsWith("data:image/") && f.length < 400_000).slice(0, 3); // the free vision model accepts at most 3 images
  if (!frames.length) return NextResponse.json({ error: "Envie quadros do vídeo" }, { status: 400 });
  const cpm = Math.max(0, Number(body?.cutsPerMinute) || 0);

  // compact lists: the free vision model allows ~7k input tokens per minute, images included
  const byTag = new Map<string, string[]>();
  for (const st of CAPTION_STYLES) byTag.set(st.tag, [...(byTag.get(st.tag) ?? []), st.id]);
  const styles = [...byTag].map(([tag, ids]) => `${tag}: ${ids.join(", ")}`).join(" | ");
  const presets = EDIT_PRESETS.map((p) => p.id).join(", ");
  const prompt = `Estes são ${frames.length} quadros de um vídeo curto de referência que o criador quer imitar.
Medidas do vídeo: ${cpm} cortes por minuto, plano médio de ${body?.avgShot ?? "?"} s, movimento ${body?.motion ?? "?"} (0 a 1), formato ${body?.vertical ? "vertical" : "horizontal"}.

Escolha a configuração do Clipo mais parecida com a edição desse vídeo:
- captionStyle: id do estilo de legenda mais parecido (por grupo): ${styles}
- preset: ${presets}
- zoomMode: off, punch, emphasis, push, mix. transition: none, flash, zoom, whip, glitch, fade (muitos cortes/min = flash, zoom ou whip).
- filter: natural, vibrante, quente, frio, cinema, pb, retro, drama. hookStyle: card, banner, sticker, neon, minimal. sfx: off, suave, viral, gamer.
- captionPosition: top, middle ou bottom. wordsPerPage: 1 a 6. uppercase, emojis, keywordHighlight: o que aparece nos quadros.
- summary: uma frase em português do Brasil descrevendo o estilo.`;

  try {
    const out = await visionJSON<Partial<Out>>({
      system: "Você é um editor de vídeos curtos que reconhece estilos de edição. Responda só com o JSON pedido.",
      prompt,
      images: frames,
      schema: SCHEMA,
      name: "reference_style",
      maxTokens: 900,
    });
    const ids = new Set(CAPTION_STYLES.map((s) => s.id));
    const presetIds = new Set(EDIT_PRESETS.map((p) => p.id));
    let zoomMode = oneOf(out.zoomMode, ZOOM, "punch");
    let transition = oneOf(out.transition, TRANSITION, "flash");
    // the measured rhythm wins over a guess from four still frames
    if (cpm >= 18 && zoomMode === "off") zoomMode = "punch";
    if (cpm >= 18 && transition === "none") transition = "flash";
    if (cpm > 0 && cpm < 5 && (transition === "flash" || transition === "glitch")) transition = "fade";
    const result = {
      captionStyle: ids.has(String(out.captionStyle)) ? String(out.captionStyle) : "marca-texto",
      preset: presetIds.has(String(out.preset)) ? String(out.preset) : "viral",
      zoomMode,
      transition,
      filter: oneOf(out.filter, FILTER, "natural"),
      hookStyle: oneOf(out.hookStyle, HOOK, "card"),
      sfx: oneOf(out.sfx, SFX, cpm >= 15 ? "viral" : "suave"),
      captionY: out.captionPosition === "top" ? 0.24 : out.captionPosition === "middle" ? 0.5 : 0.7,
      wordsPerPage: Math.max(1, Math.min(6, Math.round(Number(out.wordsPerPage) || 3))),
      uppercase: out.uppercase !== false,
      emojis: Boolean(out.emojis),
      keywordHighlight: out.keywordHighlight !== false,
      minSilence: cpm >= 20 ? 0.3 : cpm >= 10 ? 0.45 : 0.7,
      summary: String(out.summary ?? "").slice(0, 240),
    };
    return NextResponse.json({ provider: visionProvider()?.label, style: result, measured: { cutsPerMinute: cpm, avgShot: body?.avgShot ?? null } });
  } catch (err) {
    console.error("ai/style", err);
    const status = err instanceof LLMError ? err.status : 502;
    return NextResponse.json({ error: status === 429 ? "A IA está ocupada agora. Tente de novo em 1 minuto." : "A IA não conseguiu ler esse vídeo agora. Tente de novo." }, { status });
  }
}
