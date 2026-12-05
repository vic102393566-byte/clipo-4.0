"use client";

import {
  AudioBufferSource,
  AudioSampleSink,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  canEncodeAudio,
  canEncodeVideo,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
} from "mediabunny";
import type { CaptionFont } from "./captions";
import { buildScene, drawFrame, ensureFonts, outputSize } from "./compose";
import { cropPath } from "./face";
import { openInput } from "./media";
import { renderMusic } from "./music";
import { cleanVoice, master } from "./audioChain";
import { isProfanity } from "./captions";
import { mixCues } from "./sfx";
import type { Clip, Project } from "./types";

export type ExportQuality = "720" | "1080";

async function pickVideoCodec(width: number, height: number) {
  for (const codec of ["avc", "vp9", "av1"] as const) {
    if (await canEncodeVideo(codec, { width, height })) return codec;
  }
  throw new Error("Seu navegador não consegue codificar vídeo. Use o Chrome ou Edge atualizados.");
}

async function pickAudioCodec() {
  for (const codec of ["aac", "opus"] as const) if (await canEncodeAudio(codec)) return codec;
  return null;
}

export async function exportClip(opts: {
  file: Blob;
  project: Project;
  clip: Clip;
  fonts: Record<CaptionFont, string>;
  quality: ExportQuality;
  onProgress: (p: number, label: string) => void;
  signal?: AbortSignal;
}): Promise<Blob> {
  const { file, project, clip, fonts, quality, onProgress, signal } = opts;
  await ensureFonts(fonts, clip.edits.captionStyle, clip.edits.captionCustom);
  const scene = buildScene(project, clip, cropPath(project.faces, project.sceneCuts), fonts);
  const { timeline } = scene;
  const { width, height } = outputSize(clip.edits.format, quality === "1080" ? 1920 : 1280);
  const fps = 30;

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas indisponível");

  const input = openInput(file);
  try {
    const vTrack = await input.getPrimaryVideoTrack();
    const aTrack = await input.getPrimaryAudioTrack();
    if (!vTrack) throw new Error("Vídeo sem trilha de imagem.");

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: "in-memory" }), target: new BufferTarget() });
    const videoSource = new CanvasSource(canvas, { codec: await pickVideoCodec(width, height), quality: QUALITY_HIGH });
    output.addVideoTrack(videoSource, { frameRate: fps });
    const audioCodec = aTrack ? await pickAudioCodec() : null;
    const audioSource = audioCodec ? new AudioBufferSource({ codec: audioCodec, quality: QUALITY_HIGH }) : null;
    if (audioSource) output.addAudioTrack(audioSource);
    await output.start();

    // ---------- video ----------
    const sink = new CanvasSink(vTrack, { poolSize: 2 });
    let lastOut = -1;
    for (const range of timeline.ranges) {
      for await (const wc of sink.canvases(range.s, range.e)) {
        if (signal?.aborted) throw new DOMException("Cancelado", "AbortError");
        const tSrc = wc.timestamp;
        const tOut = timeline.toOutput(tSrc);
        if (tOut === null || tOut - lastOut < 1 / fps - 1e-4) continue;
        drawFrame(ctx, width, height, wc.canvas, wc.canvas.width, wc.canvas.height, tSrc, scene);
        await videoSource.add(tOut, 1 / fps);
        lastOut = tOut;
        onProgress(Math.min(0.88, (tOut / timeline.duration) * 0.88), "Renderizando quadros");
      }
    }

    // ---------- audio ----------
    if (audioSource && aTrack) {
      onProgress(0.9, "Mixando o áudio");
      const aSink = new AudioSampleSink(aTrack);
      let rate = 48000;
      const firstSample = await aSink.getSample(timeline.ranges[0].s);
      if (firstSample) {
        rate = firstSample.sampleRate;
        firstSample.close();
      }
      let total = Math.ceil(timeline.duration * rate);
      let L = new Float32Array(total);
      let R = new Float32Array(total);
      for (let i = 0; i < timeline.ranges.length; i++) {
        const range = timeline.ranges[i];
        const outStart = timeline.starts[i];
        for await (const s of aSink.samples(range.s, range.e)) {
          const n = s.numberOfFrames;
          const ch = s.numberOfChannels;
          const a = new Float32Array(n);
          const b = new Float32Array(n);
          s.copyTo(a, { planeIndex: 0, format: "f32-planar" });
          if (ch > 1) s.copyTo(b, { planeIndex: 1, format: "f32-planar" });
          else b.set(a);
          for (let f = 0; f < n; f++) {
            const tSrc = s.timestamp + f / rate;
            if (tSrc < range.s || tSrc >= range.e) continue;
            const idx = Math.floor((outStart + tSrc - range.s) * rate);
            if (idx >= 0 && idx < total) {
              L[idx] = a[f];
              R[idx] = b[f];
            }
          }
          s.close();
        }
        // 15 ms fades at every cut: no clicks, no audible dip
        const fade = Math.floor(rate * 0.015);
        const s0 = Math.floor(outStart * rate);
        const s1 = Math.min(total, Math.floor((outStart + range.e - range.s) * rate));
        for (let k = 0; k < fade; k++) {
          const g = k / fade;
          if (s0 + k < total) {
            L[s0 + k] *= g;
            R[s0 + k] *= g;
          }
          if (s1 - 1 - k >= 0) {
            L[s1 - 1 - k] *= g;
            R[s1 - 1 - k] *= g;
          }
        }
      }

      // AAC encoders only take 44.1/48 kHz: phone, screen-recorder and TTS audio (8–32 kHz) is
      // resampled once here, before anything else is mixed at the output rate
      if (!ENCODER_RATES.includes(rate)) {
        const up = await resampleStereo(L, R, rate, 48000);
        L = up.L;
        R = up.R;
        rate = 48000;
        total = L.length;
      }

      // voice clean-up before anything is mixed on top (high-pass 85 Hz + 3:1 compression)
      cleanVoice(L, R, rate);

      // optional profanity censoring on the audio: a 1 kHz bleep or silence, with 15 ms ramps
      const censor = clip.edits.censor;
      if (censor && censor.audio !== "off") {
        const ramp = Math.floor(rate * 0.015);
        for (const w of project.words) {
          if (!isProfanity(w.w)) continue;
          const a = timeline.toOutput(w.s);
          const b = timeline.toOutput(w.e);
          if (a === null || b === null) continue;
          const i0 = Math.max(0, Math.floor(a * rate));
          const i1 = Math.min(total, Math.ceil(b * rate));
          for (let i = i0; i < i1; i++) {
            const edge = Math.min(1, (i - i0) / ramp, (i1 - 1 - i) / ramp);
            const keep = 1 - Math.max(0, edge);
            const tone = censor.audio === "beep" ? 0.2 * Math.sin((2 * Math.PI * 1000 * (i - i0)) / rate) * Math.max(0, edge) : 0;
            L[i] = L[i] * keep + tone;
            R[i] = R[i] * keep + tone;
          }
        }
      }

      // AI narration of the hook: plays over the first seconds, the speech dips under it
      const voice = clip.edits.voice;
      let voiceEnd = 0;
      if (voice?.url) {
        try {
          const r = await fetch(voice.url);
          const vctx = new OfflineAudioContext(1, Math.max(1, Math.ceil(rate * 0.1)), rate);
          const vb = await vctx.decodeAudioData(await r.arrayBuffer());
          const v = vb.getChannelData(0);
          voiceEnd = Math.min(total, v.length);
          for (let i = 0; i < voiceEnd; i++) {
            const duck = 0.25;
            L[i] = L[i] * duck + v[i] * (voice.volume ?? 1);
            R[i] = R[i] * duck + v[i] * (voice.volume ?? 1);
          }
        } catch (err) {
          console.warn("narration not mixed", err);
        }
      }

      const music = clip.edits.music;
      if (music.track || music.url) {
        const mb = await renderMusic(music.track ?? "", timeline.duration, rate, music.url);
        const m0 = mb.getChannelData(0);
        const m1 = mb.numberOfChannels > 1 ? mb.getChannelData(1) : m0;
        // ducking: music dips under speech
        const speech = new Uint8Array(Math.ceil(timeline.duration * 10) + 1);
        if (music.duck) {
          for (const p of scene.pages)
            for (const w of p.words) {
              const a = timeline.toOutput(w.s);
              const b = timeline.toOutput(w.e);
              if (a === null || b === null) continue;
              for (let k = Math.floor(a * 10); k <= Math.ceil(b * 10); k++) if (k < speech.length) speech[k] = 1;
            }
        }
        let env = music.volume;
        for (let i = 0; i < total; i++) {
          if (i % 480 === 0) {
            const talking = speech[Math.floor((i / rate) * 10)] || i < voiceEnd;
            // music sits well under the voice while someone talks (≈ -14 dB), back up in the gaps
            const target = talking ? music.volume * 0.2 : music.volume;
            env += (target - env) * 0.15;
          }
          L[i] += (m0[i] ?? 0) * env;
          R[i] += (m1[i] ?? 0) * env;
        }
      }

      await mixCues(L, R, rate, scene.cues);
      // delivery loudness for the feeds: -14 LUFS, peaks limited below -1 dBTP after AAC
      onProgress(0.94, "Ajustando o volume");
      master(L, R, rate, -14, -2);

      const ab = new AudioBuffer({ length: total, numberOfChannels: 2, sampleRate: rate });
      ab.copyToChannel(L, 0);
      ab.copyToChannel(R, 1);
      await audioSource.add(ab);
    }

    onProgress(0.97, "Finalizando o arquivo");
    await output.finalize();
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) throw new Error("Falha ao gerar o arquivo.");
    onProgress(1, "Pronto");
    return new Blob([buffer], { type: "video/mp4" });
  } finally {
    input.dispose();
  }
}

/** Sample rates every AAC/Opus encoder in the browsers accepts. */
export const ENCODER_RATES = [44100, 48000];

/** High-quality resampling with the browser's own audio engine. */
async function resampleStereo(L: Float32Array, R: Float32Array, from: number, to: number) {
  const src = new AudioBuffer({ length: Math.max(1, L.length), numberOfChannels: 2, sampleRate: from });
  src.copyToChannel(L as Float32Array<ArrayBuffer>, 0);
  src.copyToChannel(R as Float32Array<ArrayBuffer>, 1);
  const ctx = new OfflineAudioContext(2, Math.max(1, Math.round((L.length * to) / from)), to);
  const node = ctx.createBufferSource();
  node.buffer = src;
  node.connect(ctx.destination);
  node.start();
  const out = await ctx.startRendering();
  return { L: out.getChannelData(0).slice(), R: out.getChannelData(1).slice() };
}

export function fileNameFor(clip: Clip) {
  const base = clip.title
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase()
    .slice(0, 48);
  return `clipo-${base || clip.id}.mp4`;
}
