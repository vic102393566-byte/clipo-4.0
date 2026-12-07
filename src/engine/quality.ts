// Export resolution, bitrate and frame rate: pure rules shared by the export,
// the dialogs and the tests.

import type { Format } from "./types";

export type ExportQuality = "720" | "1080" | "1440" | "2160";

export const QUALITIES: ExportQuality[] = ["720", "1080", "1440", "2160"];

/** Long side of the output in pixels (9:16 → 1080×1920, 1440×2560, 2160×3840). */
export const LONG_SIDE: Record<ExportQuality, number> = { "720": 1280, "1080": 1920, "1440": 2560, "2160": 3840 };

export const QUALITY_LABEL: Record<ExportQuality, string> = { "720": "720p", "1080": "1080p (Full HD)", "1440": "1440p (2K/QHD)", "2160": "2160p (4K)" };

type PlanId = "criador" | "pro" | "agencia";

/** Highest resolution each plan exports. Administrators get every resolution. */
export const PLAN_MAX_QUALITY: Record<PlanId, ExportQuality> = { criador: "1080", pro: "1440", agencia: "2160" };

export function planMaxQuality(plan: PlanId | null | undefined, unlimited = false): ExportQuality {
  if (unlimited) return "2160";
  return PLAN_MAX_QUALITY[plan ?? "criador"] ?? "1080";
}

export const qualityRank = (q: ExportQuality) => QUALITIES.indexOf(q);

export function allowedQualities(max: ExportQuality) {
  return QUALITIES.filter((q) => qualityRank(q) <= qualityRank(max));
}

/** A saved choice above what the plan allows falls back to the plan's maximum. */
export function clampQuality(q: ExportQuality | undefined | null, max: ExportQuality): ExportQuality {
  const v = q && QUALITIES.includes(q) ? q : "1080";
  return qualityRank(v) > qualityRank(max) ? max : v;
}

/**
 * Video bitrate (bits/s) by resolution and frame rate — at or above what
 * YouTube recommends for uploads, so the networks' own re-encode starts from
 * a clean file. 1440p at 60 fps stays at 24 Mbps (Instagram's ceiling is 25).
 */
export function videoBitrate(q: ExportQuality, fps: number) {
  const base: Record<ExportQuality, number> = { "720": 6e6, "1080": 12e6, "1440": 20e6, "2160": 40e6 };
  const high = fps > 31;
  const v = base[q] * (high ? 1.5 : 1);
  return Math.round(q === "1440" && high ? Math.min(v, 24e6) : v);
}

/** AAC at 192 kbps stereo (the highest rate every browser AAC encoder accepts); Opus at 160 kbps. */
export const AUDIO_BITRATE = { aac: 192_000, opus: 160_000 } as const;

/** Keeps the source's frame rate (24, 25, 30, 50, 60…), never above 60. */
export function outputFps(sourceRate: number | null | undefined) {
  if (!sourceRate || !Number.isFinite(sourceRate) || sourceRate < 10) return 30;
  const r = Math.min(60, sourceRate);
  const common = [23.976, 24, 25, 29.97, 30, 48, 50, 59.94, 60];
  const near = [...common].sort((a, b) => Math.abs(a - r) - Math.abs(b - r))[0];
  return Math.abs(near - r) < 0.15 ? near : Math.round(r);
}

export function outputSize(format: Format, long = 1920) {
  const short = Math.round((long * 9) / 16 / 2) * 2;
  switch (format) {
    case "16:9":
      return { width: long, height: short };
    case "1:1":
      return { width: short, height: short };
    case "4:5":
      return { width: short, height: Math.round((short * 5) / 4 / 2) * 2 };
    default:
      return { width: short, height: long };
  }
}

/**
 * How many real source pixels land on the output's long side with a filled
 * frame (the crop the format needs, inside the picture's content area).
 * A 1920×1080 video cut to 9:16 has 1080 real lines: 1080×1920 is already a
 * 1.8× enlargement, and 4K would be 3.6×.
 */
export function nativeLong(src: { width: number; height: number }, format: Format, box?: { w: number; h: number } | null) {
  const w = src.width * (box?.w ?? 1);
  const h = src.height * (box?.h ?? 1);
  if (!w || !h) return 0;
  const out = outputSize(format, 1000);
  const outAspect = out.width / out.height;
  // crop of the source with the output's aspect, as large as possible
  const cropH = Math.min(h, w / outAspect);
  const cropW = cropH * outAspect;
  return Math.round(out.height >= out.width ? cropH : cropW);
}

/** Enlargement factor of a quality for this source (≤ 1 = real detail, > 1 = upscaled). */
export function upscaleOf(q: ExportQuality, native: number) {
  if (!native) return 1;
  return LONG_SIDE[q] / native;
}

/** Shown next to each option: never call an enlarged picture "native". */
export function qualityNote(q: ExportQuality, native: number) {
  const f = upscaleOf(q, native);
  if (!native) return "";
  if (f <= 1.05) return "nativo: detalhe real do original";
  return `ampliado ${f.toFixed(1)}× do original (sem detalhe novo)`;
}

/**
 * Default pick: the highest resolution the plan allows that does not enlarge
 * the source by more than ~10%, but never below 1080p (what the feeds expect;
 * they enlarge smaller files themselves).
 */
export function defaultQuality(max: ExportQuality, native: number): ExportQuality {
  const fits = allowedQualities(max).filter((q) => qualityRank(q) >= qualityRank("1080") && upscaleOf(q, native) <= 1.1);
  const best = fits[fits.length - 1];
  return best ?? clampQuality("1080", max);
}

/**
 * Per-network limits for what Clipo publishes (from the platforms' public
 * upload specs, Dec 2026 — they change; a network may also re-encode).
 */
export const NETWORK_MAX_WIDTH: Record<string, number> = { instagram: 1920, facebook: 1920, tiktok: 4096, youtube: 3840 };

/** Largest file each network takes through its publishing API (MB); only the documented ones. */
export const NETWORK_MAX_MB: Record<string, number> = { instagram: 300, tiktok: 4000 };

export type NetworkIssue = { platform: string; why: "width" | "size" };

/** Networks among the chosen ones that would refuse or shrink this file (too wide, or too heavy when `mb` is known). */
export function networkIssues(q: ExportQuality, format: Format, platforms: string[], mb?: number): NetworkIssue[] {
  const { width, height } = outputSize(format, LONG_SIDE[q]);
  const out: NetworkIssue[] = [];
  for (const p of platforms) {
    const max = NETWORK_MAX_WIDTH[p];
    if (max && (width > max || (p !== "youtube" && p !== "tiktok" && height > 3840))) out.push({ platform: p, why: "width" });
    else if (mb && NETWORK_MAX_MB[p] && mb > NETWORK_MAX_MB[p]) out.push({ platform: p, why: "size" });
  }
  return out;
}

/** Networks among the chosen ones that would refuse or shrink a file of this size. */
export function networkWarnings(q: ExportQuality, format: Format, platforms: string[]) {
  return networkIssues(q, format, platforms).map((x) => x.platform);
}

/** Rough size of the finished file (MB): video + audio bitrate × duration. */
export function estimateMb(q: ExportQuality, fps: number, seconds: number) {
  return Math.round(((videoBitrate(q, fps) + AUDIO_BITRATE.aac) * seconds) / 8 / 1e6);
}
