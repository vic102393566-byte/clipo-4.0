import type { Candidate } from "./hooks";
import type { ClipEdits, Project, ProjectSettings } from "./types";

// Edit modes chosen on the create screen. Each mode is a pure step applied to
// the edits a clip would otherwise get (preset + category + reference video),
// so a new mode is one entry in EDIT_MODES — nothing else needs to change.
// The creator can still turn any effect back on in the editor.

export type EditModeId = "full" | "cuts";

export type EditMode = {
  id: EditModeId;
  name: string;
  hint: string;
  apply: (e: ClipEdits) => ClipEdits;
};

export const EDIT_MODES: EditMode[] = [
  {
    id: "full",
    name: "Edição inteligente completa",
    hint: "cortes, câmera, zooms, transições, efeitos, sons e música",
    apply: (e) => e,
  },
  {
    id: "cuts",
    name: "Somente cortes inteligentes",
    hint: "escolhe e enquadra os melhores trechos, sem efeitos adicionais",
    apply: (e) => ({
      ...e,
      // framing (vertical crop / face tracking) stays: it is not an effect, the clip needs it
      zoomMode: "off",
      multicam: false,
      emphasisCards: false,
      stickers: false,
      emojis: false,
      beatSync: false,
      transition: "none",
      sfx: "off",
      filter: "natural",
      vignette: false,
      grain: false,
      progressBar: false,
      showHookTitle: false,
      music: { ...e.music, track: null, url: undefined, label: undefined },
      voice: null,
    }),
  },
];

export const editModeById = (id: string | undefined): EditMode => EDIT_MODES.find((m) => m.id === id) ?? EDIT_MODES[0];

/** Captions off: the clip is rendered without the caption layer (and its page sounds). */
export function withCaptions(e: ClipEdits, on: boolean | undefined): ClipEdits {
  return on === false ? { ...e, captions: false, emphasisCards: false } : e;
}

/**
 * Everything that shortens or adds to the video is off (pause, filler and retake removal, captions and
 * effects): the creator wants the original back, so the clip is the whole source, start to end, with no
 * segment chosen and no automatic cut. Framing to the chosen format and the audio/image quality stay.
 */
export function keepsOriginal(s: Pick<ProjectSettings, "removeSilence" | "removeFillers" | "removeRetakes" | "captions" | "editMode">) {
  return !s.removeSilence && !s.removeFillers && !s.removeRetakes && s.captions === false && editModeById(s.editMode).id === "cuts";
}

/** Clip edits of the original: no automatic cut of any kind, even if a preset or template asks for one. */
export function originalEdits(e: ClipEdits): ClipEdits {
  return { ...e, removeSilence: false, trimStart: 0, trimEnd: 0, manualCuts: [], splits: [], showHookTitle: false };
}

/** The whole source as one clip (original mode): nothing chosen, nothing cut. */
export function originalCandidate(duration: number, name: string, words: Project["words"]): Candidate {
  return {
    start: 0,
    end: duration,
    title: name.replace(/\.[^.]+$/, "") || "Vídeo original",
    hook: "historia",
    score: 0,
    scoreInfo: { total: 0, breakdown: { hook: 0, clarity: 0, value: 0, pace: 0, fit: 0 }, source: "regras", strengths: ["vídeo original inteiro, sem cortes"], weaknesses: [] },
    reasons: ["vídeo original inteiro, sem cortes"],
    text: words.map((w) => w.w).join(" "),
  };
}

export const captionsOn = (e: Pick<ClipEdits, "captions">) => e.captions !== false;
