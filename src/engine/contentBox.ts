// Finds the picture's real content inside the frame: black bars (letterbox /
// pillarbox) and the blurred copy many vertical videos put around a
// horizontal one. Framing then works inside that box, so a 9:16 cut never
// shows the bars or the artificial background of the original.
//
// Input: small grayscale frames (N×N, any aspect squeezed) sampled across the
// clips. Pure and deterministic.

export type ContentBox = { x: number; y: number; w: number; h: number; kind: "bars" | "blur" };

const N = 64;

export class ContentBoxCollector {
  readonly size = N;
  private samples = 0;
  private rowDark = new Float64Array(N);
  private colDark = new Float64Array(N);
  private rowEdge = new Float64Array(N);
  private colEdge = new Float64Array(N);

  /** One frame, N×N luma values 0–255 (row-major). */
  add(gray: ArrayLike<number>) {
    if (gray.length < N * N) return;
    this.samples++;
    const rowMean = new Float64Array(N);
    const colMean = new Float64Array(N);
    const rowE = new Float64Array(N);
    const colE = new Float64Array(N);
    for (let y = 0; y < N; y++) {
      for (let x = 0; x < N; x++) {
        const v = gray[y * N + x];
        rowMean[y] += v / N;
        colMean[x] += v / N;
        const gx = x < N - 1 ? Math.abs(gray[y * N + x + 1] - v) : 0;
        const gy = y < N - 1 ? Math.abs(gray[(y + 1) * N + x] - v) : 0;
        rowE[y] += (gx + gy) / N;
        colE[x] += (gx + gy) / N;
      }
    }
    for (let i = 0; i < N; i++) {
      if (rowMean[i] < 20 && rowE[i] < 3) this.rowDark[i]++;
      if (colMean[i] < 20 && colE[i] < 3) this.colDark[i]++;
      this.rowEdge[i] += rowE[i];
      this.colEdge[i] += colE[i];
    }
  }

  result(): ContentBox | null {
    if (this.samples < 4) return null;
    const s = this.samples;
    const dark = (arr: Float64Array) => Array.from(arr, (v) => v / s >= 0.9);
    const bars = boxFrom(dark(this.rowDark), dark(this.colDark), 0.03);
    if (bars) return { ...bars, kind: "bars" };
    const flat = (arr: Float64Array) => {
      const e = Array.from(arr, (v) => v / s);
      const mid = [...e.slice(Math.floor(N * 0.35), Math.ceil(N * 0.65))].sort((a, b) => a - b);
      const ref = mid[Math.floor(mid.length / 2)];
      return ref > 1 ? e.map((v) => v < ref * 0.3) : e.map(() => false);
    };
    // a blurred fill sits on both sides, roughly symmetric, around a real picture
    const blur = boxFrom(flat(this.rowEdge), flat(this.colEdge), 0.06, true);
    return blur ? { ...blur, kind: "blur" } : null;
  }
}

/** Length of the band from one end where ≥ 80% of the lines are "empty" (the last one too). */
function band(empty: boolean[], max: number) {
  let best = 0;
  let count = 0;
  for (let k = 1; k <= Math.floor(empty.length * max); k++) {
    if (empty[k - 1]) count++;
    if (empty[k - 1] && count >= 0.8 * k) best = k;
  }
  return best;
}

function sides(empty: boolean[], min: number, symmetric: boolean): [number, number] {
  const a = band(empty, 0.45);
  const b = band([...empty].reverse(), 0.45);
  const n = empty.length;
  const ok = (v: number) => v / n >= min;
  if (symmetric) {
    if (!ok(a) || !ok(b)) return [0, 0];
    if (Math.max(a, b) / Math.max(1, Math.min(a, b)) > 2) return [0, 0];
    return [a, b];
  }
  return [ok(a) ? a : 0, ok(b) ? b : 0];
}

function boxFrom(rows: boolean[], cols: boolean[], min: number, symmetric = false) {
  const [top, bottom] = sides(rows, min, symmetric);
  const [left, right] = sides(cols, min, symmetric);
  const h = (N - top - bottom) / N;
  const w = (N - left - right) / N;
  if (w * h > 0.94 || w < 0.3 || h < 0.3) return null;
  // one cell of margin inward: never keep a sliver of the border
  const pad = 1 / N;
  const y = top / N + (top ? pad : 0);
  const x = left / N + (left ? pad : 0);
  const hh = h - (top ? pad : 0) - (bottom ? pad : 0);
  const ww = w - (left ? pad : 0) - (right ? pad : 0);
  return { x: round(x), y: round(y), w: round(ww), h: round(hh) };
}

const round = (v: number) => Math.round(v * 1000) / 1000;

/** Remaps a point/size from the full frame into the box (0–1 inside the box). */
export function intoBox(box: Pick<ContentBox, "x" | "y" | "w" | "h">) {
  const cl = (v: number) => Math.min(1, Math.max(0, v));
  return {
    x: (v: number) => cl((v - box.x) / box.w),
    y: (v: number) => cl((v - box.y) / box.h),
    w: (v: number) => v / box.w,
    h: (v: number) => v / box.h,
  };
}
