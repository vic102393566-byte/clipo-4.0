"use client";

import { CanvasSink } from "mediabunny";
import { openInput } from "./media";
import type { ContentBoxCollector } from "./contentBox";
import { dropIsolated, foregroundRegion, smoothTrack } from "./subjects";
import type { FaceSample, Range, SaliencySample, SubjectBox, SubjectSample } from "./types";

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
// people, animals and stuffed characters at any size (also from the back); 4.6 MB, loaded only for framing
const OBJECTS = "https://storage.googleapis.com/mediapipe-models/object_detector/efficientdet_lite0/int8/1/efficientdet_lite0.tflite";
const BODIES = ["person", "cat", "dog", "bird", "horse", "sheep", "cow", "bear", "teddy bear", "elephant", "zebra", "giraffe"];

/**
 * How much work the device can take: modest computers and phones get a lighter pass (smaller frames, fewer
 * body and small-face passes). The result is the same kind of data, just sparser.
 */
export function framingBudget(nav: { deviceMemory?: number; hardwareConcurrency?: number } | undefined = typeof navigator !== "undefined" ? (navigator as never) : undefined) {
  const low = (nav?.deviceMemory ?? 8) <= 4 || (nav?.hardwareConcurrency ?? 8) <= 4;
  return low ? { width: 480, tileEvery: 2, bodyEvery: 3, low } : { width: 640, tileEvery: 1, bodyEvery: 2, low };
}

type Box = { x0: number; y0: number; x1: number; y1: number; score: number };
const iou = (a: Box, b: Box) => {
  const ix = Math.max(0, Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0));
  const iy = Math.max(0, Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0));
  const inter = ix * iy;
  return inter / Math.max(1e-6, (a.x1 - a.x0) * (a.y1 - a.y0) + (b.x1 - b.x0) * (b.y1 - b.y0) - inter);
};

/** Detects the main face only inside the given ranges (the clips), `fps` times per second. */
export async function trackFaces(
  file: Blob,
  ranges: Range[],
  fps = 2,
  onProgress?: (p: number) => void,
  sceneCuts?: number[],
  saliency?: SaliencySample[],
  borders?: ContentBoxCollector,
  subjects?: SubjectSample[],
): Promise<FaceSample[]> {
  const budget = framingBudget();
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
  // bodies: optional — without it (old device, blocked download) framing still works from faces and regions
  let bodies: import("@mediapipe/tasks-vision").ObjectDetector | null = null;
  if (subjects) {
    const { ObjectDetector } = await import("@mediapipe/tasks-vision");
    // CPU on purpose: the int8 model is built for it (~0.1 s a frame) and the GPU path returned nothing in tests
    try {
      bodies = await ObjectDetector.createFromOptions(vision, { baseOptions: { modelAssetPath: OBJECTS, delegate: "CPU" }, runningMode: "IMAGE", scoreThreshold: 0.35, maxResults: 6, categoryAllowlist: BODIES });
    } catch {
      bodies = null;
    }
  }

  const input = openInput(file);
  const out: FaceSample[] = [];
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];
    // larger frames than before (384 px): small faces (a webcam, a wide shot) need the pixels
    const sink = new CanvasSink(track, { width: subjects ? budget.width : 384, poolSize: 2 });
    // small faces: the frame in 2×2 overlapping tiles, each seen at twice the size
    const tile = subjects && typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(256, 256) : null;
    const tilex = tile?.getContext("2d") ?? null;
    let lastTileT = -9;
    let tileGap = budget.tileEvery;
    let sampleNo = 0;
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
    let prevRegionGray: Float32Array | null = null;
    // bars / blurred fill around the picture (one small square frame every ~1 s is plenty)
    const BN = borders?.size ?? 0;
    const bcan = borders && typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(BN, BN) : null;
    const bctx = bcan?.getContext("2d", { willReadFrequently: true }) ?? null;
    let lastBorderT = -9;
    for await (const wc of sink.canvasesAtTimestamps(times)) {
      i++;
      const boxes: SubjectBox[] = [];
      if (wc) {
        sampleNo++;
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
          if (subjects) {
            const region = foregroundRegion(px, SW, SH, motion ? prevRegionGray : null);
            if (region) boxes.push(region);
            prevRegionGray = gray;
          }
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
        type D = import("@mediapipe/tasks-vision").Detection;
        const found: D[] = (res.detections ?? []).filter((d: D) => d.boundingBox);
        const faceBox = (f: D): Box => ({ x0: f.boundingBox!.originX, y0: f.boundingBox!.originY, x1: f.boundingBox!.originX + f.boundingBox!.width, y1: f.boundingBox!.originY + f.boundingBox!.height, score: 0 });
        // bodies first (people from afar or from the back, animals, characters): they also say where to look for small faces
        const people: Box[] = [];
        if (bodies && sampleNo % budget.bodyEvery === 1 % budget.bodyEvery) {
          for (const d of bodies.detect(wc.canvas as HTMLCanvasElement).detections ?? []) {
            const bb = d.boundingBox;
            if (!bb || bb.width * bb.height < cw * ch * 0.004) continue;
            const score = d.categories?.[0]?.score ?? 0.5;
            people.push({ x0: bb.originX, y0: bb.originY, x1: bb.originX + bb.width, y1: bb.originY + bb.height, score });
            boxes.push({ x: r3((bb.originX + bb.width / 2) / cw), y: r3((bb.originY + bb.height / 2) / ch), w: r3(bb.width / cw), h: r3(bb.height / ch), kind: "person", score: r3(score) });
          }
        }
        // small faces: the face model sees a 128-px square, so a small face in a wide frame vanishes. Square crops
        // enlarge it: the four corners (where webcams sit; checked less often while they stay empty) and the
        // head of every person seen without a face.
        if (tile && tilex) {
          const crops: [number, number, number][] = [];
          if (wc.timestamp - lastTileT >= tileGap) {
            lastTileT = wc.timestamp;
            const side = ch * 0.5;
            for (const [ox, oy] of [[0, 0], [cw - side, 0], [0, ch - side], [cw - side, ch - side]]) crops.push([ox, oy, side]);
          }
          for (const pb of people) {
            if (found.some((f) => { const fb = faceBox(f); return fb.x0 >= pb.x0 - 4 && fb.x1 <= pb.x1 + 4 && fb.y0 >= pb.y0 - 4 && fb.y1 <= pb.y1 + 4; })) continue;
            const side = Math.min(ch, Math.max(48, (pb.x1 - pb.x0) * 1.1));
            crops.push([clampN((pb.x0 + pb.x1) / 2 - side / 2, 0, cw - side), clampN(pb.y0 - side * 0.1, 0, ch - side), side]);
          }
          let extra = 0;
          for (const [ox, oy, side] of crops.slice(0, 7)) {
            tilex.drawImage(wc.canvas as CanvasImageSource, ox, oy, side, side, 0, 0, tile.width, tile.height);
            const k = side / tile.width;
            for (const d of detector.detect(tile as unknown as HTMLCanvasElement).detections ?? []) {
              const bb = d.boundingBox;
              // enlarged crops also enlarge texture: only confident faces (text and patterns fooled it in tests)
              if (!bb || (d.categories?.[0]?.score ?? 0) < 0.6) continue;
              const m = { ...d, boundingBox: { ...bb, originX: ox + bb.originX * k, originY: oy + bb.originY * k, width: bb.width * k, height: bb.height * k } } as D;
              if (found.some((f) => iou(faceBox(m), faceBox(f)) > 0.3)) continue;
              found.push(m);
              extra++;
            }
          }
          // corners empty again and again: look less often (a webcam, once there, stays)
          if (crops.length) tileGap = extra ? budget.tileEvery : Math.min(4, tileGap * 1.5);
        }
        found.sort((a: D, b: D) => b.boundingBox!.width * b.boundingBox!.height - a.boundingBox!.width * a.boundingBox!.height);
        if (subjects) {
          for (const d of found) {
            const bb = d.boundingBox!;
            boxes.push({ x: r3((bb.originX + bb.width / 2) / cw), y: r3((bb.originY + bb.height / 2) / ch), w: r3(bb.width / cw), h: r3(bb.height / ch), kind: "face", score: r3(d.categories?.[0]?.score ?? 0.5) });
          }
        }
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
      if (subjects && wc) subjects.push({ t: Math.round(wc.timestamp * 100) / 100, boxes });
      if (i % 8 === 0) onProgress?.(i / times.length);
    }
    onProgress?.(1);
    if (subjects) {
      // a face seen once, far from any other, is noise (a flower or grass taken for a face)
      const faceBoxes = subjects.flatMap((s) => s.boxes.filter((b) => b.kind === "face").map((b) => ({ ...b, t: s.t, ref: b })));
      const keep = new Set(dropIsolated(faceBoxes).map((b) => b.ref));
      for (const s of subjects) s.boxes = s.boxes.filter((b) => b.kind !== "face" || keep.has(b));
      return dropIsolated(out);
    }
    return out;
  } finally {
    detector.close();
    bodies?.close();
    input.dispose();
  }
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const clampN = (v: number, a: number, b: number) => Math.min(Math.max(v, a), Math.max(a, b));

export function cropPath(faces: FaceSample[], sceneCuts: number[] = []) {
  // the camera holds while the face moves a little, then glides (limited speed and acceleration), never jumps
  return smoothTrack(faces.map((f) => ({ t: f.t, x: f.x })), sceneCuts, { dead: 0.045, maxSpeed: 0.3, accel: 0.9, rest: 0.5 });
}

/** Vertical position of the face (0 = top), smoothed like the horizontal path (slower: heads bob when people talk). */
export function faceYPath(faces: FaceSample[], sceneCuts: number[] = []) {
  return smoothTrack(faces.map((f) => ({ t: f.t, y: f.y })).map((p) => ({ t: p.t, x: p.y })), sceneCuts, { dead: 0.05, maxSpeed: 0.15, accel: 0.5, rest: 0.4 });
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
