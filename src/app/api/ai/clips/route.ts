import { publicError } from "@/lib/public-error";
import { aiRateLimit } from "@/lib/rate-limit";
import { NextResponse } from "next/server";
import { chatJSON, LLMError, textProvider } from "@/lib/llm";
import { condense } from "@/lib/clip-review";
import { trialGate } from "@/lib/plan-guard";
import { getSession } from "@/lib/session";

export const maxDuration = 120;

const HOOKS = ["pergunta", "erro", "lista", "segredo", "historia", "polemica"] as const;

type In = { id: string; text: string; duration: number };
type Out = {
  id: string;
  hook: number;
  clarity: number;
  value: number;
  emotion: number;
  title: string;
  hookLine: string;
  hookType: (typeof HOOKS)[number];
  why: string[];
  keep: boolean;
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["clips"],
  properties: {
    clips: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["id", "hook", "clarity", "value", "emotion", "title", "hookLine", "hookType", "why", "keep"],
        properties: {
          id: { type: "string" },
          hook: { type: "integer" },
          clarity: { type: "integer" },
          value: { type: "integer" },
          emotion: { type: "integer" },
          title: { type: "string" },
          hookLine: { type: "string" },
          hookType: { type: "string", enum: [...HOOKS] },
          why: { type: "array", items: { type: "string" } },
          keep: { type: "boolean" },
        },
      },
    },
  },
};

const SYSTEM = `Você é editor-chefe de cortes virais para TikTok, Reels e Shorts no Brasil.
Avalie cada trecho candidato de um vídeo bruto com honestidade — a maioria dos trechos é mediana.

Notas de 0 a 10 (inteiros):
- hook: a primeira frase faz alguém parar de rolar o feed? (pergunta forte, número, quebra de padrão, segredo, erro comum, polêmica). Frase genérica = 2 a 4.
- clarity: o trecho se entende sozinho, sem o resto do vídeo, e termina numa ideia completa?
- value: entrega algo concreto — dica, número, história com virada, informação nova?
- emotion: provoca reação — surpresa, riso, indignação, identificação?

Também:
- title: chamada curta para o post, até 60 caracteres, no tom do criador, sem aspas.
- hookLine: frase de gancho para aparecer na tela nos 3 primeiros segundos, até 70 caracteres, baseada no que é dito.
- hookType: o tipo de gancho predominante.
- why: 2 motivos curtos (até 70 caracteres cada), em minúsculas, explicando a nota.
- keep: false se o trecho não funciona sozinho de jeito nenhum.
Trechos longos chegam com o início e o fim, separados por "[…]": avalie o trecho inteiro (o fim mostra se a ideia fecha) e não penalize a parte omitida.
Use exatamente os ids recebidos.`;


export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Não autenticado" }, { status: 401 });
  const blocked = await trialGate(session, { allowExhausted: true });
  if (blocked) return blocked;
  const limited = await aiRateLimit(session, "clips");
  if (limited) return limited;
  const provider = textProvider();
  if (!provider) return NextResponse.json({ error: "A análise com IA não está disponível no momento; os cortes seguem as regras do Clipo.", code: "no_key" }, { status: 503 });

  const body = (await req.json().catch(() => null)) as { candidates?: In[]; language?: string } | null;
  // the on-screen hook goes on top of the captions: same language as what is heard
  const LANGS: Record<string, string> = { pt: "português do Brasil", en: "inglês", es: "espanhol", fr: "francês", de: "alemão", it: "italiano" };
  const lang = LANGS[String(body?.language ?? "pt")] ?? "o mesmo idioma da fala";
  const candidates = (body?.candidates ?? []).slice(0, 30).map((c) => ({ ...c, text: condense(String(c.text ?? "")) }));
  if (!candidates.length) return NextResponse.json({ error: "Nenhum candidato" }, { status: 400 });

  // small batches keep each request under the free tier's tokens-per-minute cap
  const results: Out[] = [];
  try {
    for (let i = 0; i < candidates.length; i += 7) {
      const batch = candidates.slice(i, i + 7);
      const user = batch.map((c) => `[${c.id}] (${Math.round(c.duration)} s)\n${c.text}`).join("\n\n");
      const system = `${SYSTEM}\nEscreva title, hookLine e why em ${lang} (o idioma falado no vídeo).`;
      const out = await chatJSON<{ clips: Out[] }>({ system, user, schema: SCHEMA, name: "clip_review", maxTokens: 2600 });
      results.push(...(out.clips ?? []));
    }
  } catch (err) {
    if (!results.length) {
      const status = err instanceof LLMError ? err.status : 502;
      return NextResponse.json({ ...publicError(err, "A análise com IA não respondeu agora; os cortes seguem as regras do Clipo.", session) }, { status });
    }
  }
  const clamp = (n: number) => Math.max(0, Math.min(10, Math.round(Number(n) || 0)));
  return NextResponse.json({
    provider: provider.label,
    results: results.map((r) => ({ ...r, hook: clamp(r.hook), clarity: clamp(r.clarity), value: clamp(r.value), emotion: clamp(r.emotion), title: String(r.title).slice(0, 80), hookLine: String(r.hookLine).slice(0, 90) })),
  });
}
