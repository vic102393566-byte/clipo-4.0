import { calibrationFor } from "./calibration";
import { styleById } from "./captions";
import { editModeById, withCaptions } from "./editModes";
import type { ClipEdits, FilterId, HookStyle, Pace, ProjectSettings, SfxPack, Transition, ZoomMode } from "./types";

// An edit preset is a whole "look": captions, camera, transitions, sound and color.

export type EditPreset = {
  id: string;
  name: string;
  description: string;
  captionStyle: string;
  zoomMode: ZoomMode;
  zoomStrength: number;
  pace: Pace;
  multicam: boolean;
  emphasisCards: boolean;
  stickers: boolean;
  transition: Transition;
  sfx: SfxPack;
  filter: FilterId;
  vignette: boolean;
  grain: boolean;
  hookStyle: HookStyle;
  keywordHighlight: boolean;
  emojis: boolean;
  progressBar: boolean;
  music: string | null;
};

export const EDIT_PRESETS: EditPreset[] = [
  {
    id: "viral",
    name: "Viral dinâmico",
    description: "Câmera virtual com ~20 trocas por minuto, frases de impacto, emojis, sons e trilha trap",
    captionStyle: "marca-texto",
    zoomMode: "punch",
    zoomStrength: 0.6,
    pace: "dinamico",
    multicam: true,
    emphasisCards: true,
    stickers: true,
    transition: "flash",
    sfx: "viral",
    filter: "vibrante",
    vignette: false,
    grain: false,
    hookStyle: "label",
    keywordHighlight: true,
    emojis: false,
    progressBar: true,
    music: "trap",
  },
  {
    id: "hype",
    name: "Hype máximo",
    description: "Ritmo frenético, soco de zoom nas palavras fortes, phonk e efeitos em tudo",
    captionStyle: "bomba",
    zoomMode: "mix",
    zoomStrength: 1,
    pace: "frenetico",
    multicam: true,
    emphasisCards: true,
    stickers: true,
    transition: "flash",
    sfx: "viral",
    filter: "vibrante",
    vignette: false,
    grain: false,
    hookStyle: "sticker",
    keywordHighlight: true,
    emojis: true,
    progressBar: true,
    music: "phonk",
  },
  {
    id: "podcast",
    name: "Podcast limpo",
    description: "Cortes calmos entre ângulos, etiqueta de gancho e lo-fi baixinho",
    captionStyle: "karaoke",
    zoomMode: "push",
    zoomStrength: 0.35,
    pace: "calmo",
    multicam: true,
    emphasisCards: true,
    stickers: false,
    transition: "none",
    sfx: "off",
    filter: "natural",
    vignette: false,
    grain: false,
    hookStyle: "label",
    keywordHighlight: false,
    emojis: false,
    progressBar: true,
    music: "lofi",
  },
  {
    id: "storytelling",
    name: "Storytelling",
    description: "Cor de cinema, vinheta, cortes calmos e trilha cinematográfica",
    captionStyle: "cinema-serif",
    zoomMode: "push",
    zoomStrength: 0.5,
    pace: "calmo",
    multicam: true,
    emphasisCards: true,
    stickers: false,
    transition: "fade",
    sfx: "suave",
    filter: "cinema",
    vignette: true,
    grain: true,
    hookStyle: "minimal",
    keywordHighlight: false,
    emojis: false,
    progressBar: false,
    music: "cinematico",
  },
  {
    id: "educativo",
    name: "Educativo",
    description: "Listas na tela (#1, #2), palavras-chave em destaque e trilha leve",
    captionStyle: "empresario",
    zoomMode: "emphasis",
    zoomStrength: 0.6,
    pace: "dinamico",
    multicam: true,
    emphasisCards: true,
    stickers: true,
    transition: "zoom",
    sfx: "suave",
    filter: "natural",
    vignette: false,
    grain: false,
    hookStyle: "banner",
    keywordHighlight: true,
    emojis: true,
    progressBar: true,
    music: "leve",
  },
  {
    id: "gamer",
    name: "Gamer",
    description: "Neon, glitch nos cortes, ritmo frenético e phonk",
    captionStyle: "gamer-neon",
    zoomMode: "mix",
    zoomStrength: 0.8,
    pace: "frenetico",
    multicam: true,
    emphasisCards: true,
    stickers: true,
    transition: "glitch",
    sfx: "gamer",
    filter: "drama",
    vignette: true,
    grain: false,
    hookStyle: "neon",
    keywordHighlight: true,
    emojis: false,
    progressBar: true,
    music: "phonk",
  },
  {
    id: "noticia",
    name: "Notícia",
    description: "Manchete no topo, chicote nos cortes e pulso de notícia",
    captionStyle: "jornal",
    zoomMode: "off",
    zoomStrength: 0.3,
    pace: "dinamico",
    multicam: true,
    emphasisCards: true,
    stickers: false,
    transition: "whip",
    sfx: "suave",
    filter: "frio",
    vignette: false,
    grain: false,
    hookStyle: "headline",
    keywordHighlight: false,
    emojis: false,
    progressBar: true,
    music: "pulso",
  },
  {
    id: "minimal",
    name: "Minimalista",
    description: "Só a fala e uma legenda limpa, sem efeitos",
    captionStyle: "minimal",
    zoomMode: "off",
    zoomStrength: 0.2,
    pace: "calmo",
    multicam: false,
    emphasisCards: false,
    stickers: false,
    transition: "none",
    sfx: "off",
    filter: "natural",
    vignette: false,
    grain: false,
    hookStyle: "minimal",
    keywordHighlight: false,
    emojis: false,
    progressBar: false,
    music: null,
  },
];

/** Additional looks adapted from a professional editor's method (docs/motor-de-edicao/skills-editor-video.md). */
EDIT_PRESETS.push({
  id: "clean",
  name: "Clean — elegante",
  description: "Foco na pessoa e na mensagem: zoom discreto a cada emenda, legenda central com a palavra-chave em itálico, final seco",
  captionStyle: "clean",
  zoomMode: "cut",
  zoomStrength: 1,
  pace: "calmo",
  multicam: false,
  emphasisCards: false,
  stickers: false,
  transition: "none",
  sfx: "off",
  filter: "natural",
  vignette: false,
  grain: false,
  hookStyle: "minimal",
  keywordHighlight: true,
  emojis: false,
  progressBar: false,
  music: null,
});

EDIT_PRESETS.push({
  id: "dynamic",
  name: "Dynamic — cinematográfico",
  description: "Frase montada palavra a palavra, palavra-chave em laranja, palavras gigantes em negativo ou com eco, zoom radial nas viradas e câmera virtual por cena",
  captionStyle: "dynamic",
  zoomMode: "mix",
  zoomStrength: 0.7,
  pace: "dinamico",
  multicam: true,
  emphasisCards: true,
  stickers: false,
  transition: "radial",
  sfx: "viral",
  filter: "natural",
  vignette: false,
  grain: false,
  hookStyle: "label",
  keywordHighlight: true,
  emojis: false,
  progressBar: false,
  music: null,
});

export const presetById = (id: string) => EDIT_PRESETS.find((p) => p.id === id) ?? EDIT_PRESETS[0];

export function applyPreset(edits: ClipEdits, id: string): ClipEdits {
  const p = presetById(id);
  return {
    ...edits,
    preset: p.id,
    captionStyle: p.captionStyle,
    wordsPerPage: styleById(p.captionStyle).words,
    zoomMode: p.zoomMode,
    zoomStrength: p.zoomStrength,
    pace: p.pace,
    multicam: p.multicam,
    emphasisCards: p.emphasisCards,
    stickers: p.stickers,
    transition: p.transition,
    sfx: p.sfx,
    filter: p.filter,
    vignette: p.vignette,
    grain: p.grain,
    hookStyle: p.hookStyle,
    showHookTitle: true,
    keywordHighlight: p.keywordHighlight,
    emojis: p.emojis,
    progressBar: p.progressBar,
    music: { ...edits.music, track: p.music, url: undefined, label: undefined },
  };
}

/** Stable seed from the clip title (FNV-1a). */
export function seedFrom(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return (h >>> 0) % 1e9 || 7;
}

export function defaultEdits(settings: ProjectSettings, title: string): ClipEdits {
  const base: ClipEdits = {
    format: settings.format,
    preset: settings.editPreset || "viral",
    captionStyle: settings.captionStyle,
    captionY: settings.format === "16:9" ? 0.8 : 0.68,
    captionScale: 1,
    wordsPerPage: styleById(settings.captionStyle).words,
    uppercase: true,
    emojis: false,
    keywordHighlight: true,
    hookTitle: title,
    showHookTitle: true,
    hookStyle: "card",
    layout: "fill",
    reframe: settings.faceTracking ? "auto" : "center",
    manualX: 0.5,
    zoomMode: "punch",
    zoomStrength: 0.6,
    multicam: true,
    pace: "dinamico",
    emphasisCards: true,
    stickers: true,
    beatSync: true,
    // deterministic: the same clip gets the same edit; "Variar" in the editor changes it on purpose
    seed: seedFrom(title),
    voice: null,
    transition: "flash",
    sfx: "viral",
    filter: "vibrante",
    vignette: false,
    grain: false,
    removeSilence: settings.removeSilence,
    minSilence: 0.45,
    progressBar: true,
    // optional: on only when the creator wrote their own CTA (brand kit) or a template turns it on
    cta: { enabled: Boolean(settings.cta), text: settings.cta || "Siga para mais dicas", style: "pill" },
    music: { track: null, volume: 0.18, duck: true },
    wordEdits: {},
    hiddenWords: [],
    trimStart: 0,
    trimEnd: 0,
    manualCuts: [],
    splits: [],
    censor: { text: false, audio: "off" },
  };
  const preset = applyPreset(base, base.preset);
  // the content category tunes silences, caption position and the sound bed (docs/motor-de-edicao)
  const cal = calibrationFor(preset.preset, settings.category);
  const withPreset: ClipEdits = {
    ...preset,
    captionY: cal.captionY,
    minSilence: cal.silence.min,
    pace: cal.pace,
    music: cal.music ? preset.music : { ...preset.music, track: null },
    sfx: cal.sfx ? preset.sfx : "off",
    transition: cal.fxRate === 0 ? "none" : preset.transition,
  };
  // the caption style picked on the upload screen wins over the preset's,
  // and a style learned from a reference video wins over both
  const o = settings.styleOverrides ?? {};
  const full: ClipEdits = {
    ...withPreset,
    captionStyle: settings.captionStyle,
    wordsPerPage: styleById(settings.captionStyle).words,
    ...o,
    hookTitle: title,
    format: settings.format,
    captionY: settings.format === "16:9" ? 0.8 : (o.captionY ?? withPreset.captionY),
    cta: o.cta ? { ...withPreset.cta, ...o.cta } : withPreset.cta,
    music: { ...withPreset.music, ...(o.music ?? {}) },
  };
  // the edit mode and the captions switch are the creator's explicit choices: applied last
  return withCaptions(editModeById(settings.editMode).apply(full), settings.captions);
}

/** Projects saved by older versions miss newer fields: fill them in. */
export function migrateEdits(e: Partial<ClipEdits> & { zoomPunch?: boolean; sfx?: unknown }): ClipEdits {
  const legacyZoom = typeof e.zoomPunch === "boolean" ? (e.zoomPunch ? "punch" : "off") : undefined;
  const sfx = typeof e.sfx === "string" ? (e.sfx as SfxPack) : e.sfx === true ? "viral" : "off";
  // optional fields (caption position and language, hook placement, captions on/off…) are kept as saved
  const rest: Partial<ClipEdits> & { zoomPunch?: boolean } = { ...e };
  delete rest.zoomPunch;
  return {
    ...rest,
    format: e.format ?? "9:16",
    preset: e.preset ?? "viral",
    captionStyle: e.captionStyle ?? "marca-texto",
    captionY: e.captionY ?? 0.68,
    captionScale: e.captionScale ?? 1,
    wordsPerPage: e.wordsPerPage ?? 3,
    uppercase: e.uppercase ?? true,
    emojis: e.emojis ?? false,
    keywordHighlight: e.keywordHighlight ?? true,
    hookTitle: e.hookTitle ?? "",
    showHookTitle: e.showHookTitle ?? true,
    hookStyle: e.hookStyle ?? "card",
    layout: e.layout ?? "fill",
    background: e.background,
    reframe: e.reframe ?? "auto",
    manualX: e.manualX ?? 0.5,
    zoomMode: e.zoomMode ?? legacyZoom ?? "punch",
    zoomStrength: e.zoomStrength ?? 0.6,
    multicam: e.multicam ?? true,
    pace: e.pace ?? "dinamico",
    emphasisCards: e.emphasisCards ?? true,
    stickers: e.stickers ?? true,
    beatSync: e.beatSync ?? true,
    seed: e.seed ?? 7,
    voice: e.voice ?? null,
    transition: e.transition ?? "flash",
    sfx,
    filter: e.filter ?? "natural",
    vignette: e.vignette ?? false,
    grain: e.grain ?? false,
    removeSilence: e.removeSilence ?? true,
    minSilence: e.minSilence ?? 0.45,
    progressBar: e.progressBar ?? true,
    cta: e.cta ?? { enabled: true, text: "Siga para mais dicas", style: "pill" },
    music: e.music ?? { track: null, volume: 0.18, duck: true },
    wordEdits: e.wordEdits ?? {},
    hiddenWords: e.hiddenWords ?? [],
    trimStart: e.trimStart ?? 0,
    trimEnd: e.trimEnd ?? 0,
    manualCuts: e.manualCuts ?? [],
    splits: e.splits ?? [],
    censor: e.censor ?? { text: false, audio: "off" },
  };
}
