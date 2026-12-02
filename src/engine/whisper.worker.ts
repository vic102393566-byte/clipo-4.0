/// <reference lib="webworker" />
// On-device transcription (Whisper via transformers.js). Used when no
// transcription API key is configured: free, private, works offline after
// the first model download.

import { env, pipeline } from "@huggingface/transformers";

type In = { type: "transcribe"; audio: Float32Array; language?: string; model?: string };

env.allowLocalModels = false;

type Transcriber = (audio: Float32Array, opts: Record<string, unknown>) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>;

let transcriber: Transcriber | null = null;
let loadedModel = "";

async function load(model: string) {
  if (transcriber && loadedModel === model) return transcriber;
  const hasGpu = typeof navigator !== "undefined" && "gpu" in navigator && !!(await (navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } }).gpu.requestAdapter().catch(() => null));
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

self.onmessage = async (e: MessageEvent<In>) => {
  const msg = e.data;
  if (msg.type !== "transcribe") return;
  try {
    const t = await load(msg.model ?? "Xenova/whisper-base");
    const total = msg.audio.length / 16000;
    const step = 120; // seconds per pass, so we can report progress
    const words: { w: string; s: number; e: number }[] = [];
    for (let start = 0; start < total; start += step) {
      const end = Math.min(total, start + step);
      const slice = msg.audio.subarray(Math.floor(start * 16000), Math.floor(end * 16000));
      const out = await t(slice, {
        ...(msg.language ? { language: msg.language } : {}),
        task: "transcribe",
        return_timestamps: "word",
        chunk_length_s: 30,
        stride_length_s: 5,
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
    self.postMessage({ type: "done", words });
  } catch (err) {
    self.postMessage({ type: "error", message: err instanceof Error ? err.message : String(err) });
  }
};
