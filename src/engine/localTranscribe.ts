"use client";

import type { Word } from "./types";

const LANG: Record<string, string> = { pt: "portuguese", en: "english", es: "spanish", fr: "french", de: "german", it: "italian", ja: "japanese", ko: "korean", hi: "hindi", ar: "arabic", ru: "russian", zh: "chinese" };

/** Runs Whisper inside a Web Worker so the UI stays smooth. */
export function transcribeLocally(
  audio: Float32Array,
  language: string,
  onProgress: (stage: "download" | "transcribe", p: number) => void,
): Promise<Word[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./whisper.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ type: string; progress?: number; words?: Word[]; message?: string }>) => {
      const m = e.data;
      if (m.type === "download") onProgress("download", m.progress ?? 0);
      if (m.type === "ready") onProgress("transcribe", 0);
      if (m.type === "progress") onProgress("transcribe", m.progress ?? 0);
      if (m.type === "done") {
        worker.terminate();
        resolve(m.words ?? []);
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
    // "auto": the model detects the language itself (no forced translation)
    worker.postMessage({ type: "transcribe", audio: copy, language: LANG[language] }, [copy.buffer]);
  });
}
