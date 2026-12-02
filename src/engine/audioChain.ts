// Audio mastering for exports, in plain TypeScript (no Web Audio graph, no
// server): voice clean-up, loudness measurement (ITU-R BS.1770 / EBU R128,
// integrated with gating) and a peak limiter. Targets from the 53-video
// analysis: voice high-pass 85 Hz + 3:1 compression at -18 dB, delivery at
// -14 LUFS with true peak ≤ -1 dBTP.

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

/**
 * Speech clean-up: high-pass (room rumble, handling noise) and a gentle
 * feed-forward compressor that evens out shouts and whispers. In place.
 */
export function cleanVoice(L: Float32Array, R: Float32Array, rate: number, opts = { hp: 85, threshold: -18, ratio: 3, attack: 0.005, release: 0.08 }) {
  const c = highpass(opts.hp, rate);
  filter(L, c, L);
  filter(R, c, R);
  const ga = Math.exp(-1 / (opts.attack * rate));
  const gr = Math.exp(-1 / (opts.release * rate));
  let env = 0;
  for (let i = 0; i < L.length; i++) {
    const level = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    env = level > env ? ga * env + (1 - ga) * level : gr * env + (1 - gr) * level;
    const db = 20 * Math.log10(env + 1e-9);
    if (db > opts.threshold) {
      const reduce = (db - opts.threshold) * (1 - 1 / opts.ratio);
      const g = Math.pow(10, -reduce / 20);
      L[i] *= g;
      R[i] *= g;
    }
  }
}

/**
 * Peak limiter that never lets a sample pass the ceiling: the gain falls
 * ahead of each peak (lookahead ramp) and recovers smoothly. In place.
 */
export function limit(L: Float32Array, R: Float32Array, rate: number, ceilingDb = -2, attack = 0.005, release = 0.12) {
  const ceiling = Math.pow(10, ceilingDb / 20);
  const n = L.length;
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    g[i] = p > ceiling ? ceiling / p : 1;
  }
  const up = 1 / Math.max(1, attack * rate);
  for (let i = n - 2; i >= 0; i--) g[i] = Math.min(g[i], g[i + 1] + up); // reach the reduction before the peak
  const back = 1 / Math.max(1, release * rate);
  for (let i = 1; i < n; i++) g[i] = Math.min(g[i], g[i - 1] + back); // recover slowly after it
  for (let i = 0; i < n; i++) {
    L[i] *= g[i];
    R[i] *= g[i];
  }
}

/** Brings the mix to the target loudness, then limits peaks (headroom for AAC and inter-sample peaks). */
export function master(L: Float32Array, R: Float32Array, rate: number, targetLufs = -14, ceilingDb = -2) {
  const before = measureLufs(L, R, rate);
  let now = before;
  let boosted = 0;
  // gain → limit, repeated: limiting peaks lowers loudness a little, so top it up (max 3 passes)
  for (let pass = 0; pass < 3 && Number.isFinite(now) && Math.abs(targetLufs - now) > 0.3; pass++) {
    // never boost more than 30 dB in total (a near-silent clip stays near-silent)
    const db = Math.min(30 - boosted, targetLufs - now);
    boosted += db;
    const gain = Math.pow(10, db / 20);
    for (let i = 0; i < L.length; i++) {
      L[i] *= gain;
      R[i] *= gain;
    }
    limit(L, R, rate, ceilingDb);
    now = measureLufs(L, R, rate);
  }
  if (!Number.isFinite(before)) limit(L, R, rate, ceilingDb);
  return { before, after: now };
}
