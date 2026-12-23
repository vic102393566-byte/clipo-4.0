import { drawBackground, type BackgroundId } from "./backgrounds";
import { calibrationFor, type Calibration } from "./calibration";
import { captionsOn } from "./editModes";
import { capHighlights, captionWords, emojiFor, isSmallWord, keyIndexes, layoutCaption, paginate, styleById, TONE_COLOR, type CaptionFont, type CaptionPage, type CaptionStyle } from "./captions";
import { faceBandFill, faceBandFit, placeCaption, type Band } from "./placement";
import { planEdit, shotAt, type Cue, type EditPlan, type Overlay } from "./director";
import { faceSizePath, faceYPath } from "./face";
import { translatedWords } from "./translate";
import { framingAt, planFraming, SPLIT_TOP, wideWidth, type CamBox, type FrameState } from "./framing";
import { trackBpm } from "./music";
import { eventsFor } from "./sfx";
import { buildTimeline, type Timeline } from "./timing";
import type { Clip, FilterId, Project } from "./types";

// One deterministic renderer shared by the live preview and the exporter.
// Given a source frame and a time, it paints the finished clip.

type Ctx2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;

export type SfxEvent = { t: number; kind: "transition" | "page" | "hook" | "keyword" };

export type Scene = {
  clip: Clip;
  timeline: Timeline;
  pages: CaptionPage[];
  cropX: (t: number) => number;
  fonts: Record<CaptionFont, string>;
  emphasis: number[]; // source times of strong words
  cuts: number[]; // output times where a jump cut happens
  sfx: SfxEvent[];
  plan: EditPlan | null; // the director's cut (virtual cameras, overlays, sound design)
  cues: Cue[]; // every sound effect, in output time
  faceY: (t: number) => number;
  faceH: (t: number) => number | null;
  /** smart framing per scene (face / main element / whole frame / split); null = classic crop */
  framing: ((t: number) => FrameState | null) | null;
  cal: Calibration; // category calibration (zoom ceiling, transitions, silences)
  /** the source's real picture (bars / blurred fill cut away), normalised; null = the whole frame */
  box: { x: number; y: number; w: number; h: number } | null;
  boxCanvas?: AnyCanvas; // the source frame cropped to the box
  scratch?: AnyCanvas; // tiny canvas used for the cheap blur
  blurSteps?: AnyCanvas[]; // progressive upscale of the blurred background (smooth, no blocks)
  noise?: AnyCanvas; // film grain tile
};

export const FILTERS: Record<FilterId, { label: string; css: string; swatch: string }> = {
  natural: { label: "Natural", css: "none", swatch: "linear-gradient(135deg,#8a7a6a,#c9b8a2)" },
  vibrante: { label: "Vibrante", css: "saturate(1.35) contrast(1.08)", swatch: "linear-gradient(135deg,#ff5b3a,#ffd447)" },
  quente: { label: "Quente", css: "sepia(0.18) saturate(1.2) hue-rotate(-8deg) brightness(1.03)", swatch: "linear-gradient(135deg,#ff8a3d,#ffcf8a)" },
  frio: { label: "Frio", css: "saturate(0.95) hue-rotate(12deg) brightness(1.02) contrast(1.05)", swatch: "linear-gradient(135deg,#3d8aff,#9fd8ff)" },
  cinema: { label: "Cinema", css: "contrast(1.15) saturate(0.82) brightness(0.95)", swatch: "linear-gradient(135deg,#1f3a40,#d9a066)" },
  pb: { label: "P&B", css: "grayscale(1) contrast(1.15)", swatch: "linear-gradient(135deg,#111,#eee)" },
  retro: { label: "Retrô", css: "sepia(0.45) saturate(1.3) contrast(0.95) brightness(1.05)", swatch: "linear-gradient(135deg,#a0522d,#f4d58d)" },
  drama: { label: "Drama", css: "contrast(1.3) saturate(1.2) brightness(0.9)", swatch: "linear-gradient(135deg,#200,#c33)" },
};

/**
 * When the hook title and the CTA show. Defaults keep them apart on short clips;
 * the creator can set the hook's time on screen and the CTA's start and length.
 */
export function overlayTimes(duration: number, e?: Pick<Clip["edits"], "hookDuration" | "cta">) {
  const hookEnd = e?.hookDuration ? Math.min(Math.max(0.8, e.hookDuration), Math.max(0.8, duration - 0.3)) : Math.min(3.2, Math.max(1.2, duration - 0.3));
  let ctaStart: number | null = duration >= 6.5 ? Math.max(hookEnd + 0.4, duration - 2.8) : null;
  if (e?.cta.start !== undefined && e.cta.start !== null) ctaStart = Math.min(Math.max(0, e.cta.start), Math.max(0, duration - 0.5));
  const ctaEnd = ctaStart === null ? null : e?.cta.duration ? Math.min(duration, ctaStart + Math.max(0.5, e.cta.duration)) : duration;
  return { hookEnd, ctaStart, ctaEnd };
}

import { outputSize } from "./quality";
import { intoBox } from "./contentBox";
export { outputSize };

export function buildScene(
  project: Pick<Project, "words" | "silences" | "retakes" | "fillers" | "settings" | "energy" | "faces" | "file" | "sceneCuts" | "saliency"> & Partial<Pick<Project, "captionTranslation" | "contentBox" | "subjects">>,
  clip: Clip,
  fullCropX: (t: number) => number,
  fonts: Record<CaptionFont, string>,
): Scene {
  // bars or a blurred fill around the real picture: framing works inside it, in its coordinates
  const box = clip.edits.borders !== "off" && project.contentBox ? project.contentBox : null;
  const inBox = box ? intoBox(box) : null;
  const faces = inBox
    ? project.faces
        .filter((f) => f.x >= box!.x && f.x <= box!.x + box!.w && f.y >= box!.y && f.y <= box!.y + box!.h)
        .map((f) => ({ ...f, x: inBox.x(f.x), y: inBox.y(f.y), w: inBox.w(f.w), h: inBox.h(f.h), x0: f.x0 === undefined ? undefined : inBox.x(f.x0), x1: f.x1 === undefined ? undefined : inBox.x(f.x1) }))
    : project.faces;
  const saliency = inBox
    ? (project.saliency ?? []).map((s) => ({ ...s, cols: s.cols.map((_, i) => s.cols[Math.min(s.cols.length - 1, Math.floor((box!.x + ((i + 0.5) / s.cols.length) * box!.w) * s.cols.length))] ?? 0) }))
    : (project.saliency ?? []);
  const subjects = inBox
    ? (project.subjects ?? []).map((s) => ({ ...s, boxes: s.boxes.filter((b) => b.x >= box!.x && b.x <= box!.x + box!.w).map((b) => ({ ...b, x: inBox.x(b.x), y: inBox.y(b.y), w: inBox.w(b.w), h: inBox.h(b.h) })) }))
    : (project.subjects ?? []);
  const cropX = inBox ? (t: number) => inBox.x(fullCropX(t)) : fullCropX;
  const timeline = buildTimeline(project, clip);
  const from = timeline.ranges[0].s;
  const to = timeline.ranges[timeline.ranges.length - 1].e;
  const extraHidden = project.settings.removeFillers ? new Set(project.fillers) : undefined;
  // translated captions (optional): same timing per sentence, text in the chosen language
  const tr = clip.edits.captionLanguage && project.captionTranslation?.language === clip.edits.captionLanguage ? project.captionTranslation : null;
  const words = (tr ? translatedWords(tr, from, to) : captionWords(project.words, from, to, clip.edits, extraHidden)).filter((w) => timeline.toOutput((w.s + w.e) / 2) !== null);
  const style = styleById(clip.edits.captionStyle);
  const pages = paginate(words, clip.edits.wordsPerPage || style.words, clip.edits.format === "16:9" ? 34 : 22);

  // emphasis: strong words, at most one every 1.4 s
  const emphasis: number[] = [];
  for (const w of words) {
    if (!w.key) continue;
    if (!emphasis.length || w.s - emphasis[emphasis.length - 1] > 1.4) emphasis.push(w.s);
  }
  const cuts = timeline.starts.slice(1);
  // emphasis (zooms, sounds) uses every strong word; the colored highlight stays rare
  capHighlights(pages);

  const sfx: SfxEvent[] = [{ t: 0.02, kind: "hook" }];
  for (const c of cuts) sfx.push({ t: c, kind: "transition" });
  for (const p of captionsOn(clip.edits) ? pages : []) {
    const o = timeline.toOutput(p.s);
    if (o !== null && o > 0.4) sfx.push({ t: o, kind: "page" });
  }
  let lastKey = -9;
  for (const t of emphasis) {
    const o = timeline.toOutput(t);
    if (o !== null && o - lastKey > 3) {
      sfx.push({ t: o, kind: "keyword" });
      lastKey = o;
    }
  }
  sfx.sort((a, b) => a.t - b.t);

  const e = clip.edits;
  const cal = calibrationFor(e.preset, project.settings.category);
  const hasFace = project.faces.some((f) => f.t >= clip.start - 1 && f.t <= clip.end + 1);
  const plan = e.multicam
    ? planEdit({
        timeline,
        words,
        pages,
        edits: e,
        energy: project.energy,
        hasFace: hasFace && e.reframe !== "center",
        wideOut: e.format === "16:9" || e.format === "1:1",
        bpm: e.music.url ? (e.music.bpm ?? null) : trackBpm(e.music.track),
        seed: e.seed ?? 7,
        sceneCuts: project.sceneCuts,
        zoomMax: cal.zoomMax,
        fxRate: cal.fxRate,
        // the measured rhythm applies while the creator keeps the category's pace; another pace is their call
        rhythm: e.pace === cal.pace ? cal.rhythm : undefined,
        punch: cal.punch,
        flash: e.flashes === false ? false : cal.flash,
        layered: cal.layered,
      })
    : null;
  const cues = plan ? plan.cues : eventsFor(e.sfx, sfx);

  // smart framing: only on the automatic crop of a filled frame (manual choices always win)
  let framing: Scene["framing"] = null;
  const srcAspect = project.file.width && project.file.height ? (project.file.width * (box?.w ?? 1)) / (project.file.height * (box?.h ?? 1)) : 0;
  if (e.smartFrame !== false && e.reframe === "auto" && e.layout === "fill" && srcAspect) {
    const out = outputSize(e.format, 1920);
    const spans = planFraming({
      faces,
      saliency,
      sceneCuts: project.sceneCuts ?? [],
      ranges: [{ s: from - 0.5, e: to + 0.5 }],
      srcAspect,
      outAspect: out.width / out.height,
      preferSplit: cal.preferSplit,
      subjects,
    });
    framing = (t: number) => framingAt(spans, t, cropX);
  }
  return { clip, timeline, pages, cropX, fonts, emphasis, cuts, sfx, plan, cues, faceY: faceYPath(faces, project.sceneCuts), faceH: faceSizePath(faces), framing, cal, box };
}

// ---------------------------------------------------------------- helpers

const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const easeOut = (t: number) => 1 - Math.pow(1 - clamp01(t), 3);
const easeBack = (t: number) => {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};
const hash = (n: number) => {
  const x = Math.sin(n * 12.9898) * 43758.5453;
  return x - Math.floor(x);
};

function pageAt(pages: CaptionPage[], t: number) {
  let lo = 0;
  let hi = pages.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (pages[mid].s <= t) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (idx < 0) return { page: null, idx: -1 };
  const p = pages[idx];
  const next = pages[idx + 1];
  const holdUntil = next ? Math.min(next.s, p.e + 0.6) : p.e + 0.6;
  return t <= holdUntil ? { page: p, idx } : { page: null, idx };
}

function roundRect(ctx: Ctx2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, h / 2, w / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function newCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== "undefined") return new OffscreenCanvas(w, h);
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return c;
}

/** Largest automatic stretch of source pixels on a 1920 px long side (beyond it the picture turns soft/blocky). */
const MAX_UPSCALE = 2.5;

/**
 * Ceiling for the automatic zoom, from the source pixels the crop has at zoom 1. Measured on a
 * fixed 1920 px reference, so the preview and every export resolution zoom the same way.
 * 1080p 16:9 → 9:16 ≈ 1.4×; 4K source ≈ 2.8×; never below the usual 1.25× punch-in.
 */
export function zoomCeiling(srcW: number, srcH: number, W: number, H: number) {
  if (!srcW || !srcH || !W || !H) return Infinity;
  const native = Math.min(srcH, (srcW * H) / W) * (Math.max(W, H) / H);
  return Math.max(1.25, (MAX_UPSCALE * native) / 1920);
}

function drawSource(ctx: Ctx2D, src: CanvasImageSource, srcW: number, srcH: number, dx: number, dy: number, dw: number, dh: number, cx: number, zoom: number, cy = 0.5) {
  const aspect = dw / dh;
  let ch = srcH / zoom;
  let cw = ch * aspect;
  if (cw > srcW / zoom) {
    cw = srcW / zoom;
    ch = cw / aspect;
  }
  const sx = Math.min(srcW - cw, Math.max(0, cx * srcW - cw / 2));
  const sy = Math.min(srcH - ch, Math.max(0, cy * srcH - ch / 2));
  ctx.drawImage(src, sx, sy, cw, ch, dx, dy, dw, dh);
}

/** Whole picture over a blurred copy of itself (no content lost). */
function drawFit(ctx: Ctx2D, scene: Scene, src: CanvasImageSource, srcW: number, srcH: number, W: number, H: number, zoom: number) {
  drawBlurred(ctx, scene, src, srcW, srcH, 0, 0, W, H);
  // a band on vertical frames, pillars on wide ones
  const fit = Math.min(W / srcW, (H * (H > W ? 0.62 : 1)) / srcH);
  const w2 = srcW * fit;
  const fh = srcH * fit;
  drawSource(ctx, src, srcW, srcH, (W - w2) / 2, (H - fh) / 2 - (H > W ? H * 0.04 : 0), w2, fh, 0.5, Math.min(1.08, zoom));
}

/** Gameplay with a webcam: the webcam fills the top band, the game the rest. */
function drawSplitCam(ctx: Ctx2D, src: CanvasImageSource, srcW: number, srcH: number, W: number, H: number, cam: CamBox, gameX: number) {
  const topH = Math.round(H * SPLIT_TOP);
  // webcam: crop around the box with the band's aspect, never outside the picture
  const aspect = W / topH;
  let ch = cam.h * srcH;
  let cw = ch * aspect;
  if (cw > srcW) {
    cw = srcW;
    ch = cw / aspect;
  }
  const cx = (cam.x + cam.w / 2) * srcW;
  const cy = (cam.y + cam.h / 2) * srcH;
  const sx = Math.min(srcW - cw, Math.max(0, cx - cw / 2));
  const sy = Math.min(srcH - ch, Math.max(0, cy - ch / 2));
  ctx.drawImage(src, sx, sy, cw, ch, 0, 0, W, topH);
  drawSource(ctx, src, srcW, srcH, 0, topH, W, H - topH, gameX, 1, 0.5);
  ctx.fillStyle = "rgba(0,0,0,0.85)";
  ctx.fillRect(0, topH - 2, W, 4);
}

function drawBlurred(ctx: Ctx2D, scene: Scene, src: CanvasImageSource, srcW: number, srcH: number, x: number, y: number, w: number, h: number, cx = 0.5) {
  // a soft background: the picture reduced to ~1/24, then enlarged in ×2 steps (each one smoothed), so the
  // result is a smooth blur at any output size — one big ×30 stretch showed blocks. Same steps in the
  // preview and in the export (sizes relative to the output), so both look the same.
  // fixed tiny size per aspect (not per output size): the preview and the export blur exactly alike
  const tw = w >= h ? 48 : 27;
  const th = w >= h ? 27 : 48;
  const tiny = (scene.scratch ??= newCanvas(tw, th));
  if (tiny.width !== tw || tiny.height !== th) {
    tiny.width = tw;
    tiny.height = th;
    scene.blurSteps = [];
  }
  const tctx = tiny.getContext("2d") as Ctx2D;
  tctx.imageSmoothingEnabled = true;
  tctx.imageSmoothingQuality = "high";
  drawSource(tctx, src, srcW, srcH, 0, 0, tw, th, cx, 1);
  const steps = (scene.blurSteps ??= []);
  let cur: AnyCanvas = tiny;
  let k = 0;
  while (cur.width * 2 <= 240) {
    const nw = cur.width * 2;
    const nh = cur.height * 2;
    let next = steps[k];
    if (!next || next.width !== nw || next.height !== nh) next = steps[k] = newCanvas(nw, nh);
    const nctx = next.getContext("2d") as Ctx2D;
    nctx.imageSmoothingEnabled = true;
    nctx.imageSmoothingQuality = "high";
    nctx.clearRect(0, 0, nw, nh);
    nctx.drawImage(cur as CanvasImageSource, 0, 0, nw, nh);
    cur = next;
    k++;
  }
  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(cur as CanvasImageSource, x, y, w, h);
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(x, y, w, h);
  ctx.restore();
}

/** Where the "wide" window lands on a vertical output: a square-ish window of the source, full width. */
export function wideBand(W: number, H: number, srcW: number, srcH: number) {
  const ww = wideWidth(srcW / srcH);
  const winW = ww * srcW;
  const dh = Math.min(H * 0.8, (W * srcH) / winW);
  const dw = (winW * dh) / srcH;
  return { ww, dw, dh, dx: (W - dw) / 2, dy: (H - dh) / 2 - H * 0.04 };
}

/** Safe framing: a wider window around the content over a soft copy of the picture. */
function drawWide(ctx: Ctx2D, scene: Scene, src: CanvasImageSource, srcW: number, srcH: number, W: number, H: number, cx: number, zoom: number) {
  drawBlurred(ctx, scene, src, srcW, srcH, 0, 0, W, H, cx);
  const b = wideBand(W, H, srcW, srcH);
  drawSource(ctx, src, srcW, srcH, b.dx, b.dy, b.dw, b.dh, cx, Math.min(1.06, zoom));
}

/** Where we are inside the current jump-cut segment (output time). */
function segmentAt(tl: Timeline, tOut: number) {
  let i = tl.starts.length - 1;
  while (i > 0 && tl.starts[i] > tOut) i--;
  const len = tl.ranges[i].e - tl.ranges[i].s;
  return { i, local: tOut - tl.starts[i], len };
}

/** Clean: 1.0 / 1.12 (at full strength) alternating at every jump cut; the quality ceiling still applies on top. */
export const cutZoom = (segment: number, strength: number) => (segment % 2 ? 1 + 0.04 + 0.08 * clamp01(strength) : 1);

function cameraZoom(scene: Scene, tSrc: number, tOut: number, pageIdx: number) {
  const e = scene.clip.edits;
  const k = clamp01(e.zoomStrength ?? 0.6);
  const seg = segmentAt(scene.timeline, tOut);
  const push = 1 + (0.03 + 0.07 * k) * clamp01(seg.local / Math.max(1.5, seg.len));
  let bump = 0;
  for (let i = scene.emphasis.length - 1; i >= 0; i--) {
    const d = tSrc - scene.emphasis[i];
    if (d < 0) continue;
    if (d < 1.2) bump = (0.06 + 0.12 * k) * Math.min(1, d / 0.1) * Math.exp(-Math.max(0, d - 0.1) / 0.45);
    break;
  }
  switch (e.zoomMode) {
    case "off":
      return 1;
    case "push":
      return push;
    case "emphasis":
      return 1 + bump;
    case "mix":
      return push * (1 + bump);
    case "cut":
      // Clean: 1.0 / 1.12 alternating at every jump cut, so the cut reads as a camera change (capped by quality below)
      return cutZoom(seg.i, k);
    default: {
      if (pageIdx < 0) return 1;
      const hi = 1 + 0.05 + 0.1 * k;
      const target = pageIdx % 2 ? hi : 1;
      const prev = pageIdx % 2 ? 1 : hi;
      const startedAt = scene.pages[pageIdx].s;
      return prev + (target - prev) * easeOut((tSrc - startedAt) / 0.16);
    }
  }
}

function transitionState(scene: Scene, tOut: number) {
  if (scene.plan) {
    const { shot, index } = shotAt(scene.plan, tOut);
    if (!shot || shot.enter === "none" || shot.t0 <= 0) return null;
    const win = shot.enter === "fade" ? 0.14 : shot.enter === "glitch" ? 0.16 : 0.2;
    const d = tOut - shot.t0;
    return d >= 0 && d < win ? { kind: shot.enter, p: d / win, i: index } : null;
  }
  const kind = scene.clip.edits.transition;
  if (kind === "none") return null;
  const win = kind === "fade" ? 0.14 : kind === "glitch" ? 0.16 : 0.2;
  for (let i = scene.cuts.length - 1; i >= 0; i--) {
    const d = tOut - scene.cuts[i];
    if (d < 0) continue;
    if (d < win) return { kind, p: d / win, i };
    break;
  }
  return null;
}

// ---------------------------------------------------------------- frame

export function drawFrame(ctx: Ctx2D, W: number, H: number, src: CanvasImageSource | null, srcW: number, srcH: number, tSrc: number, scene: Scene) {
  const { clip, timeline, pages } = scene;
  const e = clip.edits;
  const tOut = timeline.toOutput(tSrc) ?? 0;
  const { page, idx } = pageAt(pages, tSrc);

  ctx.save();
  ctx.fillStyle = "#0b0908";
  ctx.fillRect(0, 0, W, H);

  // the picture without the original's bars / blurred fill (a 1:1 pixel copy, no quality loss)
  if (src && srcW && srcH && scene.box) {
    const b = scene.box;
    const bw = Math.max(2, Math.round(b.w * srcW));
    const bh = Math.max(2, Math.round(b.h * srcH));
    let c = scene.boxCanvas;
    if (!c || c.width !== bw || c.height !== bh) {
      c = typeof OffscreenCanvas !== "undefined" ? new OffscreenCanvas(bw, bh) : Object.assign(document.createElement("canvas"), { width: bw, height: bh });
      scene.boxCanvas = c;
    }
    const bctx = c.getContext("2d") as Ctx2D | null;
    if (bctx) {
      bctx.drawImage(src, Math.round(b.x * srcW), Math.round(b.y * srcH), bw, bh, 0, 0, bw, bh);
      src = c as CanvasImageSource;
      srcW = bw;
      srcH = bh;
    }
  }

  const tr = transitionState(scene, tOut);
  const cam = scene.plan ? planCamera(scene, tOut, tSrc, H > W) : null;
  // the category's ceiling (e.g. 1.12x edutainment, none for talk shows) applies to every camera mode
  let zoom = Math.min(cam ? cam.zoom : cameraZoom(scene, tSrc, tOut, idx), Math.max(1, scene.cal.zoomMax), zoomCeiling(srcW, srcH, W, H));
  // manual framing: the creator's own zoom on top
  if (e.reframe === "manual") zoom *= Math.min(2, Math.max(1, e.manualZoom ?? 1));
  let offsetX = cam ? cam.shakeX * W : 0;
  const offsetY = cam ? cam.shakeY * H : 0;
  let blur = 0;
  if (tr?.kind === "zoom") {
    zoom *= 1 + 0.22 * (1 - easeOut(tr.p));
    blur = 6 * (1 - tr.p);
  } else if (tr?.kind === "radial") {
    // Dynamic: the new shot lands slightly closer and settles (the streaks are drawn below)
    zoom *= 1 + 0.12 * (1 - tr.p);
  } else if (tr?.kind === "whip") {
    offsetX = W * 0.32 * Math.pow(1 - tr.p, 2) * (tr.i % 2 ? -1 : 1);
    blur = 8 * (1 - tr.p);
  }
  const fr = scene.framing ? scene.framing(tSrc) : null;
  // natural framing: never so close that the head or the chin leaves the picture (a face needs ~2× its
  // height of room); the creator's manual zoom is theirs
  const faceHNow = e.reframe === "auto" && src ? scene.faceH(tSrc) : null;
  if (faceHNow !== null && (!fr || fr.mode === "face")) zoom = Math.min(zoom, Math.max(1, 1 / (faceHNow * 2)));
  const faceX = e.reframe === "manual" ? e.manualX : e.reframe === "auto" ? (fr && (fr.mode === "face" || fr.mode === "subject") ? fr.cx : scene.cropX(tSrc)) : 0.5;
  let cx = faceX;
  let cy = e.reframe === "manual" ? Math.min(1, Math.max(0, e.manualY ?? 0.46)) : 0.46;
  let cwFrac = 1;
  let chFrac = 1;
  if (src && srcW && srcH) {
    // size of the crop, to place the face where each framing wants it
    const aspect = W / H;
    let ch = srcH / zoom;
    let cw = ch * aspect;
    if (cw > srcW / zoom) {
      cw = srcW / zoom;
      ch = cw / aspect;
    }
    cwFrac = cw / srcW;
    chFrac = ch / srcH;
    if (cam) cx = faceX - cam.dx * cwFrac;
    if (e.reframe === "auto" && zoom > 1.02 && faceHNow !== null) {
      // eyes around the upper third, with room above the head and below the chin
      const fy = scene.faceY(tSrc);
      cy = fy + 0.08 * chFrac;
      const top = fy - faceHNow / 2 - 0.12 * chFrac + chFrac / 2;
      const bottom = fy + faceHNow / 2 + 0.06 * chFrac - chFrac / 2;
      cy = Math.max(bottom, Math.min(top, cy));
    }
  }

  if (src && srcW && srcH) {
    const css = FILTERS[e.filter]?.css ?? "none";
    const f = [css !== "none" ? css : "", blur > 0.3 ? `blur(${blur.toFixed(1)}px)` : ""].filter(Boolean).join(" ");
    if ("filter" in ctx) ctx.filter = f || "none";
    ctx.save();
    ctx.translate(offsetX, offsetY);
    if (fr && e.layout === "fill") {
      // one framing, or two cross-fading inside the same scene
      const paint = (s: { mode: string; cx: number; cam?: CamBox }, current: boolean) => {
        if (s.mode === "fit") drawFit(ctx, scene, src, srcW, srcH, W, H, zoom);
        else if (s.mode === "wide" && H > W) drawWide(ctx, scene, src, srcW, srcH, W, H, s.cx, zoom);
        else if (s.mode === "split" && s.cam && H > W) drawSplitCam(ctx, src, srcW, srcH, W, H, s.cam, s.cx);
        else drawSource(ctx, src, srcW, srcH, 0, 0, W, H, current ? cx : s.cx, zoom, cy);
      };
      if (fr.prev && fr.blend < 1) {
        paint(fr.prev, false);
        ctx.globalAlpha = fr.blend;
        paint(fr, true);
        ctx.globalAlpha = 1;
      } else paint(fr, true);
    } else if (e.layout === "blur") {
      drawFit(ctx, scene, src, srcW, srcH, W, H, zoom);
    } else if (e.layout === "split" && H > W) {
      drawSource(ctx, src, srcW, srcH, 0, 0, W, H / 2, cx, zoom, 0.45);
      const bg = (e.background ?? "blur") as BackgroundId;
      if (bg === "blur") drawBlurred(ctx, scene, src, srcW, srcH, 0, H / 2, W, H / 2);
      else drawBackground(ctx, bg, 0, H / 2, W, H / 2, tOut);
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      ctx.fillRect(0, H / 2 - 2, W, 4);
    } else {
      drawSource(ctx, src, srcW, srcH, 0, 0, W, H, cx, zoom, cy);
    }
    // radial zoom blur: the average of a few scaled copies, strongest on the first frame after the cut, gone in ~6 frames;
    // only over a plain full-frame picture (other layouts keep the plain zoom)
    if (tr?.kind === "radial" && (e.layout === "fill" ? !fr || fr.mode === "face" || fr.mode === "subject" : false)) {
      const strength = Math.pow(1 - tr.p, 2) * 0.22;
      const n = 6;
      for (let i = 1; i <= n && strength > 0.004; i++) {
        ctx.globalAlpha = 1 / (i + 1);
        drawSource(ctx, src, srcW, srcH, 0, 0, W, H, cx, zoom * (1 + (strength * i) / n), cy);
      }
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    if ("filter" in ctx) ctx.filter = "none";
  }

  // transition overlays (flashes can be turned off: accessibility)
  const flashes = e.flashes !== false;
  if (tr?.kind === "flash" && !flashes) {
    // without flashes the cut stays a dry cut
  } else if (tr?.kind === "flash") {
    ctx.fillStyle = `rgba(255,255,255,${(0.85 * Math.pow(1 - tr.p, 2)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  } else if (tr?.kind === "fade") {
    ctx.fillStyle = `rgba(0,0,0,${(0.9 * (1 - tr.p)).toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  } else if (tr?.kind === "glitch") {
    drawGlitch(ctx, W, H, tr.p, tOut);
  }

  if (e.vignette) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.35, W / 2, H / 2, Math.max(W, H) * 0.75);
    g.addColorStop(0, "rgba(0,0,0,0)");
    g.addColorStop(1, "rgba(0,0,0,0.55)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  if (e.grain) drawGrain(ctx, W, H, scene, tOut);

  const base = Math.min(W, H);
  const active = scene.plan ? scene.plan.overlays.filter((o) => tOut >= o.t0 && tOut <= o.t1) : [];
  const card = active.find((o) => o.kind === "emphasis");
  for (const o of active) {
    if (o.kind === "flash" && flashes) {
      const p = (tOut - o.t0) / (o.t1 - o.t0);
      ctx.fillStyle = `rgba(255,255,255,${(0.75 * (1 - p)).toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
  }
  // where the face is on the output frame (emojis sit next to it)
  const faceOutX = clamp01((faceX - (cx - cwFrac / 2)) / Math.max(0.01, cwFrac));
  const showCaptions = captionsOn(e);
  if (card && !card.layered) drawEmphasis(ctx, W, H, base, card, tOut, scene);
  else if (page && showCaptions) {
    // where the face sits on the output frame during this caption block (one position per block: no jitter)
    let face: Band | null = null;
    const tMid = (page.s + page.e) / 2;
    const fh = e.reframe === "auto" && src ? scene.faceH(tMid) : null;
    if (fh !== null && src) {
      const fy = scene.faceY(tMid);
      // the framing actually on screen (smart framing may show the whole picture or a split)
      const shown = fr?.mode === "fit" ? "blur" : fr?.mode === "split" ? "split" : fr?.mode === "wide" ? "wide" : e.layout;
      if (shown === "fill") face = faceBandFill(fy, fh, cy, chFrac);
      else if (shown === "wide" && H > W) {
        const b = wideBand(W, H, srcW, srcH);
        face = faceBandFit(fy, fh, b.dy / H, b.dh / H);
      } else if (shown === "blur" && H > W) {
        const fit = Math.min(W / srcW, (H * 0.62) / srcH);
        const bandH = (srcH * fit) / H;
        face = faceBandFit(fy, fh, (1 - bandH) / 2 - 0.04, bandH);
      }
    }
    // automatic webcam split: the caption sits on the seam, off the face and off most of the content
    // (react references: caption at ~42% of the height, exactly where the split lands)
    const seam = fr?.mode === "split" && H > W ? SPLIT_TOP : undefined;
    drawCaption(ctx, W, H, base, page, tSrc, scene, face, seam);
  }
  // two-layer captions: the peak word over the running caption
  if (card?.layered && showCaptions) drawPeakWord(ctx, W, H, base, card, tOut, scene);
  for (const o of active) {
    if (o.kind === "badge") drawBadge(ctx, W, H, base, o, tOut, scene);
    else if (o.kind === "emoji") drawEmoji(ctx, W, H, base, o, tOut, faceOutX);
  }
  const ov = overlayTimes(timeline.duration, e);
  if (e.showHookTitle && e.hookTitle && tOut < ov.hookEnd) {
    // moved and resized by the creator around its default spot
    const ax = W / 2;
    const ay = H * 0.2;
    const s = Math.min(2, Math.max(0.5, e.hookScale ?? 1));
    ctx.save();
    ctx.translate(ax + (e.hookX ?? 0) * W, ay + (e.hookY ?? 0) * H);
    ctx.scale(s, s);
    ctx.translate(-ax, -ay);
    drawHookTitle(ctx, W, H, base, e.hookTitle, tOut, scene, ov.hookEnd);
    ctx.restore();
  }
  if (e.cta.enabled && e.cta.text && ov.ctaStart !== null && ov.ctaEnd !== null && tOut > ov.ctaStart && tOut <= ov.ctaEnd + 1e-3) drawCta(ctx, W, H, base, e.cta.text, tOut - ov.ctaStart, scene, e.cta.style);
  if (e.progressBar) {
    const h = Math.max(5, Math.round(H * 0.0045));
    ctx.fillStyle = "rgba(255,255,255,0.22)";
    ctx.fillRect(0, H - h, W, h);
    ctx.fillStyle = "#FF5B3A";
    ctx.fillRect(0, H - h, (W * tOut) / Math.max(0.1, timeline.duration), h);
  }
  ctx.restore();
}

function drawGlitch(ctx: Ctx2D, W: number, H: number, p: number, t: number) {
  const canvas = ctx.canvas as AnyCanvas;
  const strength = 1 - p;
  for (let i = 0; i < 7; i++) {
    const y = Math.floor(hash(t * 31 + i) * H);
    const h = Math.floor((0.02 + hash(i * 7 + t) * 0.07) * H);
    const dx = (hash(t * 13 + i * 3) - 0.5) * W * 0.12 * strength;
    try {
      ctx.drawImage(canvas, 0, y, W, h, dx, y, W, h);
    } catch {}
  }
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  ctx.fillStyle = `rgba(255,0,80,${0.18 * strength})`;
  ctx.fillRect(-W * 0.01, 0, W, H);
  ctx.fillStyle = `rgba(0,240,255,${0.14 * strength})`;
  ctx.fillRect(W * 0.01, 0, W, H);
  ctx.restore();
}

function drawGrain(ctx: Ctx2D, W: number, H: number, scene: Scene, t: number) {
  if (!scene.noise) {
    const n = newCanvas(160, 160);
    const nctx = n.getContext("2d") as Ctx2D;
    const img = nctx.createImageData(160, 160);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = Math.floor(hash(i * 0.37) * 255);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 34;
    }
    nctx.putImageData(img, 0, 0);
    scene.noise = n;
  }
  const ox = Math.floor(hash(Math.floor(t * 24)) * 160);
  const oy = Math.floor(hash(Math.floor(t * 24) + 9) * 160);
  ctx.save();
  ctx.globalCompositeOperation = "overlay";
  for (let x = -ox; x < W; x += 160) for (let y = -oy; y < H; y += 160) ctx.drawImage(scene.noise, x, y);
  ctx.restore();
}

// ---------------------------------------------------------------- director

function planCamera(scene: Scene, tOut: number, tSrc: number, vertical: boolean) {
  const e = scene.clip.edits;
  const { shot } = shotAt(scene.plan!, tOut);
  const local = tOut - shot.t0;
  let zoom = shot.zoom;
  // the source itself is a wide shot (small face): never show the empty stage
  const fh = e.reframe === "auto" ? scene.faceH(tSrc) : null;
  if (fh !== null && fh < 0.14) zoom = Math.max(zoom, Math.min(vertical ? 2.2 : 1.8, 1 + (0.14 - fh) * 9));
  // calm pace: the camera breathes inside long shots
  if (e.pace === "calmo") zoom *= 1 + 0.035 * clamp01(local / Math.max(2, shot.t1 - shot.t0));
  // punch-in: a short overshoot sells the hit
  let shakeX = 0;
  let shakeY = 0;
  if (shot.punch && local < 0.22) {
    zoom *= 1 + 0.05 * (1 - easeOut(local / 0.22));
    if (e.pace !== "calmo") {
      const k = 1 - local / 0.22;
      shakeX = (hash(tOut * 91) - 0.5) * 0.016 * k;
      shakeY = (hash(tOut * 57) - 0.5) * 0.012 * k;
    }
  }
  return { zoom, dx: shot.dx, shakeX, shakeY };
}

function accentOf(scene: Scene) {
  const st = styleById(scene.clip.edits.captionStyle);
  return st.keyword ?? (st.active.kind === "color" || st.active.kind === "box" || st.active.kind === "marker" ? st.active.color : "#FFD447");
}

function fitFont(ctx: Ctx2D, text: string, weightFamily: (s: number) => string, size: number, maxW: number) {
  let s = size;
  ctx.font = weightFamily(s);
  while (s > 10 && ctx.measureText(text).width > maxW) {
    s *= 0.92;
    ctx.font = weightFamily(s);
  }
  return s;
}

/** DOAC-style kinetic phrase: small words around one huge word. */
function drawEmphasis(ctx: Ctx2D, W: number, H: number, base: number, o: Extract<Overlay, { kind: "emphasis" }>, t: number, scene: Scene) {
  const local = t - o.t0;
  const out = o.t1 - t;
  const alpha = Math.min(1, local / 0.08, out / 0.15);
  if (alpha <= 0) return;
  const accent = o.money ? "#5FE08A" : accentOf(scene);
  const big = (s: number) => `400 ${Math.round(s)}px ${scene.fonts.anton || "sans-serif"}`;
  const small = (s: number) => `800 ${Math.round(s)}px ${scene.fonts.montserrat || "sans-serif"}`;
  const maxW = W * (W > H ? 0.62 : 0.84);
  ctx.save();
  ctx.globalAlpha = alpha * 0.32;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, W, H);
  ctx.globalAlpha = alpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const rows = o.lines.map((l) => {
    const text = l.text.toLocaleUpperCase("pt-BR");
    const size = l.big ? fitFont(ctx, text, big, base * (W > H ? 0.2 : 0.24), maxW) : fitFont(ctx, text, small, base * 0.07, maxW);
    return { ...l, text, size };
  });
  const gap = base * 0.012;
  const total = rows.reduce((s, r) => s + r.size * (r.big ? 0.98 : 1.15) + gap, -gap);
  let y = scene.clip.edits.captionY * H - total / 2;
  rows.forEach((r, i) => {
    const h = r.size * (r.big ? 0.98 : 1.15);
    const cyRow = y + h / 2;
    ctx.save();
    const look = r.big ? typeLook(scene, o) : null;
    if (look) {
      drawTypeWord(ctx, r.text, W / 2, cyRow, r.size, local, look, scene);
    } else if (r.big) {
      const p = easeBack(local / 0.22);
      const sc = 1.55 - 0.55 * p;
      ctx.translate(W / 2, cyRow);
      ctx.rotate(((-3 + 3 * clamp01(local / 0.3)) * Math.PI) / 180);
      ctx.scale(sc, sc);
      ctx.font = big(r.size);
      ctx.lineJoin = "round";
      ctx.lineWidth = r.size * 0.08;
      ctx.strokeStyle = "rgba(0,0,0,0.85)";
      ctx.strokeText(r.text, 0, 0);
      ctx.fillStyle = accent;
      ctx.fillText(r.text, 0, 0);
    } else {
      const slide = (1 - easeOut((local - i * 0.05) / 0.2)) * base * 0.05 * (i === 0 ? -1 : 1);
      ctx.font = small(r.size);
      ctx.lineJoin = "round";
      ctx.lineWidth = r.size * 0.16;
      ctx.strokeStyle = "rgba(0,0,0,0.8)";
      ctx.strokeText(r.text, W / 2, cyRow + slide);
      ctx.fillStyle = "#ffffff";
      ctx.fillText(r.text, W / 2, cyRow + slide);
    }
    ctx.restore();
    y += h + gap;
  });
  ctx.restore();
}

/** Dynamic's typographic looks for the big word: in negative (difference blend) or with an echo; alternated in "mix". */
export function typeLook(scene: Scene, o: { t0: number }): "negative" | "echo" | null {
  const look = styleById(scene.clip.edits.captionStyle).emphasisLook;
  if (!look) return null;
  if (look !== "mix") return look;
  // deterministic alternation: the same clip always gets the same sequence
  return Math.round(o.t0 * 10) % 2 ? "echo" : "negative";
}

/** Canvas 2D supports "difference" in every current browser; anywhere it does not, the word is plain white. */
function drawTypeWord(ctx: Ctx2D, text: string, x: number, y: number, size: number, local: number, look: "negative" | "echo", scene: Scene) {
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  if (look === "negative") {
    // enters big, settles with a small bounce, straightens up and comes out of a blur (~0.3 s)
    const p = easeOut(local / 0.22);
    const sc = 1.35 - 0.35 * p - 0.06 * Math.sin(Math.PI * clamp01(local / 0.3));
    ctx.translate(x, y);
    ctx.rotate((-4 * (1 - p) * Math.PI) / 180);
    ctx.scale(sc, sc);
    const blur = 12 * (size / 190) * (1 - easeOut(local / 0.2));
    if (blur > 0.4 && "filter" in ctx) ctx.filter = `blur(${blur.toFixed(1)}px)`;
    ctx.font = `400 ${Math.round(size)}px ${scene.fonts.anton || "sans-serif"}`;
    ctx.globalCompositeOperation = "difference";
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, 0, 0);
    ctx.globalCompositeOperation = "source-over";
    return;
  }
  // echo: a lighter word with fading copies above and below
  const p = easeOut(local / 0.25);
  ctx.translate(x, y);
  ctx.font = `500 ${Math.round(size * 0.9)}px ${scene.fonts.oswald || "sans-serif"}`;
  const step = size * 0.95 * (0.6 + 0.4 * p);
  const base = ctx.globalAlpha;
  for (const k of [-2, -1, 1, 2]) {
    ctx.globalAlpha = base * 0.22 * (Math.abs(k) === 1 ? 1 : 0.5) * p;
    ctx.fillStyle = "#ffffff";
    ctx.fillText(text, 0, k * step);
  }
  ctx.globalAlpha = base;
  ctx.shadowColor = "rgba(0,0,0,.45)";
  ctx.shadowBlur = size * 0.12;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, 0, 0);
}

/**
 * Second caption layer: the peak word, giant and colored, above the small caption
 * (never over it: it sits a block higher, or lower if the caption is high on the frame).
 */
function drawPeakWord(ctx: Ctx2D, W: number, H: number, base: number, o: Extract<Overlay, { kind: "emphasis" }>, t: number, scene: Scene) {
  const local = t - o.t0;
  const alpha = Math.min(1, local / 0.06, (o.t1 - t) / 0.12);
  if (alpha <= 0) return;
  const text = o.lines[0].text.toLocaleUpperCase("pt-BR");
  const big = (s: number) => `400 ${Math.round(s)}px ${scene.fonts.anton || "sans-serif"}`;
  const size = fitFont(ctx, text, big, base * (W > H ? 0.16 : 0.2), W * (W > H ? 0.55 : 0.8));
  const capY = scene.clip.edits.captionY;
  const y = (capY > 0.45 ? capY * H - base * 0.2 - size * 0.5 : capY * H + base * 0.2 + size * 0.5);
  const look = typeLook(scene, o);
  if (look) {
    ctx.save();
    ctx.globalAlpha = alpha;
    drawTypeWord(ctx, text, W / 2, y, size, local, look, scene);
    ctx.restore();
    return;
  }
  const p = easeBack(local / 0.2);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(W / 2, y);
  ctx.rotate((-4 * Math.PI) / 180);
  ctx.scale(1.6 - 0.6 * p, 1.6 - 0.6 * p);
  ctx.font = big(size);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.1;
  ctx.strokeStyle = "rgba(0,0,0,0.9)";
  ctx.strokeText(text, 0, 0);
  ctx.fillStyle = o.money ? "#5FE08A" : accentOf(scene);
  ctx.fillText(text, 0, 0);
  ctx.restore();
}

/** List number, MKBHD-style: a round badge that pops in. */
function drawBadge(ctx: Ctx2D, W: number, H: number, base: number, o: Extract<Overlay, { kind: "badge" }>, t: number, scene: Scene) {
  const local = t - o.t0;
  const out = o.t1 - t;
  const p = easeBack(local / 0.25);
  const alpha = Math.min(1, out / 0.2);
  const r = base * 0.085;
  const x = W * 0.16;
  const y = H * (W > H ? 0.2 : 0.16);
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.scale(Math.max(0.01, p), Math.max(0.01, p));
  ctx.shadowColor = "rgba(0,0,0,0.45)";
  ctx.shadowBlur = r * 0.5;
  ctx.fillStyle = accentOf(scene);
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  ctx.lineWidth = r * 0.12;
  ctx.strokeStyle = "#ffffff";
  ctx.stroke();
  ctx.fillStyle = "#120d07";
  ctx.font = `400 ${Math.round(r * 1.25)}px ${scene.fonts.anton || "sans-serif"}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(`#${o.text}`, 0, r * 0.06);
  ctx.restore();
}

function drawEmoji(ctx: Ctx2D, W: number, H: number, base: number, o: Extract<Overlay, { kind: "emoji" }>, t: number, faceOutX: number) {
  const local = t - o.t0;
  const out = o.t1 - t;
  const p = easeBack(local / 0.28);
  const alpha = Math.min(1, out / 0.2);
  const size = base * 0.15;
  const x = Math.min(W * 0.85, Math.max(W * 0.15, faceOutX * W + o.side * W * 0.24));
  const y = H * 0.3 - local * base * 0.02;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.rotate(Math.sin(local * 9) * 0.12 * (1 - clamp01(local / 0.8)) + o.side * 0.12);
  ctx.scale(Math.max(0.01, p), Math.max(0.01, p));
  ctx.font = `${Math.round(size)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0,0,0,0.35)";
  ctx.shadowBlur = size * 0.2;
  ctx.fillText(o.char, 0, 0);
  ctx.restore();
}

// ---------------------------------------------------------------- captions

function fontFor(style: CaptionStyle, scene: Scene, size: number) {
  return `${style.italic ? "italic " : ""}${style.weight} ${Math.round(size)}px ${scene.fonts[style.font] || "sans-serif"}`;
}

function setSpacing(ctx: Ctx2D, px: number) {
  if ("letterSpacing" in ctx) (ctx as unknown as { letterSpacing: string }).letterSpacing = `${px.toFixed(1)}px`;
}

/** The caption style with the creator's font and colours on top. */
export function customStyle(style: CaptionStyle, c: Clip["edits"]["captionCustom"]): CaptionStyle {
  if (!c) return style;
  return {
    ...style,
    font: c.font ?? style.font,
    color: c.color ?? style.color,
    stroke: style.stroke && c.strokeColor ? { ...style.stroke, color: c.strokeColor } : style.stroke,
    active: c.activeColor ? { ...style.active, color: c.activeColor } : style.active,
    keyword: c.activeColor ?? style.keyword,
  };
}

function drawCaption(ctx: Ctx2D, W: number, H: number, base: number, page: CaptionPage, t: number, scene: Scene, face: Band | null = null, seam?: number) {
  const e = scene.clip.edits;
  const style = customStyle(styleById(e.captionStyle), e.captionCustom);
  const styleSize = style.size * base * e.captionScale * (W > H ? 0.8 : 1);
  const upper = style.uppercase && e.uppercase;
  ctx.save();
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";

  // elegant styles highlight few words (the first key word of the block), others every key word
  const limited = style.keyFont !== undefined || style.maxKeys !== undefined;
  const keys = limited && e.keywordHighlight ? keyIndexes(page.words, style.maxKeys) : null;
  const words = page.words.map((w, i) => {
    const key = keys ? keys.has(i) : Boolean(w.key);
    return { ...w, key, label: upper ? w.text.toLocaleUpperCase("pt-BR") : w.text, big: key && Boolean(style.keyFont), small: !key && Boolean(style.smallWords) && isSmallWord(w.text) };
  });
  const maxW = W * (W > H ? 0.7 : 0.86);
  // at most two lines; a long word shrinks the font instead of leaving the frame
  const setFont = (s: number) => {
    ctx.font = fontFor(style, scene, s);
    setSpacing(ctx, (style.spacing ?? 0) * s);
  };
  // typographic highlight: the key word in its own font and size; connectives a little smaller
  const kf = style.keyFont;
  const wordFont = (w: { big: boolean; small: boolean }, s: number) => {
    if (w.big && kf) {
      ctx.font = `${kf.italic ? "italic " : ""}${kf.weight} ${Math.round(s * kf.scale)}px ${scene.fonts[kf.font] || "serif"}`;
      setSpacing(ctx, 0);
    } else setFont(w.small ? s * (style.smallWords ?? 1) : s);
  };
  const laid = layoutCaption(
    words,
    (label, s, w) => {
      wordFont(w, s);
      return ctx.measureText(label).width;
    },
    styleSize,
    maxW,
    (s) => {
      setFont(s);
      return ctx.measureText(" ").width + (style.active.kind === "pill" ? s * 0.25 : 0);
    },
  );
  const size = laid.size;
  const lines = laid.lines;
  setFont(size);
  const space = ctx.measureText(" ").width + (style.active.kind === "pill" ? size * 0.25 : 0);

  const lh = size * (style.block ? 1.32 : 1.16) * (words.some((w) => w.big) && kf ? Math.max(1, 0.85 * kf.scale) : 1);
  // the creator's position, moved only to free the face and the platform's UI zones
  const vertical = H > W && e.format !== "1:1";
  const cy = placeCaption(seam ?? e.captionY, (lines.length * lh + size * 0.4) / H, face, vertical) * H;
  const top = cy - (lines.length * lh) / 2 + lh / 2;
  let activeIdx = -1;
  for (let k = 0; k < words.length; k++) if (words[k].s <= t) activeIdx = k;

  // page entrance
  const pe = clamp01((t - page.s) / 0.22);
  let alpha = 1;
  let sc = 1;
  let dy = 0;
  switch (style.entrance) {
    case "pop":
      sc = 0.72 + 0.28 * easeBack(pe);
      alpha = Math.min(1, pe * 3);
      break;
    case "slide":
      dy = size * 0.6 * (1 - easeOut(pe));
      alpha = Math.min(1, pe * 2.5);
      break;
    case "fade":
      alpha = easeOut(pe);
      break;
    case "zoom":
      sc = 1.35 - 0.35 * easeOut(pe);
      alpha = Math.min(1, pe * 2.5);
      break;
    case "drop":
      dy = -size * 0.9 * (1 - easeBack(pe));
      alpha = Math.min(1, pe * 3);
      break;
  }
  ctx.globalAlpha = alpha;
  // horizontal position chosen by the creator, kept inside the frame
  const widest = Math.max(...lines.map((l) => l.width), 0);
  const room = Math.max(0, (W - widest) / 2 - W * 0.04);
  ctx.translate(Math.min(room, Math.max(-room, ((e.captionX ?? 0.5) - 0.5) * W)), 0);
  ctx.translate(W / 2, cy + dy);
  ctx.rotate(((style.rotate ?? 0) * Math.PI) / 180);
  ctx.scale(sc, sc);
  ctx.translate(-W / 2, -cy);

  if (e.emojis) {
    const emoji = emojiFor(page.words.map((w) => w.text).join(" "));
    if (emoji) {
      const p = easeBack((t - page.s) / 0.25);
      ctx.save();
      ctx.font = `${Math.round(size * 1.15 * Math.max(0.01, p))}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText(emoji, W / 2, top - lh * 1.05);
      ctx.restore();
    }
  }

  let k = 0;
  lines.forEach((ln, li) => {
    const y = top + li * lh;
    let x = (W - ln.width) / 2;
    if (style.block) {
      const padX = size * 0.38;
      const padY = size * 0.12;
      ctx.fillStyle = style.block.color;
      roundRect(ctx, x - padX, y - lh / 2 - padY / 2 + size * 0.04, ln.width + padX * 2, lh + padY - size * 0.08, size * style.block.radius * 2);
      ctx.fill();
    }
    for (const w of ln.items) {
      wordFont(w, size);
      const ww = ctx.measureText(w.label).width;
      const isActive = k === activeIdx;
      const spoken = k <= activeIdx;
      // the phrase builds as it is said: words not spoken yet keep their place, unseen
      if ((style.entrance === "word" || style.entrance === "rise" || style.entrance === "build") && !spoken) {
        x += ww + space;
        k++;
        continue;
      }
      // per-word entrance: Clean rises gray→white out of a blur in ~3 frames; Dynamic slides in from the left in ~4
      let wAlpha = 1;
      let wdx = 0;
      let wdy = 0;
      let wBlur = 0;
      let wGray: string | null = null;
      if (style.entrance === "rise") {
        const p = easeOut(clamp01((t - w.s) / 0.1));
        wAlpha = p;
        wdy = size * 0.14 * (1 - p);
        wBlur = size * 0.085 * (1 - p);
        const g = Math.round(150 + 105 * p);
        if (p < 1) wGray = `rgb(${g},${g},${g})`;
      } else if (style.entrance === "build") {
        const p = clamp01((t - w.s) / 0.13);
        wAlpha = p;
        wdx = -size * 0.2 * (1 - easeOut(p));
      }
      const pw = clamp01((t - w.s) / Math.max(0.08, w.e - w.s));
      const pop = isActive && style.active.scale > 1 ? 1 + (style.active.scale - 1) * easeBack((t - w.s) / 0.14) : 1;
      let jx = 0;
      let jy = 0;
      if (isActive && style.bounce) jy = -size * 0.16 * Math.sin(Math.PI * clamp01((t - w.s) / 0.28));
      if (isActive && style.shake && t - w.s < 0.18) {
        jx = (hash(t * 97 + k) - 0.5) * size * 0.12;
        jy += (hash(t * 53 + k) - 0.5) * size * 0.12;
      }

      ctx.save();
      ctx.translate(x + ww / 2 + jx + wdx, y + jy + wdy);
      ctx.scale(pop, pop);
      if (wAlpha < 1) ctx.globalAlpha *= wAlpha;
      // the blur is a nicety: browsers without canvas filters just fade the word in
      if (wBlur > 0.4 && "filter" in ctx) ctx.filter = `blur(${wBlur.toFixed(1)}px)`;
      const fx = isActive ? style.active.kind : "none";
      const boxPadX = size * 0.14;

      if (fx === "box" || fx === "invert") {
        ctx.fillStyle = style.active.color;
        roundRect(ctx, -ww / 2 - boxPadX, -lh / 2 + size * 0.06, ww + boxPadX * 2, lh - size * 0.12, size * 0.16);
        ctx.fill();
      } else if (fx === "pill") {
        const colors = [style.active.color, style.active.color2 ?? style.active.color, style.active.color3 ?? style.active.color];
        ctx.fillStyle = colors[w.i % 3];
        roundRect(ctx, -ww / 2 - size * 0.22, -size * 0.62, ww + size * 0.44, size * 1.24, size * 0.62);
        ctx.fill();
      } else if (fx === "marker") {
        ctx.save();
        ctx.rotate(-0.04);
        ctx.fillStyle = style.active.color;
        ctx.globalAlpha *= 0.92;
        ctx.fillRect(-ww / 2 - size * 0.12, -size * 0.34, (ww + size * 0.24) * Math.max(0.15, easeOut(pw * 1.6)), size * 0.72);
        ctx.restore();
      }

      let fill: string | CanvasGradient = style.color;
      if (style.dim && !spoken) fill = style.dim;
      if (!isActive && e.keywordHighlight && w.key) fill = w.tone && w.tone !== "key" && !style.monoKeyword ? TONE_COLOR[w.tone] : (style.keyword ?? "#FFD447");
      if (wGray && fill === "#ffffff") fill = wGray;
      if (fx === "color" || fx === "glow") fill = style.active.color;
      if (fx === "box" || fx === "invert" || fx === "pill" || fx === "marker") fill = style.active.text ?? "#000";
      if (fx === "gradient") {
        const g = ctx.createLinearGradient(-ww / 2, -size / 2, ww / 2, size / 2);
        g.addColorStop(0, style.active.color);
        g.addColorStop(1, style.active.color2 ?? style.active.color);
        fill = g;
      }

      const plainBg = fx === "box" || fx === "invert" || fx === "pill" || fx === "marker";
      if (style.glow) {
        ctx.shadowColor = style.glow;
        ctx.shadowBlur = size * 0.5;
      }
      if (fx === "glow") {
        ctx.shadowColor = style.active.color;
        ctx.shadowBlur = size * 0.7;
      }
      if (w.big && kf?.glow) {
        ctx.shadowColor = kf.glow;
        ctx.shadowBlur = size * 0.26;
        ctx.shadowOffsetY = 0;
      }
      if (style.shadow && !plainBg && !style.glow && fx !== "glow" && !(w.big && kf?.glow)) {
        ctx.shadowColor = style.shadow.color;
        ctx.shadowBlur = style.shadow.blur * size;
        ctx.shadowOffsetY = style.shadow.y * size;
        ctx.shadowOffsetX = (style.shadow.x ?? 0) * size;
      }
      if (fx === "outline") {
        ctx.lineJoin = "round";
        ctx.lineWidth = size * 0.26;
        ctx.strokeStyle = style.active.color;
        ctx.strokeText(w.label, -ww / 2, 0);
        ctx.shadowColor = "transparent";
      }
      if (style.stroke && !plainBg) {
        ctx.lineJoin = "round";
        ctx.miterLimit = 2;
        ctx.lineWidth = style.stroke.width * size;
        ctx.strokeStyle = style.stroke.color;
        ctx.strokeText(w.label, -ww / 2, 0);
        ctx.shadowColor = "transparent";
      }

      if (fx === "fill") {
        ctx.fillStyle = style.dim && !spoken ? style.dim : style.color;
        ctx.fillText(w.label, -ww / 2, 0);
        ctx.save();
        ctx.beginPath();
        ctx.rect(-ww / 2 - 2, -size, (ww + 4) * pw, size * 2);
        ctx.clip();
        ctx.shadowColor = "transparent";
        ctx.fillStyle = style.active.color;
        ctx.fillText(w.label, -ww / 2, 0);
        ctx.restore();
      } else if (style.entrance === "typewriter" && isActive) {
        const chars = Math.max(1, Math.ceil(w.label.length * pw));
        ctx.fillStyle = fill;
        ctx.fillText(w.label.slice(0, chars), -ww / 2, 0);
      } else {
        ctx.fillStyle = fill;
        ctx.fillText(w.label, -ww / 2, 0);
      }

      if (fx === "underline") {
        ctx.shadowColor = "transparent";
        ctx.fillStyle = style.active.color;
        ctx.fillRect(-ww / 2, size * 0.5, ww * Math.max(0.2, easeOut(pw * 1.4)), size * 0.11);
      }
      ctx.restore();
      x += ww + space;
      k++;
    }
  });
  ctx.restore();
}

// ---------------------------------------------------------------- overlays

function wrap(ctx: Ctx2D, text: string, maxW: number, maxLines = 3) {
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width > maxW && cur) {
      lines.push(cur);
      cur = w;
    } else cur = test;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    const head = lines.slice(0, maxLines);
    head[maxLines - 1] = `${head[maxLines - 1].replace(/\s+\S*$/, "")}…`;
    return head;
  }
  return lines;
}

function drawHookTitle(ctx: Ctx2D, W: number, H: number, base: number, text: string, t: number, scene: Scene, end = 3.2) {
  const kind = scene.clip.edits.hookStyle;
  const size = base * (W > H ? 0.056 : 0.07);
  const inP = easeOut(t / 0.35);
  const outP = t > end - 0.4 ? 1 - easeOut((t - (end - 0.4)) / 0.4) : 1;
  const alpha = inP * outP;
  if (alpha <= 0.01) return;
  const font = (w: number, s: number) => `${w} ${Math.round(s)}px ${scene.fonts.bricolage || "sans-serif"}`;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  if (kind === "label") {
    // tight red label in the middle of the frame (talk-show clip style)
    ctx.font = font(800, size * 0.82);
    const lines = wrap(ctx, text.toLocaleUpperCase("pt-BR"), W * 0.74, 2);
    const lh = size * 0.98;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bw = widest + size * 0.7;
    const bh = lines.length * lh + size * 0.42;
    const cy = H * (W > H ? 0.3 : 0.4);
    const sc = 0.7 + 0.3 * easeBack(t / 0.3);
    ctx.translate(W / 2, cy);
    ctx.scale(sc, sc);
    ctx.shadowColor = "rgba(0,0,0,0.45)";
    ctx.shadowBlur = size * 0.4;
    ctx.fillStyle = "#E3262C";
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, size * 0.16);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#ffffff";
    lines.forEach((l, i) => ctx.fillText(`${i === 0 ? "“" : ""}${l}${i === lines.length - 1 ? "”" : ""}`, 0, -bh / 2 + size * 0.21 + lh / 2 + i * lh));
  } else if (kind === "headline") {
    // breaking-news card at the top
    ctx.font = font(800, size * 0.78);
    const lines = wrap(ctx, text, W * 0.76, 3);
    const lh = size * 0.98;
    const bw = W * 0.86;
    const bh = lines.length * lh + size * 0.9;
    const x0 = (W - bw) / 2;
    const y0 = H * 0.1 - (1 - inP) * size * 1.5;
    ctx.shadowColor = "rgba(0,0,0,0.4)";
    ctx.shadowBlur = size * 0.5;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, x0, y0, bw, bh, size * 0.18);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#E3262C";
    roundRect(ctx, x0 + size * 0.35, y0 - size * 0.32, size * 2.4, size * 0.62, size * 0.12);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = font(800, size * 0.36);
    ctx.fillText("ATENÇÃO", x0 + size * 0.35 + size * 1.2, y0 - size * 0.01);
    ctx.fillStyle = "#111111";
    ctx.font = font(800, size * 0.78);
    ctx.textAlign = "left";
    lines.forEach((l, i) => ctx.fillText(l, x0 + size * 0.45, y0 + size * 0.5 + lh / 2 + i * lh));
  } else if (kind === "banner") {
    ctx.font = font(800, size * 0.9);
    const lines = wrap(ctx, text.toLocaleUpperCase("pt-BR"), W * 0.84, 2);
    const lh = size * 1.1;
    const h = lines.length * lh + size * 0.8;
    const y = H * 0.12;
    const slide = (1 - inP) * W;
    ctx.fillStyle = "#FF5B3A";
    ctx.fillRect(-slide, y, W, h);
    ctx.fillStyle = "#FFD447";
    ctx.fillRect(-slide, y + h - size * 0.12, W, size * 0.12);
    ctx.fillStyle = "#ffffff";
    lines.forEach((l, i) => ctx.fillText(l, W / 2 - slide, y + size * 0.4 + lh / 2 + i * lh));
  } else if (kind === "sticker") {
    ctx.font = font(800, size);
    const lines = wrap(ctx, text, W * 0.72, 3);
    const lh = size * 1.15;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bw = widest + size * 1.2;
    const bh = lines.length * lh + size * 0.9;
    const cy = H * 0.17 + bh / 2;
    const s = 0.6 + 0.4 * easeBack(t / 0.4);
    ctx.translate(W / 2, cy);
    ctx.rotate((-4 * Math.PI) / 180);
    ctx.scale(s, s);
    ctx.fillStyle = "#111";
    roundRect(ctx, -bw / 2 + size * 0.12, -bh / 2 + size * 0.14, bw, bh, size * 0.3);
    ctx.fill();
    ctx.fillStyle = "#FFD447";
    roundRect(ctx, -bw / 2, -bh / 2, bw, bh, size * 0.3);
    ctx.fill();
    ctx.fillStyle = "#120d07";
    lines.forEach((l, i) => ctx.fillText(l, 0, -bh / 2 + size * 0.45 + lh / 2 + i * lh));
  } else if (kind === "neon") {
    ctx.font = font(800, size);
    const lines = wrap(ctx, text.toLocaleUpperCase("pt-BR"), W * 0.78, 3);
    const lh = size * 1.18;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const bw = widest + size * 1.2;
    const bh = lines.length * lh + size * 0.9;
    const y = H * 0.15;
    ctx.fillStyle = "rgba(8,6,20,0.72)";
    roundRect(ctx, (W - bw) / 2, y, bw, bh, size * 0.3);
    ctx.fill();
    ctx.lineWidth = size * 0.08;
    ctx.strokeStyle = "#00F0FF";
    ctx.shadowColor = "#00F0FF";
    ctx.shadowBlur = size * 0.6;
    ctx.stroke();
    ctx.fillStyle = "#e9fdff";
    lines.forEach((l, i) => ctx.fillText(l, W / 2, y + size * 0.45 + lh / 2 + i * lh));
  } else if (kind === "minimal") {
    ctx.font = font(800, size * 0.92);
    const lines = wrap(ctx, text, W * 0.8, 3);
    const lh = size * 1.12;
    ctx.shadowColor = "rgba(0,0,0,0.75)";
    ctx.shadowBlur = size * 0.4;
    ctx.fillStyle = "#ffffff";
    lines.forEach((l, i) => ctx.fillText(l, W / 2, H * 0.13 + lh / 2 + i * lh - (1 - inP) * size));
  } else {
    ctx.font = font(800, size);
    const lines = wrap(ctx, text, W * 0.78, 3);
    const lh = size * 1.18;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    const padX = size * 0.6;
    const padY = size * 0.45;
    const boxW = widest + padX * 2;
    const boxH = lines.length * lh + padY * 2;
    const cy = H * (W > H ? 0.16 : 0.15) + boxH / 2 - (1 - inP) * size * 1.2;
    ctx.translate(W / 2, cy);
    ctx.rotate((-1.6 * Math.PI) / 180);
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = size * 0.6;
    ctx.shadowOffsetY = size * 0.18;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, -boxW / 2, -boxH / 2, boxW, boxH, size * 0.38);
    ctx.fill();
    ctx.shadowColor = "transparent";
    ctx.fillStyle = "#FFD447";
    roundRect(ctx, -boxW / 2 + size * 0.25, -boxH / 2 - size * 0.36, size * 3.6, size * 0.72, size * 0.36);
    ctx.fill();
    ctx.fillStyle = "#120d07";
    ctx.font = font(800, size * 0.4);
    ctx.fillText("ASSISTA ATÉ O FIM", -boxW / 2 + size * 0.25 + size * 1.8, -boxH / 2 + size * 0.01);
    ctx.font = font(800, size);
    lines.forEach((l, i) => ctx.fillText(l, 0, -boxH / 2 + padY + lh / 2 + i * lh));
  }
  ctx.restore();
}

function drawCta(ctx: Ctx2D, W: number, H: number, base: number, text: string, t: number, scene: Scene, kind: "pill" | "card" | "arrow") {
  const c = scene.clip.edits.cta;
  const size = base * 0.05 * Math.min(2, Math.max(0.5, c.scale ?? 1));
  const bg = c.color ?? (kind === "card" ? "#ffffff" : "#FF5B3A");
  const fg = c.textColor ?? (kind === "card" ? "#120d07" : "#170804");
  const p = Math.max(0.01, easeBack(t / 0.45));
  ctx.save();
  ctx.font = `800 ${Math.round(size)}px ${scene.fonts.bricolage || "sans-serif"}`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const label = kind === "arrow" ? `${text} →` : text;
  const tw = ctx.measureText(label).width;
  const plus = size * 1.25;
  const w = tw + size * 1.4 + (kind === "pill" ? plus : 0);
  const h = size * 2.1;
  const y = H * (c.y ?? (W > H ? 0.18 : 0.2));
  const x = W * (c.x ?? 0.5);
  // never outside the frame, wherever it was dragged
  ctx.translate(Math.min(W - w / 2, Math.max(w / 2, x)), Math.min(H - h, Math.max(h, y)));
  ctx.scale(p, p);
  ctx.shadowColor = "rgba(0,0,0,0.4)";
  ctx.shadowBlur = size * 0.8;
  ctx.shadowOffsetY = size * 0.25;
  ctx.fillStyle = bg;
  roundRect(ctx, -w / 2, -h / 2, w, h, kind === "card" ? size * 0.4 : h / 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  if (kind === "pill") {
    ctx.fillStyle = fg;
    ctx.beginPath();
    ctx.arc(-w / 2 + h / 2 + size * 0.1, 0, size * 0.62, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = bg;
    ctx.fillRect(-w / 2 + h / 2 + size * 0.1 - size * 0.32, -size * 0.07, size * 0.64, size * 0.14);
    ctx.fillRect(-w / 2 + h / 2 + size * 0.1 - size * 0.07, -size * 0.32, size * 0.14, size * 0.64);
  }
  ctx.fillStyle = fg;
  ctx.fillText(label, kind === "pill" ? plus / 2 : 0, size * 0.04);
  ctx.restore();
}

// ---------------------------------------------------------------- fonts

export async function ensureFonts(fonts: Record<CaptionFont, string>, styleId: string, custom?: Clip["edits"]["captionCustom"]) {
  const style = customStyle(styleById(styleId), custom);
  try {
    const kf = style.keyFont;
    await Promise.all([
      document.fonts.load(`${style.italic ? "italic " : ""}${style.weight} 48px ${fonts[style.font]}`),
      document.fonts.load(`800 48px ${fonts.bricolage}`),
      // the typographic highlight's own face (e.g. serif italic), so the first frame already has it
      ...(kf ? [document.fonts.load(`${kf.italic ? "italic " : ""}${kf.weight} 48px ${fonts[kf.font]}`)] : []),
    ]);
  } catch {}
}

export function resolveFonts(el: Element): Record<CaptionFont, string> {
  const cs = getComputedStyle(el);
  const keys: CaptionFont[] = ["anton", "montserrat", "archivo", "luckiest", "bebas", "poppins", "bricolage", "bangers", "oswald", "marker", "rubik", "lilita", "titan", "russo", "teko", "fredoka", "blackops", "kanit", "playfair", "caveat"];
  return Object.fromEntries(keys.map((k) => [k, cs.getPropertyValue(`--cap-${k}`).trim() || "sans-serif"])) as Record<CaptionFont, string>;
}
