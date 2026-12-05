import type { ClipEdits } from "./types";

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

export const captionsOn = (e: Pick<ClipEdits, "captions">) => e.captions !== false;
