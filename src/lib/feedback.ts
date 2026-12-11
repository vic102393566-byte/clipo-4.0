// Anonymous product feedback (Beta): what helps tune the editing engine later, by hand.
//
// Collected: voluntary ratings of cuts (thumbs up/down), cuts approved/rejected/deleted, the style and
// mode used on export, which kinds of manual adjustment were made (counts, never the content) and the
// kind of processing/export error. Never collected: videos, audio, transcripts, captions, titles,
// file names, the member's id or e-mail. Nothing here trains or changes the engine automatically.
//
// Members can turn the automatic statistics off in Configurações; ratings are always a voluntary click.

import type { Clip, Project } from "@/engine/types";
import { errorKind, type ErrorKind } from "./user-error";

const ID = /^[a-z0-9][a-z0-9-]{0,31}$/;
const DUR = ["<30", "30-45", "45-60", "60-90", "90+"] as const;
export type DurBucket = (typeof DUR)[number];
export const durBucket = (sec: number): DurBucket => (sec < 30 ? "<30" : sec < 45 ? "30-45" : sec < 60 ? "45-60" : sec < 90 ? "60-90" : "90+");

/** What describes a cut without saying anything about its content. */
export type ClipContext = { mode?: string; preset?: string; style?: string; captions?: boolean; dur?: DurBucket };

export type FeedbackEvent =
  | ({ t: "rating"; v: "up" | "down" | "none" } & ClipContext)
  | ({ t: "review"; v: "approved" | "rejected" | "pending" | "deleted" } & ClipContext)
  | ({ t: "export"; q?: "720" | "1080" | "1440" | "2160"; adj: Adjustments } & ClipContext)
  | { t: "error"; stage: "process" | "export" | "import" | "publish"; kind: ErrorKind };

/** Which manual adjustments a cut received before export (counts and flags only). */
export type Adjustments = { trim: boolean; cuts: number; splits: number; words: number; framing: boolean; hook: boolean };

export function clipContext(project: Pick<Project, "settings">, clip: Pick<Clip, "start" | "end" | "edits">): ClipContext {
  return {
    mode: project.settings.editMode,
    preset: clip.edits.preset,
    style: clip.edits.captionStyle,
    captions: clip.edits.captions !== false,
    dur: durBucket(Math.max(0, clip.end - clip.start - clip.edits.trimStart - clip.edits.trimEnd)),
  };
}

export function adjustments(clip: Pick<Clip, "edits">): Adjustments {
  const e = clip.edits;
  return {
    trim: e.trimStart !== 0 || e.trimEnd !== 0,
    cuts: e.manualCuts.length,
    splits: e.splits.length,
    words: Object.keys(e.wordEdits).length + e.hiddenWords.length,
    framing: e.reframe === "manual",
    hook: e.showHookTitle,
  };
}

export const errorEvent = (stage: Extract<FeedbackEvent, { t: "error" }>["stage"], e: unknown): FeedbackEvent => ({ t: "error", stage, kind: errorKind(e) });

const id = (v: unknown) => (typeof v === "string" && ID.test(v) ? v : undefined);
const count = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.min(99, Math.max(0, Math.round(v))) : 0);
const pick = <T extends string>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? (v as T) : undefined);
const ERR_KINDS = ["network", "memory", "storage", "permission", "format", "canceled", "limit", "other"] as const satisfies readonly ErrorKind[];

function context(r: Record<string, unknown>): ClipContext {
  const out: ClipContext = {};
  if (id(r.mode)) out.mode = id(r.mode);
  if (id(r.preset)) out.preset = id(r.preset);
  if (id(r.style)) out.style = id(r.style);
  if (typeof r.captions === "boolean") out.captions = r.captions;
  const d = pick(r.dur, DUR);
  if (d) out.dur = d;
  return out;
}

/**
 * Server side: keeps only the allow-listed fields with safe values. Anything else (free text, ids,
 * names) is dropped, so a modified client still cannot send content.
 */
export function sanitizeEvent(raw: unknown): FeedbackEvent | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  switch (r.t) {
    case "rating": {
      const v = pick(r.v, ["up", "down", "none"] as const);
      return v ? { t: "rating", v, ...context(r) } : null;
    }
    case "review": {
      const v = pick(r.v, ["approved", "rejected", "pending", "deleted"] as const);
      return v ? { t: "review", v, ...context(r) } : null;
    }
    case "export": {
      const a = (r.adj && typeof r.adj === "object" ? r.adj : {}) as Record<string, unknown>;
      const q = pick(r.q, ["720", "1080", "1440", "2160"] as const);
      const adj: Adjustments = { trim: a.trim === true, cuts: count(a.cuts), splits: count(a.splits), words: count(a.words), framing: a.framing === true, hook: a.hook === true };
      return { t: "export", ...(q ? { q } : {}), adj, ...context(r) };
    }
    case "error": {
      const stage = pick(r.stage, ["process", "export", "import", "publish"] as const);
      const kind = pick(r.kind, ERR_KINDS) ?? "other";
      return stage ? { t: "error", stage, kind } : null;
    }
    default:
      return null;
  }
}

export type StoredFeedback = FeedbackEvent & { day: string; id: string };

/** Events older than this are deleted by the daily storage job. */
export const FEEDBACK_KEEP_DAYS = 180;

/** Totals for the administrator (the base for manual engine improvements). */
export function summarize(events: StoredFeedback[]) {
  const inc = (m: Record<string, number>, k: string | undefined) => k && (m[k] = (m[k] ?? 0) + 1);
  const ratings = { up: 0, down: 0 };
  const ratingByStyle: Record<string, { up: number; down: number }> = {};
  const review: Record<string, number> = {};
  const styles: Record<string, number> = {};
  const presets: Record<string, number> = {};
  const modes: Record<string, number> = {};
  const errors: Record<string, number> = {};
  let exports = 0;
  const adj = { trim: 0, cuts: 0, splits: 0, words: 0, framing: 0, hook: 0, none: 0 };
  for (const e of events) {
    if (e.t === "rating" && e.v !== "none") {
      ratings[e.v]++;
      const s = (ratingByStyle[e.style ?? "?"] ??= { up: 0, down: 0 });
      s[e.v]++;
    } else if (e.t === "review") inc(review, e.v);
    else if (e.t === "export") {
      exports++;
      inc(styles, e.captions === false ? "sem-legenda" : e.style);
      inc(presets, e.preset);
      inc(modes, e.mode);
      const a = e.adj;
      if (a.trim) adj.trim++;
      if (a.cuts) adj.cuts++;
      if (a.splits) adj.splits++;
      if (a.words) adj.words++;
      if (a.framing) adj.framing++;
      if (a.hook) adj.hook++;
      if (!a.trim && !a.cuts && !a.splits && !a.words && !a.framing) adj.none++;
    } else if (e.t === "error") inc(errors, `${e.stage}:${e.kind}`);
  }
  const top = (m: Record<string, number>) => Object.entries(m).sort((a, b) => b[1] - a[1]);
  return { events: events.length, ratings, ratingByStyle, review, exports, styles: top(styles), presets: top(presets), modes: top(modes), adjustments: adj, errors: top(errors) };
}
