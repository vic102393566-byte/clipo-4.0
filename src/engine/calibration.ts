import type { Pace } from "./types";

// Editing calibration per content category.
//
// Two sources, never treated as absolute rules:
//   PRIOR    — the editorial defaults the engine used before (skills + earlier reports)
//   MEASURED — medians of the 43 calibration videos (data/referencias/calibracao.json,
//              docs/motor-de-edicao/analise-53-videos.md); the 10 validation videos are
//              kept out on purpose.
// Each tuned value is a blend that leans on the measurement only as much as the
// sample size (n videos in the category) and the confidence of that measurement
// allow: blend = prior + w·(measured − prior), with w = n/(n+3) × confidence.
// So 10 curiosity videos move a value a lot; 2 gaming videos move it a little.

export type Category = "curiosidade" | "edutainment" | "podcast" | "talkshow" | "react" | "gaming" | "autoridade" | "motion";

export const CATEGORIES: Category[] = ["curiosidade", "podcast", "talkshow", "react", "edutainment", "autoridade", "gaming", "motion"];

/** how much a measurement can be trusted (see docs/motor-de-edicao/metodo-analise.md) */
const CONF = { medido: 1, estimado: 0.75, baixa: 0.4 } as const;

type Measured = {
  n: number;
  duration: number; // medido
  shotMedian: number; // medido (scdet)
  maxStatic: number; // medido: median of the longest shot
  maxPause: number; // estimado: longest pause left in the edit
  captionY: number | null; // estimado
  punchEvery: number | null; // estimado: seconds between punch-ins (null = none seen)
  punchScale: number | null; // baixa confiança
  cutsOnPause: number; // estimado: share of cuts that land on a pause
  tail: number; // estimado: seconds of picture after the last word
  captionBox: number; // estimado: share of videos with a dark box behind the caption
  highlight: number; // estimado: share with a coloured word
  split: number; // estimado: share with a split screen
};

export const MEASURED: Record<Category, Measured> = {
  curiosidade: { n: 10, duration: 51.5, shotMedian: 1.68, maxStatic: 5.31, maxPause: 0.25, captionY: 0.7, punchEvery: null, punchScale: 1.66, cutsOnPause: 0.06, tail: 0.06, captionBox: 1, highlight: 0.2, split: 0 },
  edutainment: { n: 3, duration: 152.5, shotMedian: 3.27, maxStatic: 27.43, maxPause: 0.46, captionY: 0.5, punchEvery: null, punchScale: null, cutsOnPause: 0.71, tail: 2.13, captionBox: 0.33, highlight: 0, split: 0.33 },
  podcast: { n: 6, duration: 95.2, shotMedian: 1.81, maxStatic: 9.85, maxPause: 0.34, captionY: 0.6, punchEvery: 20, punchScale: 1.23, cutsOnPause: 0.24, tail: 0, captionBox: 0.5, highlight: 0, split: 0 },
  talkshow: { n: 6, duration: 46.5, shotMedian: 1.58, maxStatic: 5.47, maxPause: 1.03, captionY: 0.8, punchEvery: 39, punchScale: 1.5, cutsOnPause: 0.46, tail: 0.12, captionBox: 0, highlight: 0.83, split: 0.33 },
  react: { n: 6, duration: 23.4, shotMedian: 3.61, maxStatic: 9.12, maxPause: 0.49, captionY: 0.42, punchEvery: null, punchScale: 1.33, cutsOnPause: 0, tail: 3.27, captionBox: 0, highlight: 0.33, split: 1 },
  gaming: { n: 2, duration: 128.1, shotMedian: 2.78, maxStatic: 15.59, maxPause: 0.74, captionY: null, punchEvery: 35, punchScale: 1.34, cutsOnPause: 0.36, tail: 0.45, captionBox: 0, highlight: 0, split: 0.5 },
  autoridade: { n: 3, duration: 53.8, shotMedian: 6.37, maxStatic: 17.67, maxPause: 0.26, captionY: 0.57, punchEvery: null, punchScale: null, cutsOnPause: 0.34, tail: 0, captionBox: 0, highlight: 0.33, split: 0.33 },
  motion: { n: 7, duration: 48.7, shotMedian: 4.17, maxStatic: 29.03, maxPause: 0.5, captionY: 0.5, punchEvery: null, punchScale: null, cutsOnPause: 0.5, tail: 0.11, captionBox: 0.14, highlight: 0.29, split: 0.43 },
};

type Prior = {
  label: string;
  hint: string;
  length: { min: number; max: number; ideal: number };
  silence: { min: number; pad: number; protectAfterQuestion: number };
  pace: Pace;
  /** editorial median time between visual changes (s) */
  shotMedian: number;
  zoomMax: number;
  fxRate: number;
  captionY: number;
  maxStatic: number; // WATCH framework: a visual change at least every ~8 s
  punchScale: number;
  music: boolean;
  sfx: boolean;
  flash: boolean;
};

const PRIOR: Record<Category, Prior> = {
  curiosidade: { label: "Curiosidade / investigação", hint: "narração rápida sobre imagens", length: { min: 25, max: 65, ideal: 40 }, silence: { min: 0.18, pad: 0.04, protectAfterQuestion: 0 }, pace: "dinamico", shotMedian: 2, zoomMax: 1.25, fxRate: 0.25, captionY: 0.64, maxStatic: 8, punchScale: 1.2, music: true, sfx: true, flash: false },
  edutainment: { label: "Edutainment / notícias", hint: "explica um tema com dados", length: { min: 45, max: 150, ideal: 90 }, silence: { min: 0.45, pad: 0.15, protectAfterQuestion: 0 }, pace: "dinamico", shotMedian: 2, zoomMax: 1.12, fxRate: 0.1, captionY: 0.62, maxStatic: 8, punchScale: 1.12, music: true, sfx: true, flash: false },
  podcast: { label: "Podcast / entrevista", hint: "uma pessoa conta uma história", length: { min: 45, max: 180, ideal: 75 }, silence: { min: 0.4, pad: 0.11, protectAfterQuestion: 0 }, pace: "calmo", shotMedian: 3.2, zoomMax: 1.22, fxRate: 0, captionY: 0.72, maxStatic: 8, punchScale: 1.2, music: false, sfx: false, flash: false },
  talkshow: { label: "Talk show / humor", hint: "conversa, perguntas e risadas", length: { min: 30, max: 70, ideal: 48 }, silence: { min: 0.6, pad: 0.12, protectAfterQuestion: 1.2 }, pace: "dinamico", shotMedian: 2, zoomMax: 1, fxRate: 0, captionY: 0.76, maxStatic: 8, punchScale: 1.15, music: false, sfx: false, flash: false },
  react: { label: "React", hint: "reação a outro vídeo", length: { min: 14, max: 60, ideal: 30 }, silence: { min: 1.0, pad: 0.15, protectAfterQuestion: 1.2 }, pace: "calmo", shotMedian: 3.2, zoomMax: 1, fxRate: 0, captionY: 0.5, maxStatic: 8, punchScale: 1.15, music: false, sfx: false, flash: false },
  gaming: { label: "Gaming / live", hint: "gameplay e câmera", length: { min: 60, max: 170, ideal: 100 }, silence: { min: 0.6, pad: 0.12, protectAfterQuestion: 0 }, pace: "frenetico", shotMedian: 1.4, zoomMax: 1.8, fxRate: 0.6, captionY: 0.6, maxStatic: 8, punchScale: 1.4, music: true, sfx: true, flash: true },
  autoridade: { label: "Autoridade / opinião", hint: "uma pessoa ensina ou opina", length: { min: 45, max: 140, ideal: 60 }, silence: { min: 0.9, pad: 0.15, protectAfterQuestion: 0 }, pace: "calmo", shotMedian: 3.2, zoomMax: 1, fxRate: 0, captionY: 0.7, maxStatic: 8, punchScale: 1.12, music: false, sfx: false, flash: false },
  motion: { label: "Motion / tela", hint: "gravação de tela e gráficos", length: { min: 15, max: 70, ideal: 45 }, silence: { min: 0.2, pad: 0.04, protectAfterQuestion: 0 }, pace: "dinamico", shotMedian: 2, zoomMax: 1.25, fxRate: 1, captionY: 0.56, maxStatic: 8, punchScale: 1.15, music: true, sfx: true, flash: false },
};

/** Vertical platform UI (TikTok/Reels/Shorts): keep captions out of the top 12% and bottom 22%. */
export const SAFE_ZONE = { top: 0.12, bottom: 0.78 };

/** Weight of a measurement: sample size × confidence of the measurement. */
export const weight = (n: number, confidence: number) => (n / (n + 3)) * confidence;
export const blend = (prior: number, measured: number | null, n: number, confidence: number) =>
  measured === null || !Number.isFinite(measured) ? prior : prior + weight(n, confidence) * (measured - prior);

const r2 = (x: number) => Math.round(x * 100) / 100;

export type Calibration = {
  label: string;
  hint: string;
  /** how many reference videos back the numbers, and how much they could move them */
  evidence: { videos: number; weight: number; level: "boa" | "média" | "baixa" };
  /** default clip length when the creator leaves it on "Automático" (seconds) */
  length: { min: number; max: number; ideal: number };
  /** shortest pause removed, speech kept on each side of a cut, and pauses kept after a question (s) */
  silence: { min: number; pad: number; protectAfterQuestion: number };
  pace: Pace;
  /** typical time between visual changes, the longest hold without one (s), and whether cuts favour pauses */
  rhythm: { shotMedian: number; maxStatic: number; preferPauses: boolean };
  /** punch-in on emphasis: how often at most (s, 0 = only when a strong word asks for it) and how close */
  punch: { every: number; scale: number };
  /** largest digital zoom of the virtual camera (1 = never zoom) */
  zoomMax: number;
  /** 0..1 share of the director's animated transitions kept (0 = hard cuts only) */
  fxRate: number;
  /** flashes and similar effects: only where the category uses them */
  flash: boolean;
  /**
   * two-layer captions (multicam/gaming references): the small caption keeps running
   * and the peak word pops giant and colored above it, instead of a card replacing it
   */
  layered: boolean;
  /** preferred caption centre (fraction of the frame height) on a vertical frame */
  captionY: number;
  /** look most of the category's references use (a hint: the creator's choice always wins) */
  captionLook: "caixa" | "destaque" | "livre";
  /** split screen (webcam + content) when a webcam is found */
  preferSplit: boolean;
  /** picture kept after the last word: reactions and music beats in react/edutainment (s) */
  tail: number;
  music: boolean;
  sfx: boolean;
};

function build(cat: Category): Calibration {
  const p = PRIOR[cat];
  const m = MEASURED[cat];
  const est = CONF.estimado;
  const ideal = Math.round(blend(p.length.ideal, m.duration, m.n, CONF.medido));
  const punchScale = Math.min(Math.max(1, p.zoomMax), r2(blend(p.punchScale, m.punchScale, m.n, CONF.baixa)));
  const maxStatic = r2(Math.max(4, blend(p.maxStatic, m.maxStatic, m.n, CONF.medido)));
  return {
    label: p.label,
    hint: p.hint,
    evidence: { videos: m.n, weight: r2(weight(m.n, 1)), level: m.n >= 6 ? "boa" : m.n >= 4 ? "média" : "baixa" },
    length: { min: p.length.min, max: Math.max(p.length.max, Math.ceil(ideal * 1.3)), ideal: Math.max(ideal, p.length.min) },
    silence: {
      min: r2(Math.max(0.15, blend(p.silence.min, m.maxPause, m.n, est))),
      pad: p.silence.pad,
      // talk shows and reacts keep the beat after a question (measured: pauses up to ~1 s stay)
      protectAfterQuestion: p.silence.protectAfterQuestion ? r2(Math.max(p.silence.protectAfterQuestion, m.maxPause)) : 0,
    },
    // podcasts were "calm" by assumption; measured shots last 1.8 s (jump cuts + punch-ins)
    pace: m.n >= 4 && m.shotMedian < 2.2 && p.pace === "calmo" ? "dinamico" : p.pace,
    rhythm: {
      shotMedian: r2(Math.min(maxStatic / 2, blend(p.shotMedian, m.shotMedian, m.n, CONF.medido))),
      maxStatic,
      preferPauses: m.cutsOnPause >= 0.4,
    },
    punch: { every: m.punchEvery ? Math.round(blend(30, m.punchEvery, m.n, est)) : 0, scale: punchScale },
    zoomMax: p.zoomMax,
    fxRate: p.fxRate,
    flash: p.flash,
    layered: cat === "gaming",
    captionY: r2(Math.min(SAFE_ZONE.bottom - 0.02, Math.max(SAFE_ZONE.top + 0.2, blend(p.captionY, m.captionY, m.n, est)))),
    captionLook: m.captionBox >= 0.6 ? "caixa" : m.highlight >= 0.6 ? "destaque" : "livre",
    preferSplit: m.split >= 0.6 && m.n >= 4,
    tail: r2(Math.min(3, Math.max(0.25, blend(0.25, m.tail, m.n, est)))),
    music: p.music,
    sfx: p.sfx,
  };
}

export const CALIBRATION: Record<Category, Calibration> = Object.fromEntries(
  (Object.keys(PRIOR) as Category[]).map((c) => [c, build(c)]),
) as Record<Category, Calibration>;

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
  clean: "autoridade",
  dynamic: "curiosidade",
};

/** Caption style suggested when the creator picks a category (they can still change it). */
export const CATEGORY_CAPTION_STYLE: Record<Category, string> = {
  curiosidade: "faixa-preta",
  edutainment: "marca-texto",
  podcast: "faixa-preta",
  talkshow: "empresario",
  react: "marca-texto",
  gaming: "gamer",
  autoridade: "classico",
  motion: "minimal",
};

export const isCategory = (v: unknown): v is Category => typeof v === "string" && v in PRIOR;

/** A project may name its category; otherwise the clip's look decides it. */
export function categoryOf(preset: string | undefined, explicit?: string | null): Category {
  if (isCategory(explicit)) return explicit;
  return PRESET_CATEGORY[preset ?? ""] ?? "curiosidade";
}

export const calibrationFor = (preset: string | undefined, explicit?: string | null) => CALIBRATION[categoryOf(preset, explicit)];
