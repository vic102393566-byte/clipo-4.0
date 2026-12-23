import type { FaceSample, Range, SaliencySample, SubjectSample } from "./types";

// Smart 9:16 framing that does not depend only on faces.
//
// Each shot (between the source's own cuts, and in windows of a few seconds
// inside long shots) gets one framing:
//   face    — follow the person (or the middle of two people who fit together)
//   subject — no face: follow where the picture has detail and motion
//   fit     — the content is spread across the frame (slides, wide gameplay,
//             two people far apart): show all of it over a blurred copy
//   split   — gameplay with the creator's webcam in a corner: webcam on top,
//             game below
//   wide    — safe framing: a wider window (~1:1) around the content over a blurred copy, when a 9:16 crop
//             would cut people apart or the confidence is low (animation, groups); bigger than "fit"
// Without a face, bodies (people, animals, characters) and the visual region that stands out from the
// background are used before the column detail — animation and anime do not depend on a human face.
// Changes inside the same shot blend over ~0.4 s; at a source cut they switch
// on the cut (no slide across two different shots).

export type FrameMode = "face" | "subject" | "fit" | "split" | "wide";
export type CamBox = { x: number; y: number; w: number; h: number }; // normalised, top-left origin

/** fixed: the centre is decided by the plan (a group, an element); otherwise face mode follows the face path */
export type FrameSpan = { t0: number; t1: number; shot: number; mode: FrameMode; cx: number; cam?: CamBox; reason: string; fixed?: boolean };

/** Height share of the webcam band in the split screen (the game gets the rest). */
export const SPLIT_TOP = 0.42;

export type FramingInput = {
  faces: FaceSample[];
  saliency: SaliencySample[];
  sceneCuts: number[];
  ranges: Range[]; // where to plan (the clips)
  srcAspect: number; // width / height of the source
  outAspect: number; // width / height of the output
  /** react: the creator reacts in a webcam box over another video; accept a bigger, less cornered box */
  preferSplit?: boolean;
  /** faces, bodies and visual regions (projects made before it have none) */
  subjects?: SubjectSample[];
};

export type FrameState = { mode: FrameMode; cx: number; cam?: CamBox; prev?: { mode: FrameMode; cx: number; cam?: CamBox }; blend: number };

const WINDOW = 5; // seconds per decision inside a long shot
const MIN_SPAN = 2.5; // a framing shorter than this is merged into its neighbour
const BLEND = 0.4; // seconds to blend two framings inside the same shot
const GLIDE = 1.1; // seconds for the camera to glide to a new position with the same framing

const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};
const clamp = (x: number, a: number, b: number) => Math.min(b, Math.max(a, x));

function shotOf(cuts: number[], t: number) {
  let n = 0;
  for (const c of cuts) if (c <= t) n++;
  return n;
}

/** Fraction of the source width that a filled output shows (16:9 → 9:16 ≈ 0.32). */
export function cropWidth(srcAspect: number, outAspect: number) {
  return clamp(outAspect / Math.max(0.01, srcAspect), 0.05, 1);
}

/** Fraction of the source width the "wide" framing shows: a square window (16:9 → ~0.56). */
export function wideWidth(srcAspect: number) {
  return clamp(1 / Math.max(0.01, srcAspect), 0.05, 1);
}

/** Bodies (people, animals, characters): extent of everyone that matters and how often they were seen. */
function bodiesOf(subjects: SubjectSample[]) {
  const spans: { x0: number; x1: number; mid: number }[] = [];
  for (const s of subjects) {
    const b = s.boxes.filter((x) => x.kind === "person" && x.score >= 0.4);
    if (!b.length) continue;
    const big = Math.max(...b.map((x) => x.w * x.h));
    const keep = b.filter((x) => x.w * x.h >= big * 0.25);
    const x0 = Math.min(...keep.map((x) => x.x - x.w / 2));
    const x1 = Math.max(...keep.map((x) => x.x + x.w / 2));
    spans.push({ x0, x1, mid: (x0 + x1) / 2 });
  }
  return spans;
}

/** The visual region that stands out from the background (animation): centre and width when it is clear. */
function regionsOf(subjects: SubjectSample[]) {
  return subjects.flatMap((s) => s.boxes.filter((x) => x.kind === "region" && x.score >= 0.35));
}

/** Face height (share of the frame) below which a face does not carry the picture by itself. */
const SMALL_FACE = 0.2;
/** A face window holding less than this × its width share of the detail = the action is elsewhere. */
const BUSY_SHARE = 1.25;

/** Share of the column energy inside a window of `width` centred on `cx`. */
export function windowCoverage(cols: number[], cx: number, width: number) {
  const n = cols.length;
  const total = cols.reduce((a, b) => a + b, 0);
  if (!n || total <= 0) return 1;
  const a = clamp(cx - width / 2, 0, 1 - width) * n;
  const b = a + width * n;
  let s = 0;
  for (let i = 0; i < n; i++) s += cols[i] * clamp(Math.min(b, i + 1) - Math.max(a, i), 0, 1);
  return s / total;
}

/** Best window of `width` (0–1) over a column-energy profile: centre and share of the energy it covers. */
export function bestWindow(cols: number[], width: number): { cx: number; coverage: number } {
  const n = cols.length;
  const total = cols.reduce((a, b) => a + b, 0);
  if (!n || total <= 0) return { cx: 0.5, coverage: 0 };
  const w = Math.max(1, Math.round(width * n));
  if (w >= n) return { cx: 0.5, coverage: 1 };
  let best = 0;
  let at = 0;
  let sum = 0;
  for (let i = 0; i < w; i++) sum += cols[i];
  best = sum;
  for (let i = w; i < n; i++) {
    sum += cols[i] - cols[i - w];
    if (sum > best) {
      best = sum;
      at = i - w + 1;
    }
  }
  return { cx: (at + w / 2) / n, coverage: best / total };
}

/** A small, steady face in a corner while the rest of the picture is busy = webcam over gameplay. */
export function detectCam(faces: FaceSample[], cols: number[] | null, relaxed = false): CamBox | null {
  if (faces.length < 3) return null;
  // a webcam shows one person; a group in the picture is a scene, not a facecam
  if (faces.filter((f) => (f.n ?? 1) > 1).length > faces.length * 0.3) return null;
  const xs = faces.map((f) => f.x);
  const ys = faces.map((f) => f.y);
  const hs = faces.map((f) => f.h);
  const ws = faces.map((f) => f.w);
  const x = median(xs);
  const y = median(ys);
  const h = median(hs);
  const w = median(ws);
  const steady = Math.max(...xs) - Math.min(...xs) < 0.08 && Math.max(...ys) - Math.min(...ys) < 0.1;
  const small = h < (relaxed ? 0.34 : 0.26);
  const corner = relaxed ? x < 0.36 || x > 0.64 || y < 0.3 || y > 0.7 : (x < 0.3 || x > 0.7) && (y < 0.42 || y > 0.58);
  if (!steady || !small || !corner) return null;
  // the game must carry most of the detail away from the webcam
  if (cols && cols.length) {
    const n = cols.length;
    const total = cols.reduce((a, b) => a + b, 0) || 1;
    const camCols = cols.filter((_, i) => Math.abs((i + 0.5) / n - x) < w * 1.5).reduce((a, b) => a + b, 0);
    if (camCols / total > 0.6) return null;
  }
  // the webcam frame is usually ~2.5× the face; keep it inside the picture
  const bw = clamp(w * 2.6, 0.12, 0.45);
  const bh = clamp(h * 2.2, 0.15, 0.5);
  return { x: clamp(x - bw / 2, 0, 1 - bw), y: clamp(y - bh / 2, 0, 1 - bh), w: bw, h: bh };
}

function decide(faces: FaceSample[], sal: SaliencySample[], cropW: number, preferSplit = false, subjects: SubjectSample[] = [], wideW = Math.min(1, cropW * 1.75)): Omit<FrameSpan, "t0" | "t1" | "shot"> {
  const samples = Math.max(1, sal.length, faces.length);
  const faceRate = faces.length / samples;
  const cols = sal.length ? sal[0].cols.map((_, i) => sal.reduce((s, x) => s + (x.cols[i] ?? 0), 0)) : null;

  if (cropW >= 0.95) return { mode: "face", cx: 0.5, reason: "o formato já mostra o quadro inteiro" };

  // a webcam never moves: small corner faces found by the sparse corner probes (~1 in 3 samples) count
  const cam = faces.length >= 3 && faceRate >= 0.2 ? detectCam(faces, cols, preferSplit) : null;
  if (faces.length && (faceRate >= 0.4 || cam)) {
    if (cam) {
      // the game band is wider than a full-height crop: centre it on the game's own detail, webcam excluded
      const gameW = Math.min(1, cropW / (1 - SPLIT_TOP));
      const gameCols = cols ? cols.map((v, i) => (Math.abs((i + 0.5) / cols.length - (cam.x + cam.w / 2)) < cam.w / 2 + 0.03 ? 0 : v)) : null;
      return { mode: "split", cx: gameCols ? bestWindow(gameCols, gameW).cx : 0.5, cam, reason: "jogo com a câmera do criador no canto", fixed: true };
    }
    // several people: frame the group if it fits, show everything if it doesn't
    const spreads = faces.filter((f) => (f.n ?? 1) > 1 && f.x0 !== undefined && f.x1 !== undefined).map((f) => f.x1! - f.x0!);
    if (spreads.length >= faces.length * 0.5) {
      const spread = median(spreads);
      const mid = median(faces.filter((f) => f.x0 !== undefined).map((f) => (f.x0! + f.x1!) / 2));
      if (spread > cropW * 0.85) {
        // too far apart for 9:16: a wider window keeps them big enough; only beyond it the whole frame
        if (spread <= wideW * 0.9) return { mode: "wide", cx: mid, reason: "duas ou mais pessoas: plano aberto com todas", fixed: true };
        return { mode: "fit", cx: 0.5, reason: "duas ou mais pessoas afastadas: mostra todas", fixed: true };
      }
      return { mode: "face", cx: mid, reason: "pessoas centralizadas juntas", fixed: true };
    }
    const fx = median(faces.map((f) => f.x));
    // a small face in a busy picture (gameplay, screen, event): a crop on the face keeps barely
    // more than its share of the detail and motion, so the whole picture stays
    if (cols && median(faces.map((f) => f.h)) < SMALL_FACE && windowCoverage(cols, fx, cropW) < cropW * BUSY_SHARE) {
      if (windowCoverage(cols, fx, wideW) >= 0.6) return { mode: "wide", cx: fx, reason: "rosto pequeno e ação ao redor: plano aberto", fixed: true };
      return { mode: "fit", cx: 0.5, reason: "rosto pequeno e ação espalhada: o recorte perderia a cena, mostra o quadro inteiro", fixed: true };
    }
    return { mode: "face", cx: fx, reason: "segue o rosto" };
  }

  // no face: bodies (people from afar or from the back, animals, characters)
  const bodies = bodiesOf(subjects);
  if (bodies.length >= Math.max(1, samples * 0.4)) {
    const spread = median(bodies.map((b) => b.x1 - b.x0));
    const mid = median(bodies.map((b) => b.mid));
    if (spread <= cropW * 0.9) return { mode: "subject", cx: mid, reason: "segue a pessoa ou o personagem", fixed: true };
    if (spread <= wideW * 0.9) return { mode: "wide", cx: mid, reason: "pessoas ou personagens: plano aberto com todos", fixed: true };
    return { mode: "fit", cx: 0.5, reason: "pessoas ou personagens espalhados: mostra o quadro inteiro", fixed: true };
  }
  // animation and anime: what stands out from the background (colour, detail, motion)
  const regions = regionsOf(subjects);
  if (regions.length >= Math.max(1, samples * 0.5)) {
    const w = median(regions.map((r) => r.w));
    const x = median(regions.map((r) => r.x));
    if (w <= cropW * 0.9) return { mode: "subject", cx: x, reason: "sem rosto: segue o personagem ou o elemento em destaque", fixed: true };
    if (w <= wideW) return { mode: "wide", cx: x, reason: "elemento em destaque maior que o recorte: plano aberto", fixed: true };
  }
  if (cols) {
    const win = bestWindow(cols, cropW);
    if (win.coverage >= 0.55) return { mode: "subject", cx: win.cx, reason: "sem rosto: segue o elemento principal da cena" };
    // low confidence: a wider window around the content when it holds most of it, else the whole frame
    const wide = bestWindow(cols, wideW);
    if (wide.coverage >= 0.7) return { mode: "wide", cx: wide.cx, reason: "conteúdo concentrado: plano aberto seguro", fixed: true };
    return { mode: "fit", cx: 0.5, reason: "sem rosto e conteúdo espalhado: preserva o quadro inteiro" };
  }
  // nothing measured (old projects): the whole picture is the safe choice without a face
  return { mode: faces.length ? "face" : "fit", cx: 0.5, reason: faces.length ? "segue o rosto" : "sem rosto: preserva o quadro inteiro" };
}

/** Plans the framing of every clip range. Pure: same input, same plan. */
export function planFraming(input: FramingInput): FrameSpan[] {
  const cropW = cropWidth(input.srcAspect, input.outAspect);
  const cuts = [...input.sceneCuts].sort((a, b) => a - b);
  const spans: FrameSpan[] = [];
  for (const r of input.ranges) {
    // boundaries: the source's cuts inside the range, then windows inside long shots
    const marks = [r.s, ...cuts.filter((c) => c > r.s + 0.05 && c < r.e - 0.05), r.e];
    for (let i = 0; i < marks.length - 1; i++) {
      const a = marks[i];
      const b = marks[i + 1];
      const shot = shotOf(cuts, (a + b) / 2);
      const n = Math.max(1, Math.round((b - a) / WINDOW));
      for (let k = 0; k < n; k++) {
        const t0 = a + ((b - a) * k) / n;
        const t1 = a + ((b - a) * (k + 1)) / n;
        const f = input.faces.filter((x) => x.t >= t0 && x.t < t1);
        const s = input.saliency.filter((x) => x.t >= t0 && x.t < t1);
        const sub = (input.subjects ?? []).filter((x) => x.t >= t0 && x.t < t1);
        spans.push({ t0, t1, shot, ...decide(f, s, cropW, input.preferSplit, sub, Math.max(cropW, wideWidth(input.srcAspect))) });
      }
    }
  }
  return smooth(spans);
}

/** Merges short spans into a neighbour of the same shot, then joins equal neighbours. */
function smooth(spans: FrameSpan[]): FrameSpan[] {
  const out = spans.map((s) => ({ ...s }));
  for (let i = 0; i < out.length; i++) {
    const s = out[i];
    if (s.t1 - s.t0 >= MIN_SPAN) continue;
    const prev = out[i - 1];
    const next = out[i + 1];
    const donor = prev && prev.shot === s.shot && prev.t1 === s.t0 ? prev : next && next.shot === s.shot && next.t0 === s.t1 ? next : null;
    if (donor) Object.assign(s, { mode: donor.mode, cx: donor.cx, cam: donor.cam, reason: donor.reason });
  }
  const joined: FrameSpan[] = [];
  for (const s of out) {
    const last = joined[joined.length - 1];
    if (last && last.shot === s.shot && last.mode === s.mode && !!last.fixed === !!s.fixed && Math.abs(last.t1 - s.t0) < 1e-6 && (s.mode === "fit" || s.mode === "split" || (s.mode === "face" && !s.fixed) || Math.abs(last.cx - s.cx) < 0.04)) {
      last.t1 = s.t1;
      continue;
    }
    joined.push({ ...s });
  }
  return joined;
}

/**
 * The framing at a source time, with the previous one while they blend.
 * `facePath` (optional) keeps the face mode following the face between decisions.
 */
export function framingAt(spans: FrameSpan[], t: number, facePath?: (t: number) => number): FrameState | null {
  if (!spans.length) return null;
  let i = spans.findIndex((s) => t >= s.t0 && t < s.t1);
  if (i < 0) i = t < spans[0].t0 ? 0 : spans.length - 1;
  const s = spans[i];
  const cxOf = (x: FrameSpan) => (x.mode === "face" && !x.fixed && facePath ? facePath(t) : x.cx);
  const cur = { mode: s.mode, cx: cxOf(s), cam: s.cam };
  const prev = spans[i - 1];
  const since = t - s.t0;
  if (prev && prev.shot === s.shot && Math.abs(prev.t1 - s.t0) < 1e-6) {
    // same framing, new position: the camera glides (eased, ~1 s); different framing: the two cross-fade
    if (prev.mode === s.mode && since < GLIDE) {
      const k = since / GLIDE;
      const e = k * k * (3 - 2 * k);
      return { ...cur, cx: cxOf(prev) + (cur.cx - cxOf(prev)) * e, blend: 1 };
    }
    if (prev.mode !== s.mode && since < BLEND) {
      const k = since / BLEND;
      const e = k * k * (3 - 2 * k);
      return { ...cur, prev: { mode: prev.mode, cx: cxOf(prev), cam: prev.cam }, blend: e };
    }
  }
  return { ...cur, blend: 1 };
}

export const FRAME_LABEL: Record<FrameMode, string> = {
  face: "Rosto",
  subject: "Elemento principal",
  fit: "Quadro inteiro",
  split: "Tela dividida",
  wide: "Plano aberto",
};
