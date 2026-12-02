import type { ClipEdits } from "@/engine/types";

// "Salvar como modelo": the creator's look (captions, CTA, framing, split screen,
// zoom, transitions, sound, colour) saved by name and reused on new videos.
// Only the look is kept — never the clip's words, cuts, title or narration.

export const TEMPLATE_KEYS = [
  "preset",
  "format",
  "captionStyle",
  "captionY",
  "captionX",
  "captionScale",
  "captionCustom",
  "wordsPerPage",
  "uppercase",
  "emojis",
  "keywordHighlight",
  "showHookTitle",
  "hookStyle",
  "hookX",
  "hookY",
  "hookScale",
  "hookDuration",
  "cta",
  "layout",
  "background",
  "reframe",
  "smartFrame",
  "zoomMode",
  "zoomStrength",
  "multicam",
  "pace",
  "emphasisCards",
  "stickers",
  "beatSync",
  "transition",
  "sfx",
  "filter",
  "vignette",
  "grain",
  "removeSilence",
  "minSilence",
  "progressBar",
  "music",
  "censor",
] as const satisfies readonly (keyof ClipEdits)[];

export type TemplateEdits = Partial<Pick<ClipEdits, (typeof TEMPLATE_KEYS)[number]>>;
export type EditTemplate = { id: string; name: string; edits: TemplateEdits; createdAt: string };

export const MAX_TEMPLATES = 20;

/** The look of a clip, ready to be saved as a template. */
export function templateFromEdits(e: Partial<ClipEdits>): TemplateEdits {
  const out: Record<string, unknown> = {};
  for (const k of TEMPLATE_KEYS) if (e[k] !== undefined) out[k] = e[k];
  // a track from the library is kept; a one-off AI track or upload belongs to that clip only
  if (e.music) out.music = { track: e.music.track, volume: e.music.volume, duck: e.music.duck };
  return out as TemplateEdits;
}

/** Applies a template on top of a clip's edits, keeping everything that is the clip's own. */
export function applyTemplate(e: ClipEdits, t: TemplateEdits): ClipEdits {
  const clean = templateFromEdits(t as Partial<ClipEdits>);
  return {
    ...e,
    ...clean,
    cta: clean.cta ? { ...e.cta, ...clean.cta } : e.cta,
    music: clean.music ? { ...e.music, ...clean.music } : e.music,
  };
}

/** Server-side check of what the browser sends: known keys only, bounded size and names. */
export function sanitizeTemplates(raw: unknown): EditTemplate[] | null {
  if (!Array.isArray(raw)) return null;
  const out: EditTemplate[] = [];
  for (const r of raw.slice(0, MAX_TEMPLATES)) {
    if (!r || typeof r !== "object") continue;
    const x = r as Record<string, unknown>;
    const name = typeof x.name === "string" ? x.name.trim().slice(0, 60) : "";
    const id = typeof x.id === "string" && /^[\w-]{1,40}$/.test(x.id) ? x.id : "";
    if (!name || !id || !x.edits || typeof x.edits !== "object") continue;
    const edits = templateFromEdits(x.edits as Partial<ClipEdits>);
    if (JSON.stringify(edits).length > 8000) continue;
    out.push({ id, name, edits, createdAt: typeof x.createdAt === "string" ? x.createdAt.slice(0, 40) : new Date().toISOString() });
  }
  return out;
}

export function newTemplateId() {
  return `tpl-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
