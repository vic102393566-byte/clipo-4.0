"use client";

import { chunkPlan } from "./analysis";
import { languageFromWhisper } from "./language";
import { encodeWav, TARGET_RATE } from "./media";
import type { Range, Word } from "./types";

export class TranscriptionUnavailable extends Error {}
/** The plan's monthly hours are used up. */
export class UsageLimitError extends Error {}

async function pool<T, R>(items: T[], size: number, fn: (item: T, i: number) => Promise<R>) {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    }),
  );
  return out;
}

type ChunkResult = { words: Word[]; language: string | null };

async function sendChunk(wav: Blob, language: string, prompt: string, projectId: string | undefined, attempt = 0): Promise<ChunkResult> {
  const fd = new FormData();
  fd.append("file", wav, "audio.wav");
  fd.append("language", language || "auto");
  if (prompt) fd.append("prompt", prompt);
  if (projectId) fd.append("projectId", projectId);
  const r = await fetch("/api/transcribe", { method: "POST", body: fd });
  if (r.status === 503) throw new TranscriptionUnavailable("no_provider");
  if (r.status === 402) throw new UsageLimitError("Você usou todas as horas do seu plano neste mês. Faça upgrade em Planos para continuar.");
  if ((r.status === 429 || r.status >= 500) && attempt < 4) {
    await new Promise((res) => setTimeout(res, 1500 * 2 ** attempt));
    return sendChunk(wav, language, prompt, projectId, attempt + 1);
  }
  // the free server quota is used up (429 that outlasts the retries): transcribe on the device instead of failing
  if (r.status === 429) throw new TranscriptionUnavailable("rate_limited");
  if (!r.ok) throw new Error(`Transcrição falhou (${r.status})`);
  const data = (await r.json()) as { words: Word[]; language?: string | null };
  return { words: data.words, language: languageFromWhisper(data.language) };
}

export async function transcribe(
  samples: Float32Array,
  silences: Range[],
  duration: number,
  language: string,
  onProgress?: (done: number, total: number) => void,
  prompt = "",
  projectId?: string,
): Promise<{ words: Word[]; language: string | null }> {
  const plan = chunkPlan(duration, silences, 95);
  let done = 0;
  onProgress?.(0, plan.length);
  const run = async (chunk: (typeof plan)[number], lang: string) => {
    const slice = samples.subarray(Math.floor(chunk.s * TARGET_RATE), Math.floor(chunk.e * TARGET_RATE));
    const res = await sendChunk(encodeWav(slice), lang, prompt, projectId);
    onProgress?.(++done, plan.length);
    return { language: res.language, words: res.words.map((w) => ({ w: w.w, s: +(w.s + chunk.s).toFixed(3), e: +(w.e + chunk.s).toFixed(3) })) };
  };
  // "auto": the first part detects the language, the rest is transcribed in it (no mixed-language captions)
  let lang = language || "auto";
  const parts: { words: Word[]; language: string | null }[] = [];
  let rest = plan;
  if (lang === "auto" && plan.length) {
    const first = await run(plan[0], "auto");
    parts.push(first);
    lang = first.language ?? "auto";
    rest = plan.slice(1);
  }
  parts.push(...(await pool(rest, 3, (chunk) => run(chunk, lang))));
  return { words: parts.flatMap((p) => p.words).filter((w) => w.w.length > 0), language: lang === "auto" ? (parts[0]?.language ?? null) : lang };
}
