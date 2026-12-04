#!/usr/bin/env node
// Local speech transcription of ONE reference video (Whisper small, Apache-2.0, runs on CPU).
//
//   node tools/referencias/transcrever.mjs --file "<video>" --id <id> [--ffmpeg <bin dir>]
//
// 1. FFmpeg extracts 16 kHz mono audio and exits (never runs at the same time as Whisper).
// 2. Whisper transcribes with word timestamps. The language is NOT forced: the model detects it.
// The full transcript is third-party speech: it is written to data/referencias/transcricoes/
// (git-ignored, local only). Derived speech features are computed by fala.mjs.

import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { env, pipeline, Tensor } from "@huggingface/transformers";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]] : acc), []),
);
const FFMPEG = args.ffmpeg ? join(args.ffmpeg, "ffmpeg.exe") : "ffmpeg";
const MODEL = args.model ?? "Xenova/whisper-small";
env.cacheDir = join(process.env.LOCALAPPDATA ?? homedir(), "clipo-modelos");

function audio16k(file) {
  return new Promise((ok, fail) => {
    const chunks = [];
    const p = spawn(FFMPEG, ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", "16000", "-f", "f32le", "-"], { windowsHide: true });
    p.stdout.on("data", (d) => chunks.push(d));
    p.on("error", fail);
    p.on("close", (code) => {
      if (code !== 0) return fail(new Error(`ffmpeg saiu com ${code}`));
      const buf = Buffer.concat(chunks);
      ok(new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4)).slice());
    });
  });
}

const t0 = Date.now();
const samples = await audio16k(args.file); // ffmpeg has exited here
const asr = await pipeline("automatic-speech-recognition", MODEL, { dtype: "q8", device: "cpu" });
// Language detection: one decoder step after <|startoftranscript|> on the first 30 s, compared
// across language tokens. Without this the library silently assumes English and TRANSLATES.
const LANGS = ["en", "pt", "es", "fr", "de", "it", "ja", "ko", "zh", "ru", "ar", "hi"];
async function detect() {
  const { input_features } = await asr.processor(samples.slice(0, 16000 * 30));
  const tok = asr.tokenizer;
  const id = (t) => tok.convert_tokens_to_ids(t);
  const sot = id("<|startoftranscript|>");
  const out = await asr.model({ input_features, decoder_input_ids: new Tensor("int64", BigInt64Array.from([BigInt(sot)]), [1, 1]) });
  const logits = out.logits.data;
  const V = out.logits.dims.at(-1);
  const scores = LANGS.map((l) => [l, logits[logits.length - V + id(`<|${l}|>`)]]);
  const max = Math.max(...scores.map((x) => x[1]));
  const exp = scores.map(([l, v]) => [l, Math.exp(v - max)]);
  const sum = exp.reduce((a, [, v]) => a + v, 0);
  return exp.map(([l, v]) => [l, v / sum]).sort((a, b) => b[1] - a[1]);
}
const probs = await detect();
const language = args.language ?? probs[0][0];
// guards against Whisper repetition loops on music-only audio (seen on a 14 s react clip)
const out = await asr(samples, { return_timestamps: "word", chunk_length_s: 30, stride_length_s: 5, task: "transcribe", language, max_new_tokens: 220, no_repeat_ngram_size: 4 });
const words = (out.chunks ?? [])
  .map((c) => ({ w: c.text.trim(), s: c.timestamp[0], e: c.timestamp[1] ?? c.timestamp[0] }))
  .filter((c) => c.w);
const dir = resolve("data/referencias/transcricoes");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, `${args.id}.json`), JSON.stringify({ id: args.id, modelo: MODEL, idioma_detectado: { valor: language, probabilidade: Math.round(probs[0][1] * 100) / 100, segundo: probs[1] }, duracao_audio_s: samples.length / 16000, texto: out.text.trim(), palavras: words }, null, 1));
await asr.dispose?.();
console.log(`ok ${args.id} ${language} (${probs[0][1].toFixed(2)}) ${words.length} palavras ${((Date.now() - t0) / 1000).toFixed(0)}s`);
