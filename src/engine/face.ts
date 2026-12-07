"use client";

import { CanvasSink } from "mediabunny";
import { openInput } from "./media";
import type { ContentBoxCollector } from "./contentBox";
import type { FaceSample, Range, SaliencySample } from "./types";

/** Detail (edges) + motion per column of a tiny grayscale frame: where the content is without a face. */
function columnEnergy(gray: Float32Array, prev: Float32Array | null, w: number, h: number, bins = 16): number[] {
  const cols = new Float32Array(bins);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const g = Math.abs(gray[i + 1] - gray[i - 1]) + Math.abs(gray[i + w] - gray[i - w]);
      const m = prev ? Math.abs(gray[i] - prev[i]) : 0;
      cols[Math.min(bins - 1, Math.floor((x / w) * bins))] += g * 0.5 + m * 1.5;
    }
  }
  const max = Math.max(1e-6, ...cols);
  return Array.from(cols, (v) => Math.round((v / max) * 255));
}

const WASM = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm";
const MODEL = "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite";

/** Detects the main face only inside the given ranges (the clips), `fps` times per second. */
export async function trackFaces(
  file: Blob,
  ranges: Range[],
  fps = 2,
  onProgress?: (p: number) => void,
  sceneCuts?: number[],
  saliency?: SaliencySample[],
  borders?: ContentBoxCollector,
): Promise<FaceSample[]> {
  const { FaceDetector, FilesetResolver } = await import("@mediapipe/tasks-vision");
  const vision = await FilesetResolver.forVisionTasks(WASM);
  let detector: import("@mediapipe/tasks-vision").FaceDetector;
  try {
    detector = await FaceDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL, delegate: "GPU" },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.45,
    });
  } catch {
    detector = await FaceDetector.createFromOptions(vision, {
      baseOptions: { modelAssetPath: MODEL, delegate: "CPU" },
      runningMode: "IMAGE",
      minDetectionConfidence: 0.45,
    });
  }

  const input = openInput(file);
  const out: FaceSample[] = [];
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];
    const sink = new CanvasSink(track, { width: 384, poolSize: 2 });
    const set = new Set<number>();
    for (const r of ranges) for (let t = r.s; t < r.e; t += 1 / fps) set.add(Math.round(t * 100) / 100);
    const times = [...set].sort((a, b) => a - b);
    let i = 0;
    // the source's own cuts (an already edited video): a tiny histogram per sample
    const tiny = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(32, 18) : null;
    const tctx = tiny?.getContext("2d", { willReadFrequently: true }) ?? null;
    let prevHist: Float32Array | null = null;
    let prevT = -1;
    // content map for framing without faces (48×27 is enough to tell where things are)
    const SW = 48;
    const SH = 27;
    const small = saliency && typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(SW, SH) : null;
    const sctx = small?.getContext("2d", { willReadFrequently: true }) ?? null;
    let prevGray: Float32Array | null = null;
    let prevGrayT = -9;
    // bars / blurred fill around the picture (one small square frame every ~1 s is plenty)
    const BN = borders?.size ?? 0;
    const bcan = borders && typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(BN, BN) : null;
    const bctx = bcan?.getContext("2d", { willReadFrequently: true }) ?? null;
    let lastBorderT = -9;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      i++;
      if (wc) {
        const cw = wc.canvas.width;
        const ch = wc.canvas.height;
        if (tctx && sceneCuts) {
          tctx.drawImage(wc.canvas as CanvasImageSource, 0, 0, 32, 18);
          const px = tctx.getImageData(0, 0, 32, 18).data;
          const hist = new Float32Array(16);
          for (let k = 0; k < px.length; k += 4) hist[Math.min(15, ((px[k] * 3 + px[k + 1] * 6 + px[k + 2]) / 10) >> 4)]++;
          for (let k = 0; k < 16; k++) hist[k] /= 576;
          if (prevHist && wc.timestamp - prevT < 1.2) {
            let d = 0;
            for (let k = 0; k < 16; k++) d += Math.abs(hist[k] - prevHist[k]);
            if (d > 0.55) {
              sceneCuts.push(Math.round(((wc.timestamp + prevT) / 2) * 100) / 100);
              prevGray = null; // motion across a cut means nothing
            }
          }
          prevHist = hist;
          prevT = wc.timestamp;
        }
        if (sctx && saliency) {
          sctx.drawImage(wc.canvas as CanvasImageSource, 0, 0, SW, SH);
          const px = sctx.getImageData(0, 0, SW, SH).data;
          const gray = new Float32Array(SW * SH);
          for (let k = 0; k < gray.length; k++) gray[k] = (px[k * 4] * 3 + px[k * 4 + 1] * 6 + px[k * 4 + 2]) / 10;
          const motion = prevGray && wc.timestamp - prevGrayT < 1.2 ? prevGray : null;
          saliency.push({ t: Math.round(wc.timestamp * 100) / 100, cols: columnEnergy(gray, motion, SW, SH) });
          prevGray = gray;
          prevGrayT = wc.timestamp;
        }
        if (bctx && borders && wc.timestamp - lastBorderT >= 0.9) {
          bctx.drawImage(wc.canvas as CanvasImageSource, 0, 0, BN, BN);
          const px = bctx.getImageData(0, 0, BN, BN).data;
          const g = new Float32Array(BN * BN);
          for (let k = 0; k < g.length; k++) g[k] = (px[k * 4] * 3 + px[k * 4 + 1] * 6 + px[k * 4 + 2]) / 10;
          borders.add(g);
          lastBorderT = wc.timestamp;
        }
        const res = detector.detect(wc.canvas as HTMLCanvasElement);
        const found = (res.detections ?? [])
          .filter((d: import("@mediapipe/tasks-vision").Detection) => d.boundingBox)
          .sort((a: import("@mediapipe/tasks-vision").Detection, b: import("@mediapipe/tasks-vision").Detection) => b.boundingBox!.width * b.boundingBox!.height - a.boundingBox!.width * a.boundingBox!.height);
        const best = found[0];
        if (best?.boundingBox) {
          const b = best.boundingBox;
          // everyone big enough to matter (≥ 25% of the main face's area): used to frame a group
          const area = b.width * b.height;
          const group = found.filter((d: import("@mediapipe/tasks-vision").Detection) => d.boundingBox!.width * d.boundingBox!.height >= area * 0.25 && (d.categories?.[0]?.score ?? 0.5) >= 0.5);
          out.push({
            t: wc.timestamp,
            x: (b.originX + b.width / 2) / cw,
            y: (b.originY + b.height / 2) / ch,
            w: b.width / cw,
            h: b.height / ch,
            score: best.categories?.[0]?.score ?? 0.5,
            n: group.length,
            x0: Math.min(...group.map((d: import("@mediapipe/tasks-vision").Detection) => d.boundingBox!.originX)) / cw,
            x1: Math.max(...group.map((d: import("@mediapipe/tasks-vision").Detection) => d.boundingBox!.originX + d.boundingBox!.width)) / cw,
          });
        }
      }
      if (i % 8 === 0) onProgress?.(i / times.length);
    }
    onProgress?.(1);
    return out;
  } finally {
    detector.close();
    input.dispose();
  }
}

/**
 * Turns noisy detections into a calm virtual camera: median filter, then a
 * dead-zone so the frame only moves when the subject really moves.
 */
/** Index of the shot (between the source's own cuts) a time belongs to. */
function shotOf(cuts: number[], t: number) {
  let n = 0;
  for (const c of cuts) if (c <= t) n++;
  return n;
}

export function cropPath(faces: FaceSample[], sceneCuts: number[] = []) {
  const pts = [...faces].sort((a, b) => a.t - b.t);
  if (!pts.length) return () => 0.5;
  const cuts = [...sceneCuts].sort((a, b) => a - b);
  // smoothing never mixes two camera shots: each shot starts fresh (no slide across a cut)
  const med = pts.map((p, i) => {
    const shot = shotOf(cuts, p.t);
    const win = pts
      .slice(Math.max(0, i - 2), i + 3)
      .filter((q) => shotOf(cuts, q.t) === shot)
      .map((q) => q.x)
      .sort((a, b) => a - b);
    return { t: p.t, x: win[Math.floor(win.length / 2)], shot };
  });
  const keys: { t: number; x: number; shot: number }[] = [];
  let cur = med[0].x;
  let curShot = med[0].shot;
  for (const p of med) {
    if (p.shot !== curShot || Math.abs(p.x - cur) > 0.07) cur = p.x;
    curShot = p.shot;
    keys.push({ t: p.t, x: cur, shot: p.shot });
  }
  return (t: number) => {
    if (t <= keys[0].t) return keys[0].x;
    const last = keys[keys.length - 1];
    if (t >= last.t) return last.x;
    let lo = 0;
    let hi = keys.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (keys[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = keys[lo];
    const b = keys[hi];
    if (a.x === b.x) return a.x;
    // a cut between the two samples: hard switch at the cut, no pan
    if (a.shot !== b.shot) return shotOf(cuts, t) === a.shot ? a.x : b.x;
    // ease between camera positions over ~0.6 s at the end of the interval
    const span = b.t - a.t;
    const k = Math.min(1, Math.max(0, (t - (b.t - Math.min(0.6, span))) / Math.min(0.6, span)));
    const e = k * k * (3 - 2 * k);
    return a.x + (b.x - a.x) * e;
  };
}

/** Vertical position of the face (0 = top), smoothed like the horizontal path. */
export function faceYPath(faces: FaceSample[], sceneCuts: number[] = []) {
  const pts = [...faces].sort((a, b) => a.t - b.t);
  if (!pts.length) return () => 0.4;
  const cuts = [...sceneCuts].sort((a, b) => a - b);
  const med = pts.map((p, i) => {
    const shot = shotOf(cuts, p.t);
    const win = pts
      .slice(Math.max(0, i - 3), i + 4)
      .filter((q) => shotOf(cuts, q.t) === shot)
      .map((q) => q.y)
      .sort((a, b) => a - b);
    return { t: p.t, y: win[Math.floor(win.length / 2)], shot };
  });
  return (t: number) => {
    let lo = 0;
    let hi = med.length - 1;
    if (t <= med[0].t) return med[0].y;
    if (t >= med[hi].t) return med[hi].y;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (med[mid].t <= t) lo = mid;
      else hi = mid;
    }
    if (med[lo].shot !== med[hi].shot) return shotOf(cuts, t) === med[lo].shot ? med[lo].y : med[hi].y;
    const k = (t - med[lo].t) / Math.max(1e-3, med[hi].t - med[lo].t);
    return med[lo].y + (med[hi].y - med[lo].y) * k;
  };
}

/** Face height (fraction of the frame) near t, or null when no face was seen. */
export function faceSizePath(faces: FaceSample[]) {
  const pts = [...faces].sort((a, b) => a.t - b.t);
  return (t: number): number | null => {
    if (!pts.length) return null;
    let lo = 0;
    let hi = pts.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (pts[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const best = Math.abs(pts[lo].t - t) < Math.abs(pts[hi].t - t) ? pts[lo] : pts[hi];
    return Math.abs(best.t - t) < 0.8 ? best.h : null;
  };
}
