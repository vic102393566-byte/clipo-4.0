"use client";

import { chunkPlan } from "./analysis";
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

async function sendChunk(wav: Blob, language: string, prompt: string, projectId: string | undefined, attempt = 0): Promise<Word[]> {
  const fd = new FormData();
  fd.append("file", wav, "audio.wav");
  fd.append("language", language);
  if (prompt) fd.append("prompt", prompt);
  if (projectId) fd.append("projectId", projectId);
  const r = await fetch("/api/transcribe", { method: "POST", body: fd });
  if (r.status === 503) throw new TranscriptionUnavailable("no_provider");
  if (r.status === 402) throw new UsageLimitError("Você usou todas as horas do seu plano neste mês. Faça upgrade em Planos para continuar.");
  if ((r.status === 429 || r.status >= 500) && attempt < 4) {
    await new Promise((res) => setTimeout(res, 1500 * 2 ** attempt));
    return sendChunk(wav, language, prompt, projectId, attempt + 1);
  }
  if (!r.ok) throw new Error(`Transcrição falhou (${r.status})`);
  const data = (await r.json()) as { words: Word[] };
  return data.words;
}

export async function transcribe(
  samples: Float32Array,
  silences: Range[],
  duration: number,
  language: string,
  onProgress?: (done: number, total: number) => void,
  prompt = "",
  projectId?: string,
): Promise<Word[]> {
  const plan = chunkPlan(duration, silences, 95);
  let done = 0;
  onProgress?.(0, plan.length);
  const parts = await pool(plan, 3, async (chunk) => {
    const slice = samples.subarray(Math.floor(chunk.s * TARGET_RATE), Math.floor(chunk.e * TARGET_RATE));
    const words = await sendChunk(encodeWav(slice), language, prompt, projectId);
    onProgress?.(++done, plan.length);
    return words.map((w) => ({ w: w.w, s: +(w.s + chunk.s).toFixed(3), e: +(w.e + chunk.s).toFixed(3) }));
  });
  return parts.flat().filter((w) => w.w.length > 0);
}
