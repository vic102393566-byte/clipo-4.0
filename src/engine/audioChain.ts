// Audio for exports, in plain TypeScript (no Web Audio graph, no server):
// loudness measurement (ITU-R BS.1770 / EBU R128, gated), a gentle leveler
// and a transparent peak limiter.
//
// Lesson from real exports (Dec 2026): a fixed 85 Hz high-pass + a fast 3:1
// compressor at -18 dBFS on audio that was already mixed and mastered made it
// thin and "radio-like", and a limiter whose gain recovered between waveform
// cycles added metallic distortion. Now the default only adjusts the level
// (bounded) and limits rare peaks; heavier voice processing is opt-in.

type Biquad = { b0: number; b1: number; b2: number; a1: number; a2: number };

function filter(x: Float32Array, c: Biquad, target?: Float32Array): Float32Array {
  const out = target ?? new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const x0 = x[i];
    const y0 = c.b0 * x0 + c.b1 * x1 + c.b2 * x2 - c.a1 * y1 - c.a2 * y2;
    out[i] = y0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
  }
  return out;
}

/** RBJ cookbook high-pass (Q = 0.707). */
export function highpass(freq: number, rate: number): Biquad {
  const w = (2 * Math.PI * freq) / rate;
  const alpha = Math.sin(w) / (2 * Math.SQRT1_2);
  const cos = Math.cos(w);
  const a0 = 1 + alpha;
  return { b0: (1 + cos) / 2 / a0, b1: -(1 + cos) / a0, b2: (1 + cos) / 2 / a0, a1: (-2 * cos) / a0, a2: (1 - alpha) / a0 };
}

/** K-weighting of BS.1770 (shelf + high-pass), coefficients derived for any sample rate. */
function kWeighting(rate: number): [Biquad, Biquad] {
  // stage 1: high shelf
  const G = 3.999843853973347;
  let f0 = 1681.974450955533;
  let Q = 0.7071752369554196;
  let K = Math.tan((Math.PI * f0) / rate);
  const Vh = Math.pow(10, G / 20);
  const Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q + K * K;
  const shelf: Biquad = { b0: (Vh + (Vb * K) / Q + K * K) / a0, b1: (2 * (K * K - Vh)) / a0, b2: (Vh - (Vb * K) / Q + K * K) / a0, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  // stage 2: RLB high-pass
  f0 = 38.13547087602444;
  Q = 0.5003270373238773;
  K = Math.tan((Math.PI * f0) / rate);
  a0 = 1 + K / Q + K * K;
  const hp: Biquad = { b0: 1 / a0, b1: -2 / a0, b2: 1 / a0, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 };
  return [shelf, hp];
}

/** Integrated loudness in LUFS (−Infinity for silence). */
export function measureLufs(L: Float32Array, R: Float32Array, rate: number) {
  const [shelf, hp] = kWeighting(rate);
  const kl = filter(filter(L, shelf), hp);
  const kr = filter(filter(R, shelf), hp);
  const block = Math.round(0.4 * rate);
  const step = Math.round(0.1 * rate);
  const powers: number[] = [];
  for (let s = 0; s + block <= kl.length; s += step) {
    let sum = 0;
    for (let i = s; i < s + block; i++) sum += kl[i] * kl[i] + kr[i] * kr[i];
    powers.push(sum / block);
  }
  const lufs = (p: number) => -0.691 + 10 * Math.log10(p);
  const abs = powers.filter((p) => p > 0 && lufs(p) > -70);
  if (!abs.length) return -Infinity;
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
  const rel = lufs(mean(abs)) - 10;
  const gated = abs.filter((p) => lufs(p) > rel);
  return lufs(mean(gated.length ? gated : abs));
}

export type AudioMode = "original" | "equilibrado" | "voz";

export const AUDIO_MODES: { id: AudioMode; label: string; hint: string }[] = [
  { id: "original", label: "Original", hint: "O som do arquivo, sem tratamento. Só evita estourar se música ou efeitos somarem picos." },
  { id: "equilibrado", label: "Equilibrado", hint: "Ajusta o volume para as redes (até ±8 dB) sem comprimir a voz nem tirar os graves." },
  { id: "voz", label: "Reforçar voz", hint: "Para gravação crua de celular: tira o ronco grave e nivela falas baixas e altas." },
];

export const DEFAULT_AUDIO_MODE: AudioMode = "equilibrado";

const toDb = (x: number) => 20 * Math.log10(Math.max(1e-9, x));
const fromDb = (d: number) => Math.pow(10, d / 20);

export function samplePeak(L: Float32Array, R: Float32Array) {
  let p = 0;
  for (let i = 0; i < L.length; i++) p = Math.max(p, Math.abs(L[i]), Math.abs(R[i]));
  return p;
}

/**
 * Lookahead peak limiter that never passes the ceiling. The gain is the
 * minimum over a window reaching `lookahead` ahead and `hold` behind each
 * sample, so it stays flat across waveform cycles (no audio-rate ripple, no
 * distortion), recovers exponentially and is smoothed over the lookahead
 * (no clicks). Audio that never reaches the ceiling is left untouched.
 * In place; returns the deepest reduction in dB.
 */
export function limit(L: Float32Array, R: Float32Array, rate: number, ceilingDb = -1, lookahead = 0.005, hold = 0.03, release = 0.15) {
  const n = L.length;
  if (!n) return 0;
  const ceiling = fromDb(ceilingDb);
  const req = new Float32Array(n);
  let any = false;
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    req[i] = p > ceiling ? ceiling / p : 1;
    if (req[i] < 1) any = true;
  }
  if (!any) return 0;
  const la = Math.max(1, Math.round(lookahead * rate));
  const hd = Math.max(0, Math.round(hold * rate));
  // sliding minimum over [i - hold, i + lookahead] (monotonic deque, O(n))
  const m = new Float32Array(n);
  const dq = new Int32Array(n);
  let head = 0;
  let tail = 0;
  let next = 0;
  for (let i = 0; i < n; i++) {
    const hi = Math.min(n - 1, i + la);
    while (next <= hi) {
      while (tail > head && req[dq[tail - 1]] >= req[next]) tail--;
      dq[tail++] = next++;
    }
    while (dq[head] < i - hd) head++;
    m[i] = req[dq[head]];
  }
  // instant down, exponential recovery, never above the window minimum
  const rc = 1 - Math.exp(-1 / (release * rate));
  let env = 1;
  for (let i = 0; i < n; i++) {
    env = Math.min(m[i], env + (1 - env) * rc);
    m[i] = env;
  }
  // box smoothing over the lookahead: every value averaged into a peak's gain already covers that peak
  let sum = 0;
  let worst = 1;
  for (let i = 0; i < n; i++) {
    sum += m[i];
    if (i >= la) sum -= m[i - la];
    const g = Math.min(1, sum / Math.min(i + 1, la));
    worst = Math.min(worst, g);
    L[i] *= g;
    R[i] *= g;
  }
  // float rounding safety: nothing may pass the ceiling
  for (let i = 0; i < n; i++) {
    if (L[i] > ceiling) L[i] = ceiling;
    else if (L[i] < -ceiling) L[i] = -ceiling;
    if (R[i] > ceiling) R[i] = ceiling;
    else if (R[i] < -ceiling) R[i] = -ceiling;
  }
  return -toDb(worst);
}

/**
 * Slow leveler: RMS detector (not the raw waveform) and gain smoothed in dB,
 * so it rides syllables and phrases without bending the waveform. In place.
 */
export function compress(L: Float32Array, R: Float32Array, rate: number, o: { threshold: number; ratio: number; attack?: number; release?: number; window?: number; maxReduction?: number }) {
  const n = L.length;
  const win = Math.max(1, Math.round((o.window ?? 0.02) * rate));
  const ga = Math.exp(-1 / ((o.attack ?? 0.012) * rate));
  const gr = Math.exp(-1 / ((o.release ?? 0.25) * rate));
  const maxRed = o.maxReduction ?? 9;
  let ms = 0;
  let red = 0; // current reduction in dB (smoothed)
  const sq = (i: number) => (L[i] * L[i] + R[i] * R[i]) / 2;
  const orig = (i: number) => sq(i); // read before the gain is applied below (index i only)
  const hist = new Float32Array(win); // squared input of the last `win` samples
  for (let i = 0; i < n; i++) {
    const v = orig(i);
    ms += v - hist[i % win];
    hist[i % win] = v;
    const level = 10 * Math.log10(Math.max(1e-12, ms / Math.min(i + 1, win)));
    const want = level > o.threshold ? Math.min(maxRed, (level - o.threshold) * (1 - 1 / o.ratio)) : 0;
    red = want > red ? ga * red + (1 - ga) * want : gr * red + (1 - gr) * want;
    if (red > 1e-3) {
      const g = fromDb(-red);
      L[i] *= g;
      R[i] *= g;
    }
  }
}

/** Biquad high-pass on both channels, in place. */
export function highpassStereo(L: Float32Array, R: Float32Array, rate: number, freq: number) {
  const c = highpass(freq, rate);
  filter(L, c, L);
  filter(R, c, R);
}

/**
 * "Reforçar voz", for raw phone/lapel recordings: rumble high-pass at 70 Hz
 * and a 2.5:1 leveler whose threshold follows the speech's own level.
 */
export function cleanVoice(L: Float32Array, R: Float32Array, rate: number) {
  highpassStereo(L, R, rate, 70);
  const lufs = measureLufs(L, R, rate);
  if (!Number.isFinite(lufs)) return;
  compress(L, R, rate, { threshold: lufs + 2, ratio: 2.5, attack: 0.01, release: 0.2, maxReduction: 8 });
}

/** Speech treatment before music, effects and narration are mixed on top. */
export function prepareSpeech(L: Float32Array, R: Float32Array, rate: number, mode: AudioMode) {
  if (mode === "voz") cleanVoice(L, R, rate);
}

/**
 * Brings the mix toward the target loudness, then limits peaks. The gain is
 * bounded (±maxGain dB) and never asks the limiter for more than `maxLimit`
 * dB on the loudest peak: loudness only goes up as far as it can without
 * squashing the sound.
 */
export function master(L: Float32Array, R: Float32Array, rate: number, targetLufs = -14, ceilingDb = -1, opts: { maxGain?: number; maxLimit?: number } = {}) {
  const before = measureLufs(L, R, rate);
  const maxGain = opts.maxGain ?? 8;
  const maxLimit = opts.maxLimit ?? 3;
  let gainDb = 0;
  if (Number.isFinite(before)) {
    const headroom = ceilingDb - toDb(samplePeak(L, R)) + maxLimit;
    gainDb = Math.max(-maxGain, Math.min(maxGain, targetLufs - before, headroom));
  }
  if (Math.abs(gainDb) > 0.05) {
    const g = fromDb(gainDb);
    for (let i = 0; i < L.length; i++) {
      L[i] *= g;
      R[i] *= g;
    }
  }
  const limited = limit(L, R, rate, ceilingDb);
  return { before, after: measureLufs(L, R, rate), gainDb, limited };
}

/** Final stage after the mix, per mode. "original" never changes the level: it only stops overs. */
export function finishMix(L: Float32Array, R: Float32Array, rate: number, mode: AudioMode) {
  if (mode === "original") {
    const limited = limit(L, R, rate, -1);
    const lufs = measureLufs(L, R, rate);
    return { before: lufs, after: lufs, gainDb: 0, limited };
  }
  return master(L, R, rate, -14, -1, mode === "voz" ? { maxGain: 12, maxLimit: 4 } : { maxGain: 8, maxLimit: 3 });
}

/**
 * Writes one decoded audio packet into the output timeline, contiguously:
 * the start index is rounded once per packet, so consecutive packets meet
 * exactly (no dropped or doubled samples from per-sample float rounding).
 */
export function placePacket(
  out: { L: Float32Array; R: Float32Array },
  a: Float32Array,
  b: Float32Array,
  packetStart: number,
  rate: number,
  range: { s: number; e: number },
  outStart: number,
) {
  const total = out.L.length;
  const base = Math.round((outStart + packetStart - range.s) * rate);
  // this range's slice of the output, in whole samples (adjacent ranges share the boundary exactly)
  const lo = Math.max(0, Math.round(outStart * rate));
  const hi = Math.min(total, Math.round((outStart + range.e - range.s) * rate));
  const first = Math.max(0, lo - base);
  const last = Math.min(a.length, hi - base);
  for (let f = first; f < last; f++) {
    out.L[base + f] = a[f];
    out.R[base + f] = b[f];
  }
}
