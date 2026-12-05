"use client";

import type { Word } from "./types";

type Out = { words: Word[]; language: string | null };
type Msg = { type: string; progress?: number; words?: Word[]; language?: string; message?: string; device?: string };

/**
 * Whisper's word timestamps on the device come late: measured against speech with exact word
 * times, words started 0.15–0.45 s (median 0.27 s) after they were spoken, with no drift.
 * Shifting by 0.2 s (below the smallest lag measured) keeps captions on the voice without
 * ever showing a word clearly before it is said.
 */
export const LOCAL_WORD_LAG = 0.2;

export function alignLocalWords(words: Word[]): Word[] {
  return words.map((w) => {
    const s = Math.max(0, +(w.s - LOCAL_WORD_LAG).toFixed(3));
    return { ...w, s, e: Math.max(+(s + 0.05).toFixed(3), +(w.e - LOCAL_WORD_LAG).toFixed(3)) };
  });
}

/** No message from a GPU run for this long = the GPU path is stuck: retry on the CPU (WASM). */
export const GPU_STALL_MS = 120_000;

/**
 * Runs Whisper inside a Web Worker so the UI stays smooth. The worker detects
 * the spoken language itself; `expected` (the creator's choice or the track tag)
 * is used only if detection fails. Never forces a language onto the audio.
 *
 * Some devices expose a WebGPU adapter that never finishes (weak or emulated GPUs):
 * a GPU run that goes silent is stopped and redone on the CPU instead of hanging.
 */
export async function transcribeLocally(
  audio: Float32Array,
  expected: string,
  onProgress: (stage: "download" | "transcribe", p: number) => void,
  makeWorker: () => Worker = () => new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" }),
): Promise<Out> {
  try {
    return await run(audio, expected, onProgress, makeWorker, false);
  } catch (err) {
    if (!(err instanceof GpuStall)) throw err;
    return run(audio, expected, onProgress, makeWorker, true);
  }
}

class GpuStall extends Error {}

function run(audio: Float32Array, expected: string, onProgress: (stage: "download" | "transcribe", p: number) => void, makeWorker: () => Worker, wasm: boolean): Promise<Out> {
  return new Promise((resolve, reject) => {
    const worker = makeWorker();
    // unknown until "ready": the GPU can also hang while the model is being compiled
    let gpu: boolean | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const finish = () => {
      clearTimeout(timer);
      worker.terminate();
    };
    // first attempt only: armed until the worker says it runs on the CPU (downloads report progress on their own)
    const arm = () => {
      clearTimeout(timer);
      if (gpu !== false && !wasm)
        timer = setTimeout(() => {
          finish();
          reject(new GpuStall("GPU sem resposta"));
        }, GPU_STALL_MS);
    };
    worker.onmessage = (e: MessageEvent<Msg>) => {
      const m = e.data;
      if (m.type === "download") onProgress("download", m.progress ?? 0);
      if (m.type === "ready") {
        gpu = m.device === "webgpu";
        onProgress("transcribe", 0);
      }
      if (m.type === "progress") onProgress("transcribe", m.progress ?? 0);
      if (m.type === "done") {
        finish();
        return resolve({ words: alignLocalWords(m.words ?? []), language: m.language ?? null });
      }
      if (m.type === "error") {
        finish();
        return reject(new Error(m.message));
      }
      arm();
    };
    worker.onerror = (e) => {
      finish();
      reject(new Error(e.message || "Falha no transcritor local"));
    };
    // copy so the caller keeps its buffer
    const copy = audio.slice();
    arm();
    worker.postMessage({ type: "transcribe", audio: copy, language: expected && expected !== "auto" ? expected : undefined, device: wasm ? "wasm" : undefined }, [copy.buffer]);
  });
}
