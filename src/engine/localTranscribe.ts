"use client";

import type { Word } from "./types";

/**
 * Runs Whisper inside a Web Worker so the UI stays smooth. The worker detects
 * the spoken language itself; `expected` (the creator's choice or the track tag)
 * is used only if detection fails. Never forces a language onto the audio.
 */
export function transcribeLocally(
  audio: Float32Array,
  expected: string,
  onProgress: (stage: "download" | "transcribe", p: number) => void,
): Promise<{ words: Word[]; language: string | null }> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ type: string; progress?: number; words?: Word[]; language?: string; message?: string }>) => {
      const m = e.data;
      if (m.type === "download") onProgress("download", m.progress ?? 0);
      if (m.type === "ready") onProgress("transcribe", 0);
      if (m.type === "progress") onProgress("transcribe", m.progress ?? 0);
      if (m.type === "done") {
        worker.terminate();
        resolve({ words: m.words ?? [], language: m.language ?? null });
      }
      if (m.type === "error") {
        worker.terminate();
        reject(new Error(m.message));
      }
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || "Falha no transcritor local"));
    };
    // copy so the caller keeps its buffer
    const copy = audio.slice();
    worker.postMessage({ type: "transcribe", audio: copy, language: expected && expected !== "auto" ? expected : undefined }, [copy.buffer]);
  });
}
