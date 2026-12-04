#!/usr/bin/env node
// Technical analysis of the reference videos (internal use only).
//
//   node tools/referencias/analisar.mjs --dir "<pasta dos vídeos>" [--ffmpeg <pasta bin>] [--only <id>] [--force]
//
// Reads each video with FFmpeg/FFprobe and writes ONLY derived numbers to
// data/referencias/videos/<id>.json — never frames, audio or the files themselves.
// Every value is filed under how it was obtained:
//   medido   — read directly by FFmpeg/FFprobe (container data, EBU R128 loudness, silence, scene cuts)
//   estimado — computed by a heuristic of this script on downscaled frames (zoom, caption bands,
//              layout, freeze, flashes); approximate, documented next to each field
//   relatorio— copied from the human/AI reports (category); not measured here

import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { categoriaDe } from "./categorias.mjs";

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, a, i, all) => (a.startsWith("--") ? [...acc, [a.slice(2), all[i + 1] && !all[i + 1].startsWith("--") ? all[i + 1] : true]] : acc), []),
);
const DIR = args.dir;
if (!DIR) throw new Error("--dir é obrigatório");
const BIN = args.ffmpeg ?? "";
const FFMPEG = BIN ? join(BIN, "ffmpeg.exe") : "ffmpeg";
const FFPROBE = BIN ? join(BIN, "ffprobe.exe") : "ffprobe";
const OUT = resolve(args.out ?? "data/referencias");
mkdirSync(join(OUT, "videos"), { recursive: true });

// ---------------------------------------------------------------- helpers

function run(cmd, argv, { onStdout } = {}) {
  return new Promise((ok, fail) => {
    const p = spawn(cmd, argv, { windowsHide: true });
    let err = "";
    let out = "";
    p.stderr.on("data", (d) => (err += d));
    p.stdout.on("data", (d) => (onStdout ? onStdout(d) : (out += d)));
    p.on("error", fail);
    p.on("close", (code) => (code === 0 ? ok({ out, err }) : fail(new Error(`${cmd} saiu com ${code}: ${err.slice(-400)}`))));
  });
}

/** Streams raw frames of fixed size from ffmpeg stdout. */
async function frames(file, vf, bytes, each, custom) {
  let buf = Buffer.alloc(0);
  let n = 0;
  await run(FFMPEG, ["-v", "error", "-i", file, ...(custom ?? ["-an", "-vf", vf, "-f", "rawvideo", "-"])], {
    onStdout: (d) => {
      buf = buf.length ? Buffer.concat([buf, d]) : d;
      while (buf.length >= bytes) {
        each(buf.subarray(0, bytes), n++);
        buf = buf.subarray(bytes);
      }
    },
  });
  return n;
}

const q = (xs, p) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i);
  return +(s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)).toFixed(3);
};
const r2 = (x) => (x === null || x === undefined || Number.isNaN(x) ? null : Math.round(x * 100) / 100);
const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// ---------------------------------------------------------------- medido (FFmpeg)

async function probe(file) {
  const { out } = await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file]);
  const j = JSON.parse(out);
  const v = j.streams.find((s) => s.codec_type === "video");
  const a = j.streams.filter((s) => s.codec_type === "audio");
  const [num, den] = (v?.avg_frame_rate ?? "0/1").split("/").map(Number);
  return {
    duracao_s: r2(Number(j.format.duration)),
    largura: v?.width ?? null,
    altura: v?.height ?? null,
    fps: den ? r2(num / den) : null,
    codec_video: v?.codec_name ?? null,
    faixas_audio: a.length,
    idiomas_audio: a.map((s) => s.tags?.language ?? "und"),
    taxa_amostragem: a[0] ? Number(a[0].sample_rate) : null,
    canais: a[0]?.channels ?? null,
  };
}

/** EBU R128: integrated loudness, range, true peak, and the momentary/short-term series (every 100 ms). */
async function loudness(file) {
  const { err } = await run(FFMPEG, ["-hide_banner", "-nostats", "-v", "verbose", "-i", file, "-vn", "-af", "ebur128=peak=true:framelog=verbose", "-f", "null", "-"]);
  const series = [];
  for (const m of err.matchAll(/t:\s*([\d.]+)\s+TARGET:[^M]*M:\s*(-?[\d.]+|-inf)\s+S:\s*(-?[\d.]+|-inf)/g)) {
    const val = (s) => (s === "-inf" ? -120 : Number(s));
    series.push({ t: Number(m[1]), M: val(m[2]), S: val(m[3]) });
  }
  const summary = err.slice(err.lastIndexOf("Summary:"));
  const num = (re) => {
    const m = re.exec(summary);
    return m ? Number(m[1]) : null;
  };
  return {
    integrado_lufs: num(/I:\s*(-?[\d.]+) LUFS/),
    faixa_lra_lu: num(/LRA:\s*(-?[\d.]+) LU/),
    pico_real_dbtp: num(/Peak:\s*(-?[\d.]+) dBFS/),
    series,
  };
}

async function silences(file, noiseDb, minDur) {
  const { err } = await run(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-vn", "-af", `silencedetect=noise=${noiseDb}dB:d=${minDur}`, "-f", "null", "-"]);
  const out = [];
  let start = null;
  for (const line of err.split(/\r?\n/)) {
    const s = /silence_start:\s*(-?[\d.]+)/.exec(line);
    const e = /silence_end:\s*([\d.]+)/.exec(line);
    if (s) start = Math.max(0, Number(s[1]));
    if (e && start !== null) {
      out.push({ s: start, e: Number(e[1]) });
      start = null;
    }
  }
  return out;
}

/** Hard cuts at the native frame rate (FFmpeg scdet). */
async function sceneCuts(file, threshold = 10) {
  const { err } = await run(FFMPEG, ["-hide_banner", "-nostats", "-i", file, "-an", "-vf", `scale=180:-2,scdet=threshold=${threshold}`, "-f", "null", "-"]);
  const cuts = [];
  for (const m of err.matchAll(/lavfi\.scd\.score:\s*([\d.]+),\s*lavfi\.scd\.time:\s*([\d.]+)/g)) cuts.push({ t: Number(m[2]), score: Number(m[1]) });
  return cuts;
}

/** 20 ms RMS (dB) of the 300–3400 Hz band, mono 8 kHz. */
async function envelope(file) {
  const out = [];
  const W = 160; // 20 ms at 8 kHz, s16le
  await frames(file, null, W * 2, (b) => {
    let s = 0;
    for (let i = 0; i < W; i++) {
      const v = b.readInt16LE(i * 2) / 32768;
      s += v * v;
    }
    out.push(10 * Math.log10(s / W + 1e-12));
  }, ["-vn", "-af", "highpass=f=300,lowpass=f=3400", "-ac", "1", "-ar", "8000", "-f", "s16le", "-"]);
  return out;
}

/** Pauses = runs ≥ minDur where the speech band drops ≥ dropDb below the local (3 s) speech level. */
function relativePauses(env, minDur = 0.15, dropDb = 12) {
  const step = 0.02;
  const half = 75;
  const res = [];
  let start = -1;
  for (let i = 0; i <= env.length; i++) {
    let quiet = false;
    if (i < env.length) {
      const win = env.slice(Math.max(0, i - half), i + half).filter((v) => v > -80).sort((a, b) => a - b);
      const ref = win.length ? win[Math.floor(win.length * 0.7)] : -90;
      quiet = env[i] < ref - dropDb || env[i] < -60;
    }
    if (quiet && start < 0) start = i;
    if (!quiet && start >= 0) {
      if ((i - start) * step >= minDur) res.push({ s: start * step, e: i * step });
      start = -1;
    }
  }
  return res;
}

// ---------------------------------------------------------------- estimado (heurísticas em quadros reduzidos)

const GW = 72;
const GH = 128;
const GFPS = 10;

/** Mean absolute difference of B against A zoomed by s and shifted (dx, dy), over the central 80%. */
function warpError(A, B, s, dx, dy) {
  const cx = GW / 2;
  const cy = GH / 2;
  let sum = 0;
  let n = 0;
  for (let y = Math.floor(GH * 0.1); y < GH * 0.9; y += 2) {
    const sy = Math.round(cy + (y - cy) / s + dy);
    if (sy < 0 || sy >= GH) continue;
    for (let x = Math.floor(GW * 0.1); x < GW * 0.9; x += 2) {
      const sx = Math.round(cx + (x - cx) / s + dx);
      if (sx < 0 || sx >= GW) continue;
      sum += Math.abs(B[y * GW + x] - A[sy * GW + sx]);
      n++;
    }
  }
  return n ? sum / n : 255;
}

function bestWarp(A, B, scales, shift) {
  let best = { s: 1, dx: 0, dy: 0, err: warpError(A, B, 1, 0, 0) };
  const base = best.err;
  for (const s of scales)
    for (let dx = -shift; dx <= shift; dx++)
      for (let dy = -shift; dy <= shift; dy++) {
        const e = warpError(A, B, s, dx, dy);
        if (e < best.err - 0.05) best = { s, dx, dy, err: e };
      }
  return { ...best, base };
}

const SMALL = Array.from({ length: 13 }, (_, i) => +(0.94 + i * 0.01).toFixed(2)); // 0.94–1.06 per 0.1 s
const WIDE = [0.6, 0.67, 0.75, 0.8, 0.85, 0.9, 1.1, 1.15, 1.2, 1.25, 1.33, 1.42, 1.5, 1.66];

function blur(a) {
  const o = new Uint8Array(a.length);
  for (let y = 0; y < GH; y++)
    for (let x = 0; x < GW; x++) {
      let s = 0;
      let n = 0;
      for (let k = -2; k <= 2; k++)
        for (let j = -2; j <= 2; j++) {
          const yy = y + k;
          const xx = x + j;
          if (yy < 0 || yy >= GH || xx < 0 || xx >= GW) continue;
          s += a[yy * GW + xx];
          n++;
        }
      o[y * GW + x] = s / n;
    }
  return o;
}

/** Histogram intersection (32 bins) of two gray frames: 1 = identical tonal distribution. */
function histSim(a, b) {
  const ha = new Float32Array(32);
  const hb = new Float32Array(32);
  for (let i = 0; i < a.length; i++) {
    ha[a[i] >> 3]++;
    hb[b[i] >> 3]++;
  }
  let s = 0;
  for (let k = 0; k < 32; k++) s += Math.min(ha[k], hb[k]);
  return s / a.length;
}

async function grayPass(file, cutTimes) {
  const frames_ = [];
  const luma = [];
  await frames(file, `fps=${GFPS},scale=${GW}:${GH},format=gray`, GW * GH, (f) => {
    const a = new Uint8Array(f);
    frames_.push(a);
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i];
    luma.push(s / a.length);
  });
  const cutIdx = new Set(cutTimes.map((c) => Math.max(1, Math.ceil(c * GFPS - 1e-6))));
  const near = (_t, i) => cutIdx.has(i) || cutIdx.has(i - 1);
  const evaluated = new Set();
  const motion = []; // per pair: scale, pan
  const punches = [];
  const jumpCuts = [];
  const sceneChanges = [];
  const freezes = [];
  let still = 0;
  for (let i = 1; i < frames_.length; i++) {
    const t = i / GFPS;
    const A = frames_[i - 1];
    const B = frames_[i];
    const diff = warpError(A, B, 1, 0, 0);
    if (diff < 0.8) {
      still++;
      motion.push({ t, s: 1, dx: 0, dy: 0 });
      continue;
    }
    if (still >= 5) freezes.push({ s: (i - still) / GFPS, e: i / GFPS });
    still = 0;
    if (near(t, i)) {
      const key = cutIdx.has(i) ? i : i - 1;
      if (evaluated.has(key)) continue;
      evaluated.add(key);
      // a "cut" that is really the same picture closer or wider = punch-in/out
      const sim = histSim(A, B);
      if (sim < 0.75) {
        sceneChanges.push(t);
        continue;
      }
      const Ab = blur(A);
      const Bb = blur(B);
      const w = bestWarp(Ab, Bb, WIDE, 10);
      const same = bestWarp(Ab, Bb, [1], 10); // same scale, only shifted: a jump cut, not a punch
      if (process.env.DEBUG_PUNCH) console.log("cut", t.toFixed(1), JSON.stringify(w), JSON.stringify(same));
      if (w.err < same.err * 0.85 && Math.abs(w.s - 1) >= 0.09) punches.push({ t, escala: w.s });
      else jumpCuts.push(t);
      continue;
    }
    const w = bestWarp(A, B, SMALL, 2);
    motion.push({ t, s: w.s, dx: w.dx / GW, dy: w.dy / GH });
  }
  if (still >= 5) freezes.push({ s: (frames_.length - still) / GFPS, e: frames_.length / GFPS });

  // smooth zooms/pans per shot: cumulative scale and shift between cuts
  const bounds = [0, ...cutTimes, frames_.length / GFPS];
  const shots = [];
  for (let k = 0; k < bounds.length - 1; k++) {
    const seg = motion.filter((m) => m.t > bounds[k] + 0.05 && m.t < bounds[k + 1] - 0.05);
    if (!seg.length) continue;
    const zoom = seg.reduce((p, m) => p * m.s, 1);
    const pan = Math.abs(seg.reduce((p, m) => p + m.dx, 0));
    shots.push({ s: bounds[k], e: bounds[k + 1], zoom: r2(zoom), pan: r2(pan) });
  }
  // flashes: a frame much brighter than both neighbours
  const flashes = [];
  for (let i = 1; i < luma.length - 1; i++) if (luma[i] > 140 && luma[i] - luma[i - 1] > 35 && luma[i] - luma[i + 1] > 25) flashes.push(r2(i / GFPS));
  let endCard = null;
  const lastCut = cutTimes.length ? cutTimes[cutTimes.length - 1] : 0;
  const total = frames_.length / GFPS;
  if (total - lastCut >= 1 && total - lastCut <= 6 && lastCut > total * 0.5) {
    const endFrame = frames_[Math.max(0, frames_.length - 3)];
    const earlier = frames_.filter((_, k) => k / GFPS < lastCut - 0.2 && k % 5 === 0);
    const best = earlier.reduce((m, f) => Math.max(m, histSim(f, endFrame)), 0);
    if (best < 0.6) endCard = { inicio_s: r2(lastCut), duracao_s: r2(total - lastCut) };
  }
  const first = frames_[0];
  const last = frames_[frames_.length - 1];
  const loopDiff = first && last ? warpError(first, last, 1, 0, 0) : null;
  return { endCard, shots, punches, jumpCuts, sceneChanges, freezes, flashes, loopDiff, frameCount: frames_.length, lumaFirst: luma.slice(0, 20) };
}

// caption bands, colours, layout and black-and-white from colour frames
const CW = 180;
const CH = 320;
const CFPS = 3;

function hueName(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const d = max - min;
  if (max < 150 || d / max < 0.45) return null;
  let h;
  if (max === r) h = ((g - b) / d) % 6;
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  h = (h * 60 + 360) % 360;
  if (h < 18 || h >= 340) return "vermelho";
  if (h < 40) return "laranja";
  if (h < 70) return "amarelo";
  if (h < 160) return "verde";
  if (h < 200) return "ciano";
  if (h < 260) return "azul";
  return "rosa";
}

async function colorPass(file) {
  const perFrame = [];
  await frames(file, `fps=${CFPS},scale=${CW}:${CH},format=rgb24`, CW * CH * 3, (f) => {
    const L = new Float32Array(CW * CH);
    let sat = 0;
    for (let i = 0; i < CW * CH; i++) {
      const r = f[i * 3];
      const g = f[i * 3 + 1];
      const b = f[i * 3 + 2];
      L[i] = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = Math.max(r, g, b);
      sat += mx ? (mx - Math.min(r, g, b)) / mx : 0;
    }
    // text pixel: bright (or vivid) with a dark pixel within 2 px (stroke, shadow or box)
    const rows = new Float32Array(CH);
    const text = new Uint8Array(CW * CH);
    const x0 = Math.floor(CW * 0.06);
    const x1 = Math.ceil(CW * 0.94);
    for (let y = 2; y < CH - 2; y++)
      for (let x = Math.max(2, x0); x < Math.min(CW - 2, x1); x++) {
        const i = y * CW + x;
        const bright = L[i] > 195;
        const vivid = !bright && hueName(f[i * 3], f[i * 3 + 1], f[i * 3 + 2]) && L[i] > 110;
        if (!bright && !vivid) continue;
        let dark = false;
        for (let k = -2; k <= 2 && !dark; k++) dark = L[i + k] < 70 || L[i + k * CW] < 70;
        if (dark) {
          text[i] = 1;
          rows[y]++;
        }
      }
    // bands: runs of rows with text density ≥ 5% of the width
    const bands = [];
    let y = 0;
    while (y < CH) {
      if (rows[y] >= CW * 0.05) {
        let e = y;
        while (e + 1 < CH && rows[e + 1] >= CW * 0.03) e++;
        const h = e - y + 1;
        if (h >= 5 && h <= 90) {
          const sig = new Array(12).fill(0);
          const cols = {};
          let box = 0;
          let px = 0;
          let tx0 = x1;
          let tx1 = x0;
          for (let yy = y; yy <= e; yy++)
            for (let x = x0; x < x1; x++)
              if (text[yy * CW + x]) {
                tx0 = Math.min(tx0, x);
                tx1 = Math.max(tx1, x);
              }
          for (const yy of [y - 3, y - 2, e + 2, e + 3]) {
            if (yy < 0 || yy >= CH || tx1 <= tx0) continue;
            for (let x = tx0; x <= tx1; x++) {
              px++;
              if (L[yy * CW + x] < 45) box++;
            }
          }
          for (let yy = y; yy <= e; yy++)
            for (let x = x0; x < x1; x++) {
              const i = yy * CW + x;
              if (!text[i]) continue;
              sig[Math.min(11, Math.floor(((x - x0) / (x1 - x0)) * 12))]++;
              const hn = hueName(f[i * 3], f[i * 3 + 1], f[i * 3 + 2]);
              if (hn) cols[hn] = (cols[hn] ?? 0) + 1;
            }
          const total = sig.reduce((a, b) => a + b, 0);
          bands.push({ yc: (y + e) / 2 / CH, h: h / CH, sig: sig.map((v) => v / (total || 1)), cols, colorPx: Object.values(cols).reduce((a, b) => a + b, 0) / (total || 1), box: box / (px || 1), largura: (tx1 - tx0 + 1) / CW });
        }
        y = e + 1;
      } else y++;
    }
    // full-width horizontal edges: split screens and letterbox bands
    const edges = [];
    const rowDiff = new Float32Array(CH);
    for (let yy = 1; yy < CH; yy++) {
      let d = 0;
      for (let x = 0; x < CW; x++) d += Math.abs(L[yy * CW + x] - L[(yy - 1) * CW + x]);
      rowDiff[yy] = d / CW;
    }
    for (let yy = Math.floor(CH * 0.06); yy < CH * 0.94; yy++) {
      const around = [];
      for (let k = -10; k <= 10; k++) if (Math.abs(k) > 1 && yy + k > 0 && yy + k < CH) around.push(rowDiff[yy + k]);
      around.sort((a, b) => a - b);
      const med = around[Math.floor(around.length / 2)];
      if (rowDiff[yy] > 8 && rowDiff[yy] > med * 4) edges.push(yy / CH);
    }
    perFrame.push({ sat: sat / (CW * CH), bands, edges });
  });
  return perFrame;
}

function captionStats(perFrame) {
  // cluster bands by vertical position (5% bins), then the cluster whose content changes most is the caption
  const clusters = new Map();
  perFrame.forEach((f, i) =>
    f.bands.forEach((b) => {
      const k = Math.round(b.yc * 20);
      if (!clusters.has(k)) clusters.set(k, []);
      clusters.get(k).push({ ...b, i });
    }),
  );
  const summary = [...clusters.entries()].map(([k, list]) => {
    const byFrame = new Map(list.map((b) => [b.i, b]));
    let changes = 0;
    let prev = null;
    let runs = [];
    let runStart = null;
    for (let i = 0; i < perFrame.length; i++) {
      const b = byFrame.get(i);
      if (!b) {
        if (runStart !== null) runs.push(i - runStart);
        runStart = null;
        prev = null;
        continue;
      }
      if (prev) {
        const d = b.sig.reduce((s, v, j) => s + Math.abs(v - prev.sig[j]), 0);
        if (d > 0.35) {
          changes++;
          if (runStart !== null) runs.push(i - runStart);
          runStart = i;
        }
      } else runStart = i;
      prev = b;
    }
    if (runStart !== null) runs.push(perFrame.length - runStart);
    const presence = byFrame.size / perFrame.length;
    return { y: k / 20, presence, changesPerSec: changes / (perFrame.length / CFPS), blockSec: q(runs.map((r) => r / CFPS), 0.5), list };
  });
  const captions = summary.filter((c) => c.presence >= 0.2 && c.changesPerSec >= 0.25).sort((a, b) => b.presence * b.changesPerSec - a.presence * a.changesPerSec);
  const titles = summary.filter((c) => c.presence >= 0.35 && c.changesPerSec < 0.08);
  const main = captions[0] ?? null;
  // colours inside the caption band: share of frames with a vivid colour, and which ones
  let colorFrames = 0;
  const colorCount = {};
  let boxFrames = 0;
  if (main) {
    for (const b of main.list) {
      if (b.colorPx > 0.12) {
        colorFrames++;
        const top = Object.entries(b.cols).sort((a, c) => c[1] - a[1])[0];
        if (top) colorCount[top[0]] = (colorCount[top[0]] ?? 0) + 1;
      }
      if (b.box > 0.8) boxFrames++;
    }
  }
  return {
    legenda: main
      ? {
          y_centro: r2(main.y),
          presenca: r2(main.presence),
          trocas_por_s: r2(main.changesPerSec),
          bloco_mediano_s: main.blockSec,
          altura_faixa: r2(q(main.list.map((b) => b.h), 0.5)),
          quadros_com_cor: r2(colorFrames / main.list.length),
          cores: colorCount,
          caixa_escura: r2(boxFrames / main.list.length),
          largura_mediana: r2(q(main.list.map((b) => b.largura), 0.5)),
        }
      : null,
    titulos_fixos: titles.map((t) => ({ y: r2(t.y), presenca: r2(t.presence) })),
  };
}

function layoutStats(perFrame) {
  const bins = new Map();
  perFrame.forEach((f) => new Set(f.edges.map((e) => Math.round(e * 50) / 50)).forEach((e) => bins.set(e, (bins.get(e) ?? 0) + 1)));
  const lines = [...bins.entries()].map(([y, n]) => ({ y, share: n / perFrame.length })).filter((l) => l.share >= 0.25).sort((a, b) => b.share - a.share);
  const sats = perFrame.map((f) => f.sat);
  const medSat = q(sats, 0.5) ?? 0;
  const bw = medSat > 0.12 ? perFrame.filter((f) => f.sat < 0.04).length / perFrame.length : 0;
  return { linhas_horizontais: lines.slice(0, 4).map((l) => ({ y: r2(l.y), presenca: r2(l.share) })), saturacao_mediana: r2(medSat), quadros_pb: r2(bw) };
}

// ---------------------------------------------------------------- per video

async function analyse(file, id) {
  const meta = await probe(file);
  const ld = await loudness(file);
  const relDb = Math.round((ld.integrado_lufs ?? -20) - 20);
  const pauses = await silences(file, relDb, 0.15);
  const deep = await silences(file, -50, 0.3);
  const env = await envelope(file);
  const rel = relativePauses(env);
  const cuts = await sceneCuts(file);
  const cutTimes = cuts.map((c) => c.t);
  const gray = await grayPass(file, cutTimes);
  const color = await colorPass(file);
  const dur = meta.duracao_s;

  const realCuts = cutTimes; // measured: every hard cut found by scdet (punch-ins included)
  const shotLens = [0, ...realCuts, dur].slice(1).map((t, i, a) => t - (i ? a[i - 1] : 0)).filter((x) => x > 0.04);
  const changes = [...cutTimes];
  const gaps = [0, ...changes, dur].slice(1).map((t, i, a) => t - (i ? a[i - 1] : 0));

  const S = ld.series.filter((x) => x.S > -70).map((x) => x.S);
  const spikes = ld.series.filter((x, i, a) => i > 2 && x.M - a[i - 3].M > 9 && x.M > (ld.integrado_lufs ?? -20) - 6).length;
  const speechStart = pauses.length && pauses[0].s <= 0.05 ? pauses[0].e : 0;
  const inner = pauses.filter((p) => p.s > 0.05 && p.e < dur - 0.05).map((p) => p.e - p.s);
  const relInner = rel.filter((p) => p.s > 0.3 && p.e < dur - 0.3).map((p) => p.e - p.s);
  const relStart = rel.length && rel[0].s <= 0.05 ? rel[0].e : 0;
  const cutsOnPause = realCuts.length ? realCuts.filter((t) => rel.some((p) => t >= p.s - 0.12 && t <= p.e + 0.12)).length / realCuts.length : null;
  const first2 = ld.series.filter((x) => x.t <= 2.0 && x.M > -70).map((x) => x.M);
  const tail = ld.series.filter((x) => x.t >= dur - 2.5).map((x) => x.M);
  const endStatic = gray.freezes.some((f) => f.e >= gray.frameCount / GFPS - 0.2 && f.e - f.s >= 1.5);
  const zooms = gray.shots.filter((s) => Math.abs(Math.log(s.zoom)) > 0.05);
  const caps = captionStats(color);
  const layout = layoutStats(color);
  const firstCaption = (() => {
    if (!caps.legenda) return null;
    const i = color.findIndex((f) => f.bands.some((b) => Math.abs(b.yc - caps.legenda.y_centro) < 0.06));
    return i < 0 ? null : r2(i / CFPS);
  })();

  return {
    id,
    categoria: { valor: categoriaDe(id), origem: "relatorio" },
    medido: {
      ...meta,
      audio: {
        integrado_lufs: ld.integrado_lufs,
        faixa_lra_lu: ld.faixa_lra_lu,
        pico_real_dbtp: ld.pico_real_dbtp,
        curto_prazo_desvio_lu: r2(Math.sqrt(mean(S.map((v) => (v - mean(S)) ** 2)) ?? 0)),
        primeiros_2s_vs_integrado_lu: first2.length && ld.integrado_lufs !== null ? r2(mean(first2) - ld.integrado_lufs) : null,
        ultimos_2_5s_lufs: tail.length ? r2(mean(tail)) : null,
      },
      silencio_absoluto: {
        limiar_db: relDb,
        inicio_da_fala_s: r2(speechStart),
        por_minuto: r2((inner.length / dur) * 60),
        mediana_s: q(inner, 0.5),
        p90_s: q(inner, 0.9),
        maior_s: inner.length ? r2(Math.max(...inner)) : 0,
        silencio_profundo_s: r2(deep.reduce((s, p) => s + p.e - p.s, 0)),
      },
      cortes: {
        detector: "scdet threshold=10 (quadros originais)",
        total_scdet: cuts.length,
        por_minuto: r2((realCuts.length / dur) * 60),
        plano_mediano_s: q(shotLens, 0.5),
        plano_p25_s: q(shotLens, 0.25),
        plano_p75_s: q(shotLens, 0.75),
        maior_plano_s: shotLens.length ? r2(Math.max(...shotLens)) : r2(dur),
        primeiro_corte_s: realCuts.length ? r2(realCuts[0]) : null,
      },
    },
    estimado: {
      nota: "heurísticas em quadros reduzidos (72x128 a 10 qps e 180x320 a 3 qps); aproximado",
      ritmo: {
        mudancas_visuais_por_minuto: r2((changes.length / dur) * 60),
        maior_trecho_sem_mudanca_s: gaps.length ? r2(Math.max(...gaps)) : r2(dur),
        primeira_mudanca_s: changes.length ? r2(changes[0]) : null,
      },
      zoom: {
        metodo_cortes: "corte com histograma de tons parecido (≥0,75) = mesmo cenário; escala do zoom por alinhamento em imagem desfocada (baixa confiança)",
        trocas_de_cena_por_minuto: r2((gray.sceneChanges.length / dur) * 60),
        cortes_mesmo_cenario_sem_zoom_por_minuto: r2((gray.jumpCuts.length / dur) * 60),
        punch_ins_por_minuto: r2((gray.punches.filter((p) => p.escala > 1).length / dur) * 60),
        punch_outs_por_minuto: r2((gray.punches.filter((p) => p.escala < 1).length / dur) * 60),
        escala_mediana_punch: q(gray.punches.filter((p) => p.escala > 1).map((p) => p.escala), 0.5),
        planos_com_zoom_continuo: r2(gray.shots.length ? zooms.length / gray.shots.length : 0),
        planos_com_pan: r2(gray.shots.length ? gray.shots.filter((s) => s.pan > 0.08).length / gray.shots.length : 0),
      },
      efeitos: {
        flashes_por_minuto: r2((gray.flashes.length / dur) * 60),
        congelamentos: gray.freezes.length,
        quadros_pb: layout.quadros_pb,
        eventos_sonoros_subitos_por_min: r2((spikes / dur) * 60),
      },
      pausas_de_fala: {
        metodo: "banda 300–3400 Hz, queda ≥12 dB abaixo do nível local (3 s), ≥150 ms; funciona com música de fundo",
        inicio_da_fala_s: r2(relStart),
        por_minuto: r2((relInner.length / dur) * 60),
        mediana_s: q(relInner, 0.5),
        p90_s: q(relInner, 0.9),
        maior_s: relInner.length ? r2(Math.max(...relInner)) : 0,
        fracao_do_tempo: r2(relInner.reduce((a, b) => a + b, 0) / dur),
        cortes_em_pausa: r2(cutsOnPause),
      },
      legendas: { ...caps, primeira_aparicao_s: firstCaption },
      layout: { linhas_horizontais: layout.linhas_horizontais, saturacao_mediana: layout.saturacao_mediana },
      final: {
        diferenca_primeiro_ultimo_quadro: r2(gray.loopDiff),
        possivel_loop_visual: gray.loopDiff !== null && gray.loopDiff < 12,
        cartela_final: gray.endCard,
        cartela_estatica_final: endStatic,
        audio_continua_no_final: tail.length ? mean(tail) > (ld.integrado_lufs ?? -20) - 15 : null,
      },
    },
  };
}

// ---------------------------------------------------------------- main

const files = readdirSync(DIR).filter((f) => /\.(mp4|mov|mkv|webm)$/i.test(f));
const done = [];
for (const name of files) {
  const id = /Media_([A-Za-z0-9_-]{11})_/.exec(name)?.[1];
  if (!id || (args.only && args.only !== id)) continue;
  const target = join(OUT, "videos", `${id}.json`);
  if (existsSync(target) && !args.force) {
    done.push(JSON.parse(readFileSync(target, "utf8")));
    continue;
  }
  const t0 = Date.now();
  try {
    const r = await analyse(join(DIR, name), id);
    writeFileSync(target, JSON.stringify(r, null, 2));
    done.push(r);
    console.log(`ok ${id} ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } catch (e) {
    console.log(`FALHA ${id}: ${e.message.slice(0, 300)}`);
  }
}
console.log(`analisados: ${done.length}`);

// ---------------------------------------------------------------- validation split (deterministic, never hand-picked)
const QUOTA = { curiosidade: 2, react: 2, motion: 1, podcast: 1, talkshow: 1, edutainment: 1, autoridade: 1, gaming: 1 };
const hash = (s) => createHash("sha1").update(`clipo-validacao:${s}`).digest("hex");
const validation = Object.entries(QUOTA).flatMap(([cat, n]) =>
  done
    .filter((v) => v.categoria.valor === cat)
    .map((v) => v.id)
    .sort((a, b) => hash(a).localeCompare(hash(b)))
    .slice(0, n),
);
if (!args.only) writeFileSync(join(OUT, "divisao.json"), JSON.stringify({ metodo: "sha1('clipo-validacao:'+id) ordenado, cota por categoria", validacao: validation.sort(), calibracao: done.map((v) => v.id).filter((id) => !validation.includes(id)).sort() }, null, 2));
