import { describe, expect, it } from "vitest";
import { captionsOn, EDIT_MODES, editModeById } from "@/engine/editModes";
import { defaultEdits, migrateEdits } from "@/engine/presets";
import type { ProjectSettings } from "@/engine/types";

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: true, removeFillers: true, removeRetakes: true, keywords: "", maxClips: 5, ...over,
});

describe("tipo de edição na criação", () => {
  it("padrão é a edição inteligente completa (nada muda para quem não escolhe)", () => {
    expect(editModeById(undefined).id).toBe("full");
    expect(defaultEdits(settings(), "t")).toEqual(defaultEdits(settings({ editMode: "full" }), "t"));
  });

  it("somente cortes: sem efeitos, mas com enquadramento, corte de silêncio e legenda", () => {
    const e = defaultEdits(settings({ editMode: "cuts" }), "t");
    expect(e).toMatchObject({ zoomMode: "off", multicam: false, emphasisCards: false, stickers: false, emojis: false, transition: "none", sfx: "off", filter: "natural", vignette: false, grain: false, progressBar: false, showHookTitle: false, voice: null });
    expect(e.music.track).toBeNull();
    expect(e.reframe).toBe("auto");
    expect(e.removeSilence).toBe(true);
    expect(captionsOn(e)).toBe(true);
  });

  it("o modo vale também sobre o estilo aprendido do vídeo de referência", () => {
    const ref = settings({ editMode: "cuts", styleOverrides: { transition: "glitch", zoomMode: "mix", sfx: "gamer", captionY: 0.6 } });
    const e = defaultEdits(ref, "t");
    expect(e.transition).toBe("none");
    expect(e.zoomMode).toBe("off");
    expect(e.captionY).toBe(0.6); // o visual da legenda aprendido continua
    expect(defaultEdits({ ...ref, editMode: "full" }, "t").transition).toBe("glitch");
  });

  it("cada modo novo é só uma entrada na lista", () => {
    for (const m of EDIT_MODES) expect(typeof m.apply).toBe("function");
    expect(new Set(EDIT_MODES.map((m) => m.id)).size).toBe(EDIT_MODES.length);
  });
});

describe("cortes sem legenda", () => {
  it("desligada na criação: o corte sai sem legenda nem cartões de frase", () => {
    const e = defaultEdits(settings({ captions: false }), "t");
    expect(captionsOn(e)).toBe(false);
    expect(e.emphasisCards).toBe(false);
  });

  it("combina com somente cortes", () => {
    const e = defaultEdits(settings({ captions: false, editMode: "cuts" }), "t");
    expect(captionsOn(e)).toBe(false);
    expect(e.zoomMode).toBe("off");
  });

  it("a escolha sobrevive a salvar e abrir o projeto (com os outros ajustes opcionais)", () => {
    const e = { ...defaultEdits(settings({ captions: false }), "t"), captionX: 0.4, captionLanguage: "en", hookScale: 1.3, smartFrame: false };
    const back = migrateEdits(JSON.parse(JSON.stringify(e)));
    expect(back.captions).toBe(false);
    expect(back.captionX).toBe(0.4);
    expect(back.captionLanguage).toBe("en");
    expect(back.hookScale).toBe(1.3);
    expect(back.smartFrame).toBe(false);
    expect("zoomPunch" in migrateEdits({ zoomPunch: true })).toBe(false);
  });
});
