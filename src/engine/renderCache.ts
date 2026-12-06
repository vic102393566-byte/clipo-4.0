import type { ExportQuality } from "./export";
import type { Clip, Project } from "./types";

// A rendered clip is reused while nothing that changes the picture or the
// sound has changed: same source, same analysis, same edits, same quality.
// Review, publication, export and bookkeeping fields never force a new render.

/** Bump when the compositor or encoder changes what a render looks like. */
export const RENDER_VERSION = 1;

const PROJECT_IGNORED = new Set<keyof Project>(["clips", "updatedAt", "status", "error", "thumb", "cloud", "notices", "name", "aiProvider"]);
const CLIP_IGNORED = new Set<keyof Clip>(["status", "review", "publication", "feedback", "scheduledAt", "platforms", "exportUrl", "exportedAt", "exportSig", "exportQuality", "score", "scoreInfo", "reasons"]);

/** JSON with sorted keys: the same data always gives the same text. */
export function stableJson(v: unknown): string {
  if (v === null || typeof v !== "object") return JSON.stringify(v) ?? "null";
  if (Array.isArray(v)) return `[${v.map((x) => (x === undefined ? "null" : stableJson(x))).join(",")}]`;
  const o = v as Record<string, unknown>;
  return `{${Object.keys(o)
    .filter((k) => o[k] !== undefined)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
    .join(",")}}`;
}

export function renderInput(project: Project, clip: Clip, quality: ExportQuality) {
  const p = Object.fromEntries(Object.entries(project).filter(([k]) => !PROJECT_IGNORED.has(k as keyof Project)));
  const c = Object.fromEntries(Object.entries(clip).filter(([k]) => !CLIP_IGNORED.has(k as keyof Clip)));
  return stableJson({ v: RENDER_VERSION, quality, project: p, clip: c });
}

/** SHA-256 of everything that shapes the rendered file. */
export async function renderSignature(project: Project, clip: Clip, quality: ExportQuality): Promise<string> {
  const bytes = new TextEncoder().encode(renderInput(project, clip, quality));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The clip's stored render can be reused for these settings. */
export const renderIsCurrent = (clip: Clip, sig: string) => Boolean(clip.exportUrl && clip.exportSig === sig);

/**
 * An old render can be deleted from the cloud once a new one replaces it,
 * unless a post that is scheduled or still being processed points to it.
 */
export function canDropRender(clip: Clip) {
  const st = clip.publication?.status;
  return st !== "scheduled" && st !== "processing";
}
