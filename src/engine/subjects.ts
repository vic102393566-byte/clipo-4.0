import type { SubjectBox } from "./types";

// Pure helpers of the smart 9:16 framing (no browser APIs, unit-tested):
//  - foregroundRegion: what stands out from the background (colour against the frame's own edges, detail,
//    motion) — frames characters of animation and anime without depending on a human face detector;
//  - dropIsolated: a detection seen once, far from any other, is noise (a flower or grass taken for a face);
//  - smoothTrack: a virtual camera operator — holds still inside a dead zone, then glides with limited speed
//    and acceleration, a little ahead of the subject, and switches hard on the source's own cuts.

const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

/**
 * The region of a small RGBA frame (w×h) that stands out from the background. Background = the colour at the
 * two ends of each row and the frame's border (skies, walls and grass of animation are flat and touch the
 * edges); the subject = pixels far from both, plus detail and motion. Null when nothing clear stands out.
 */
export function foregroundRegion(px: ArrayLike<number>, w: number, h: number, prevGray?: ArrayLike<number> | null): SubjectBox | null {
  const n = w * h;
  if (px.length < n * 4 || w < 8 || h < 6) return null;
  const at = (i: number) => [px[i * 4], px[i * 4 + 1], px[i * 4 + 2]] as const;
  // global border colour (median per channel of the outer ring)
  const ring: number[][] = [[], [], []];
  for (let x = 0; x < w; x++) for (const y of [0, h - 1]) at(y * w + x).forEach((v, c) => ring[c].push(v));
  for (let y = 0; y < h; y++) for (const x of [0, w - 1]) at(y * w + x).forEach((v, c) => ring[c].push(v));
  const med = ring.map((a) => a.sort((p, q) => p - q)[a.length >> 1]);
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) gray[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
  const weight = new Float32Array(n);
  let fgCount = 0;
  for (let y = 0; y < h; y++) {
    // this row's background: the average of two pixels at each end
    const rowBg = [0, 1, 2].map((c) => (px[(y * w) * 4 + c] + px[(y * w + 1) * 4 + c] + px[(y * w + w - 1) * 4 + c] + px[(y * w + w - 2) * 4 + c]) / 4);
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const [r, g, b] = at(i);
      const dRow = Math.abs(r - rowBg[0]) + Math.abs(g - rowBg[1]) + Math.abs(b - rowBg[2]);
      const dGlob = Math.abs(r - med[0]) + Math.abs(g - med[1]) + Math.abs(b - med[2]);
      const colour = Math.min(dRow, dGlob);
      const edge = y > 0 && y < h - 1 ? Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + w] - gray[i - w]) : 0;
      const motion = prevGray ? Math.abs(gray[i] - prevGray[i]) : 0;
      const fg = colour > 60 ? 1 : colour > 35 ? 0.4 : 0;
      if (fg >= 1) fgCount++;
      weight[i] = fg * (1 + Math.min(1, edge / 60)) + Math.min(1, motion / 25) * 0.8;
    }
  }
  const share = fgCount / n;
  // nothing stands out, or everything does (a busy picture: no single subject)
  if (share < 0.02 || share > 0.7) return null;
  const cols = new Float64Array(w);
  const rows = new Float64Array(h);
  let total = 0;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const v = weight[y * w + x];
      cols[x] += v;
      rows[y] += v;
      total += v;
    }
  if (total <= 0) return null;
  const range = (arr: Float64Array, len: number) => {
    let acc = 0;
    let lo = 0;
    let hi = len - 1;
    for (let i = 0; i < len; i++) {
      acc += arr[i];
      if (acc >= total * 0.1) {
        lo = i;
        break;
      }
    }
    acc = 0;
    for (let i = len - 1; i >= 0; i--) {
      acc += arr[i];
      if (acc >= total * 0.1) {
        hi = i;
        break;
      }
    }
    return [lo / len, (hi + 1) / len] as const;
  };
  const [x0, x1] = range(cols, w);
  const [y0, y1] = range(rows, h);
  const width = x1 - x0;
  // a compact region is a clear subject; one spread over the whole width is not
  const score = clamp((1 - width) * 1.25, 0, 1) * clamp(share / 0.06, 0.3, 1);
  return { x: round((x0 + x1) / 2), y: round((y0 + y1) / 2), w: round(width), h: round(y1 - y0), kind: "region", score: round(score) };
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** Drops detections that appear once, far from any other within `gap` seconds (unless very confident). */
export function dropIsolated<T extends { t: number; x: number; y: number; score: number }>(list: T[], gap = 0.8, dist = 0.1, sure = 0.85): T[] {
  const s = [...list].sort((a, b) => a.t - b.t);
  return s.filter((p, i) => {
    if (p.score >= sure) return true;
    for (let j = i - 1; j >= 0 && p.t - s[j].t <= gap; j--) if (Math.hypot(s[j].x - p.x, s[j].y - p.y) < dist) return true;
    for (let j = i + 1; j < s.length && s[j].t - p.t <= gap; j++) if (Math.hypot(s[j].x - p.x, s[j].y - p.y) < dist) return true;
    return false;
  });
}

function shotOf(cuts: number[], t: number) {
  let n = 0;
  for (const c of cuts) if (c <= t) n++;
  return n;
}

export type TrackOptions = {
  /** no movement while the subject stays within this distance of the camera (share of the frame) */
  dead?: number;
  /** top speed (share of the frame per second) */
  maxSpeed?: number;
  /** top acceleration (share per second²): starts and stops are eased */
  accel?: number;
  /** look-ahead (s): offline, the camera can start moving slightly before the subject */
  lead?: number;
  /** fallback value when there is nothing to follow */
  rest?: number;
};

/**
 * A calm camera path over noisy samples: median of 5, then a camera that holds inside a dead zone and
 * moves with limited speed and acceleration, a little ahead of time. Shots are independent (hard switch
 * on the source's cuts, never a slide between two shots).
 */
export function smoothTrack(samples: { t: number; x: number }[], cuts: number[] = [], o: TrackOptions = {}): (t: number) => number {
  const dead = o.dead ?? 0.045;
  const maxSpeed = o.maxSpeed ?? 0.3;
  const accel = o.accel ?? 0.9;
  const lead = o.lead ?? 0.35;
  const pts = [...samples].sort((a, b) => a.t - b.t);
  if (!pts.length) return () => o.rest ?? 0.5;
  const cs = [...cuts].sort((a, b) => a - b);
  // median of 5 inside the same shot
  const med = pts.map((p, i) => {
    const shot = shotOf(cs, p.t);
    const win = pts.slice(Math.max(0, i - 2), i + 3).filter((q) => shotOf(cs, q.t) === shot).map((q) => q.x).sort((a, b) => a - b);
    return { t: p.t, x: win[win.length >> 1], shot };
  });
  const target = (t: number) => {
    const shot = shotOf(cs, t);
    const same = med.filter((m) => m.shot === shot);
    const list = same.length ? same : med;
    if (t <= list[0].t) return list[0].x;
    if (t >= list[list.length - 1].t) return list[list.length - 1].x;
    let lo = 0;
    let hi = list.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (list[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const k = (t - list[lo].t) / Math.max(1e-3, list[hi].t - list[lo].t);
    return list[lo].x + (list[hi].x - list[lo].x) * k;
  };
  const dt = 0.1;
  const t0 = pts[0].t - 1;
  const t1 = pts[pts.length - 1].t + 1;
  const path: number[] = [];
  let pos = target(t0 + lead);
  let vel = 0;
  let shot = shotOf(cs, t0);
  const steps = Math.round((t1 - t0) / dt);
  for (let k = 0; k <= steps; k++) {
    // time from the index (not summed step by step): the lookup below uses the same grid, also at cuts
    const t = t0 + k * dt;
    const s = shotOf(cs, t);
    // look ahead, but never into the next shot
    const goal = target(cs.some((c) => c > t && c <= t + lead) ? t : t + lead);
    if (s !== shot) {
      // a new shot: the camera is already where it should be
      pos = target(t + 0.05);
      vel = 0;
      shot = s;
    } else {
      const err = goal - pos;
      // inside the dead zone the camera settles; outside it heads for the subject, never overshooting
      const want = Math.abs(err) <= dead ? 0 : clamp((err - Math.sign(err) * dead * 0.5) / 0.6, -maxSpeed, maxSpeed);
      const dv = clamp(want - vel, -accel * dt, accel * dt);
      vel += dv;
      if (Math.sign(vel) !== Math.sign(err) && Math.abs(err) > dead) vel = 0;
      pos += vel * dt;
    }
    path.push(pos);
  }
  return (t: number) => {
    const f = (t - t0) / dt;
    if (f <= 0) return path[0];
    if (f >= path.length - 1) return path[path.length - 1];
    const i = Math.floor(f);
    // never interpolate across a cut
    if (shotOf(cs, t0 + i * dt) !== shotOf(cs, t0 + (i + 1) * dt)) return shotOf(cs, t) === shotOf(cs, t0 + i * dt) ? path[i] : path[i + 1];
    return path[i] + (path[i + 1] - path[i]) * (f - i);
  };
}
