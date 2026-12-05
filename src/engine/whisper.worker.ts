/// <reference lib="webworker" />
// On-device transcription (Whisper via transformers.js). Used when no
// transcription API key is configured: free, private, works offline after
// the first model download.
//
// The spoken language is always DETECTED here, never assumed: without a
// language, transformers.js falls back to English and Whisper then TRANSLATES
// a Portuguese video into English. The detection reads Whisper's own language
// tokens on the first 30 s (one decoder step), the same method validated on the
// 53 reference videos (tools/referencias/transcrever.mjs).

import { env, pipeline, Tensor } from "@huggingface/transformers";

type In = { type: "transcribe"; audio: Float32Array; language?: string; model?: string; device?: "wasm" };

env.allowLocalModels = false;

type Transcriber = ((audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>) & {
  processor: (audio: Float32Array) => Promise<{ input_features: unknown }>;
  tokenizer: { convert_tokens_to_ids: (t: string) => number };
  model: (inputs: Record<string, unknown>) => Promise<{ logits: { data: ArrayLike<number>; dims: number[] } }>;
};

const LANGS = ["pt", "en", "es", "fr", "de", "it", "ja", "ko", "zh", "ru", "ar", "hi"] as const;
const NAME: Record<string, string> = { pt: "portuguese", en: "english", es: "spanish", fr: "french", de: "german", it: "italian", ja: "japanese", ko: "korean", hi: "hindi", ar: "arabic", ru: "russian", zh: "chinese" };

let transcriber: Transcriber | null = null;
let loadedModel = "";

async function load(model: string, forceWasm = false) {
  if (transcriber && loadedModel === model) return transcriber;
  const hasGpu = !forceWasm && typeof navigator !== "undefined" && "gpu" in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
  const files = new Map<string, number>();
  const make = (device: "webgpu" | "wasm") =>
    pipeline("automatic-speech-recognition", model, {
      device,
      dtype: device === "webgpu" ? { encoder_model: "fp32", decoder_model_merged: "q4" } : "q8",
      progress_callback: (p: { status: string; file?: string; progress?: number; loaded?: number; total?: number }) => {
        if (p.status === "progress" && p.file && p.total) {
          files.set(p.file, (p.loaded ?? 0) / p.total);
          const avg = [...files.values()].reduce((a, b) => a + b, 0) / files.size;
          self.postMessage({ type: "download", progress: avg });
        }
      },
    } as never) as unknown as Promise<Transcriber>;
  try {
    transcriber = await make(hasGpu ? "webgpu" : "wasm");
  } catch {
    transcriber = await make("wasm");
  }
  loadedModel = model;
  self.postMessage({ type: "ready", device: hasGpu ? "webgpu" : "wasm" });
  return transcriber;
}

/** Probability of each language from Whisper's language tokens (softmax over the candidates). */
async function detectLanguage(t: Transcriber, audio: Float32Array): Promise<{ language: string; probability: number } | null> {
  try {
    const { input_features } = await t.processor(audio.subarray(0, 16000 * 30));
    const id = (tok: string) => t.tokenizer.convert_tokens_to_ids(tok);
    const sot = id("<|startoftranscript|>");
    const out = await t.model({ input_features, decoder_input_ids: new Tensor("int64", BigInt64Array.from([BigInt(sot)]), [1, 1]) });
    const logits = out.logits.data;
    const V = out.logits.dims[out.logits.dims.length - 1];
    const scores = LANGS.map((l) => [l, Number(logits[logits.length - V + id(`<|${l}|>`)])] as const);
    const max = Math.max(...scores.map((s) => s[1]));
    const exp = scores.map(([l, v]) => [l, Math.exp(v - max)] as const);
    const sum = exp.reduce((a, [, v]) => a + v, 0);
    const best = [...exp].sort((a, b) => b[1] - a[1])[0];
    return { language: best[0], probability: best[1] / sum };
  } catch {
    return null;
  }
}

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type !== "transcribe") return;
  try {
    const t = await load(msg.model ?? "Xenova/whisper-base", msg.device === "wasm");
    // the creator's choice is only what they expect to hear; the audio decides
    const detected = await detectLanguage(t, msg.audio);
    const language = detected?.language ?? msg.language ?? null;
    if (!language) throw new Error("Não foi possível identificar o idioma do áudio no aparelho.");
    self.postMessage({ type: "language", language, probability: detected?.probability ?? null });
    const total = msg.audio.length / 16000;
    const step = 120; // seconds per pass, so we can report progress
    const words: { w: string; s: number; e: number }[] = [];
    for (let start = 0; start < total; start += step) {
      const end = Math.min(total, start + step);
      const slice = msg.audio.subarray(Math.floor(start * 16000), Math.floor(end * 16000));
      const out = await t(slice, {
        language: NAME[language] ?? language,
        task: "transcribe",
        return_timestamps: "word",
        chunk_length_s: 30,
        stride_length_s: 5,
        // guards against Whisper repetition loops on music-only stretches
        max_new_tokens: 220,
        no_repeat_ngram_size: 4,
      });
      for (const c of out.chunks ?? []) {
        const text = c.text.trim();
        if (!text) continue;
        const s = (c.timestamp[0] ?? 0) + start;
        const en = (c.timestamp[1] ?? c.timestamp[0] + 0.3) + start;
        words.push({ w: text, s: +s.toFixed(3), e: +Math.max(en, s + 0.05).toFixed(3) });
      }
      self.postMessage({ type: "progress", progress: end / total });
    }
    self.postMessage({ type: "done", words, language });
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
