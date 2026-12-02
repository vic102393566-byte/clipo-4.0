import type { Pace } from "./types";

// Editing calibration per content category, from the consolidated analysis of
// 53 short videos + the Clipo Studio skills (docs/motor-de-edicao/
// conhecimento-53-videos-e-skills.md). Every number the engine tunes by
// category lives here, so it can be recalibrated without touching the code.

export type Category =
  | "curiosidade"
  | "edutainment"
  | "podcast"
  | "talkshow"
  | "react"
  | "gaming"
  | "autoridade"
  | "motion";

export type Calibration = {
  label: string;
  /** default clip length when the creator leaves it on "Automático" (seconds) */
  length: { min: number; max: number; ideal: number };
  /** shortest pause removed, and the speech kept on each side of a cut (s) */
  silence: { min: number; pad: number; protectAfterQuestion: number };
  pace: Pace;
  /** largest digital zoom of the virtual camera (1 = never zoom) */
  zoomMax: number;
  /** 0..1 share of the director's animated transitions kept (0 = hard cuts only) */
  fxRate: number;
  /** preferred caption centre (fraction of the frame height) on a vertical frame */
  captionY: number;
  music: boolean;
  sfx: boolean;
};

export const CALIBRATION: Record<Category, Calibration> = {
  curiosidade: { label: "Curiosidade / investigação", length: { min: 25, max: 65, ideal: 40 }, silence: { min: 0.18, pad: 0.04, protectAfterQuestion: 0 }, pace: "dinamico", zoomMax: 1.25, fxRate: 0.25, captionY: 0.64, music: true, sfx: true },
  edutainment: { label: "Edutainment / notícias", length: { min: 45, max: 150, ideal: 90 }, silence: { min: 0.45, pad: 0.15, protectAfterQuestion: 0 }, pace: "dinamico", zoomMax: 1.12, fxRate: 0.1, captionY: 0.62, music: true, sfx: true },
  podcast: { label: "Podcast narrativo", length: { min: 45, max: 180, ideal: 75 }, silence: { min: 0.4, pad: 0.11, protectAfterQuestion: 0 }, pace: "calmo", zoomMax: 1.22, fxRate: 0, captionY: 0.72, music: false, sfx: false },
  talkshow: { label: "Talk show / humor", length: { min: 30, max: 70, ideal: 48 }, silence: { min: 0.6, pad: 0.12, protectAfterQuestion: 1.2 }, pace: "dinamico", zoomMax: 1, fxRate: 0, captionY: 0.76, music: false, sfx: false },
  react: { label: "React", length: { min: 14, max: 60, ideal: 30 }, silence: { min: 1.0, pad: 0.15, protectAfterQuestion: 1.2 }, pace: "calmo", zoomMax: 1, fxRate: 0, captionY: 0.5, music: false, sfx: false },
  gaming: { label: "Multicâmera / gaming", length: { min: 60, max: 170, ideal: 100 }, silence: { min: 0.6, pad: 0.12, protectAfterQuestion: 0 }, pace: "frenetico", zoomMax: 1.8, fxRate: 0.6, captionY: 0.6, music: true, sfx: true },
  autoridade: { label: "Autoridade / vlog", length: { min: 45, max: 140, ideal: 60 }, silence: { min: 0.9, pad: 0.15, protectAfterQuestion: 0 }, pace: "calmo", zoomMax: 1, fxRate: 0, captionY: 0.7, music: false, sfx: false },
  motion: { label: "Motion / UI", length: { min: 15, max: 70, ideal: 45 }, silence: { min: 0.2, pad: 0.04, protectAfterQuestion: 0 }, pace: "dinamico", zoomMax: 1.25, fxRate: 1, captionY: 0.56, music: true, sfx: true },
};

/** The existing looks map to the closest category (their names and UI stay the same). */
const PRESET_CATEGORY: Record<string, Category> = {
  viral: "curiosidade",
  hype: "curiosidade",
  podcast: "podcast",
  storytelling: "podcast",
  educativo: "edutainment",
  noticia: "edutainment",
  gamer: "gaming",
  minimal: "autoridade",
};

export const isCategory = (v: unknown): v is Category => typeof v === "string" && v in CALIBRATION;

/** A project may name its category; otherwise the clip's look decides it. */
export function categoryOf(preset: string | undefined, explicit?: string | null): Category {
  if (isCategory(explicit)) return explicit;
  return PRESET_CATEGORY[preset ?? ""] ?? "curiosidade";
}

export const calibrationFor = (preset: string | undefined, explicit?: string | null) => CALIBRATION[categoryOf(preset, explicit)];

/** Vertical platform UI (TikTok/Reels/Shorts): keep captions out of the top 12% and bottom 22%. */
export const SAFE_ZONE = { top: 0.12, bottom: 0.78 };
