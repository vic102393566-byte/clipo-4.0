import { describe, expect, it } from "vitest";
import { isSmallWord, keyIndexes, styleById, type CaptionFont } from "@/engine/captions";
import { categoryOf } from "@/engine/calibration";
import { buildScene, cutZoom, drawFrame, typeLook } from "@/engine/compose";
import { defaultEdits, EDIT_PRESETS, migrateEdits } from "@/engine/presets";
import type { Clip, Project, ProjectSettings, Word } from "@/engine/types";

// a 2D context that records each text drawn, with the font and alpha it was drawn in
function fakeCtx() {
  const draws: { text: string; font: string; alpha: number; filter: string; gco: string }[] = [];
  const rects: { alpha: number; gco: string; fill: string }[] = [];
  const grad = { addColorStop() {} };
  const stack: Record<string, unknown>[] = [];
  const state: Record<string, unknown> = { font: "", globalAlpha: 1, filter: "none", globalCompositeOperation: "source-over", fillStyle: "#000" };
  const target: Record<string, unknown> = {
    measureText: (t: string) => ({ width: t.length * 20 }),
    fillText: (t: string) => draws.push({ text: t, font: String(state.font), alpha: Number(state.globalAlpha), filter: String(state.filter), gco: String(state.globalCompositeOperation) }),
    fillRect: () => rects.push({ alpha: Number(state.globalAlpha), gco: String(state.globalCompositeOperation), fill: String(state.fillStyle) }),
    strokeText: () => {},
    save: () => stack.push({ ...state }),
    restore: () => Object.assign(state, stack.pop() ?? {}),
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  const ctx = new Proxy(target, {
    get: (o, k) => (k in state ? state[k as string] : k in o ? o[k as string] : () => {}),
    set: (o, k, v) => ((state[k as string] = v), true),
    has: (o, k) => k in state || k in o,
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, draws, rects };
}

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: false, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 5, ...over,
});
const fonts = new Proxy({}, { get: (_, k) => `font-${String(k)}` }) as Record<CaptionFont, string>;
const words: Word[] = "isso mudou o segredo da minha rotina de trabalho".split(" ").map((w, i) => ({ w, s: 1 + i * 0.4, e: 1.35 + i * 0.4 }));

function render(over: Partial<ProjectSettings>, t: number, edits: Partial<Clip["edits"]> = {}, silences: { s: number; e: number }[] = []) {
  const st = settings(over);
  const project = { words, silences, retakes: [], fillers: [], settings: st, energy: [], faces: [], sceneCuts: [], saliency: [], file: { name: "a.mp4", size: 1, type: "video/mp4", duration: 10, width: 1920, height: 1080 } } as unknown as Project;
  const clip: Clip = { id: "c", start: 0.8, end: 4.2, title: "t", hook: "historia", score: 50, reasons: [], status: "pending", edits: { ...defaultEdits(st, "t"), showHookTitle: false, ...edits } };
  const scene = buildScene(project, clip, () => 0.5, fonts);
  const f = fakeCtx();
  drawFrame(f.ctx, 1080, 1920, null, 1920, 1080, t, scene);
  return { ...f, scene, clip };
}

const clean = { editPreset: "clean", captionStyle: "clean" } as const;

describe("estilo Clean", () => {
  it("é um estilo a mais: os existentes continuam registrados", () => {
    const ids = EDIT_PRESETS.map((p) => p.id);
    for (const id of ["viral", "hype", "podcast", "storytelling", "educativo", "gamer", "noticia", "minimal", "clean"]) expect(ids).toContain(id);
    expect(categoryOf("clean")).toBe("autoridade");
  });

  it("poucos elementos: sem cartões, figurinhas, transições, sons, barra ou filtro forte; áudio no modo do cliente", () => {
    const e = defaultEdits(settings(clean), "t");
    expect(e.zoomMode).toBe("cut");
    expect(e.multicam).toBe(false);
    expect(e.emphasisCards).toBe(false);
    expect(e.stickers).toBe(false);
    expect(e.transition).toBe("none");
    expect(e.sfx).toBe("off");
    expect(e.progressBar).toBe(false);
    expect(e.music.track).toBeNull();
    expect(e.audioMode).toBeUndefined(); // "Original" continues to be the default; the creator decides
  });

  it("zoom discreto alternado a cada emenda, no máximo 1,12×", () => {
    expect(cutZoom(0, 1)).toBe(1);
    expect(cutZoom(1, 1)).toBeCloseTo(1.12, 6);
    expect(cutZoom(2, 1)).toBe(1);
    expect(cutZoom(3, 5)).toBeCloseTo(1.12, 6);
  });

  it("a frase se monta palavra a palavra; nada além do que já foi dito", () => {
    const { draws } = render(clean, 1.45);
    const shown = draws.map((d) => d.text.toLowerCase());
    expect(shown).toContain("isso");
    expect(shown).toContain("mudou");
    expect(shown).not.toContain("rotina");
  });

  it("a palavra que acabou de entrar está a meio caminho (entra suave), a anterior já inteira", () => {
    const { draws } = render(clean, 1.43);
    const mudou = draws.find((d) => d.text.toLowerCase() === "mudou")!;
    const isso = draws.find((d) => d.text.toLowerCase() === "isso")!;
    expect(mudou.alpha).toBeGreaterThan(0);
    expect(mudou.alpha).toBeLessThan(1);
    expect(isso.alpha).toBe(1);
  });

  it("no máximo uma palavra-chave por bloco, em serif itálico", () => {
    expect([...keyIndexes([{ key: true }, {}, { key: true }], 1)]).toEqual([0]);
    expect([...keyIndexes([{ key: true }, {}, { key: true }])]).toEqual([0, 2]);
    const st = styleById("clean");
    expect(st.keyFont?.italic).toBe(true);
    expect(st.keyFont?.font).toBe("playfair");
    const { draws } = render(clean, 2.4, { keywordHighlight: true });
    const italic = draws.filter((d) => d.font.includes("italic"));
    expect(italic.map((d) => d.text.toLowerCase())).toEqual(["segredo"]);
    expect(italic[0].font).toContain("font-playfair");
  });

  it("conectivos menores, palavras de sentido no tamanho normal", () => {
    expect(isSmallWord("de")).toBe(true);
    expect(isSmallWord("que,")).toBe(true);
    expect(isSmallWord("rotina")).toBe(false);
  });

  it("'Sem legendas' vale também no Clean", () => {
    const { draws } = render({ ...clean, captions: false }, 2.5);
    for (const w of words) expect(draws.map((d) => d.text.toLowerCase())).not.toContain(w.w);
  });

  it("projetos antigos mantêm o estilo salvo", () => {
    const old = migrateEdits({ ...defaultEdits(settings(), "t"), zoomMode: "punch" });
    expect(old.zoomMode).toBe("punch");
    expect(old.captionStyle).toBe("marca-texto");
  });
});

const dynamic = { editPreset: "dynamic", captionStyle: "dynamic" } as const;
// a cut between every pair of words (the gaps are tiny, but long enough to be removed): every cut gets the transition
const PAUSES = words.slice(1).map((w, i) => ({ s: words[i].e - 0.1, e: w.s + 0.1 }));

describe("estilo Dynamic", () => {
  it("registrado como estilo adicional, com câmera virtual e zoom radial", () => {
    const e = defaultEdits(settings(dynamic), "t");
    expect(EDIT_PRESETS.map((p) => p.id)).toContain("dynamic");
    expect(e.captionStyle).toBe("dynamic");
    expect(e.multicam).toBe(true);
    expect(e.emphasisCards).toBe(true);
    expect(styleById("dynamic").keyword).toBe("#FC7400");
    expect(e.captionLanguage).toBeUndefined(); // legenda bilíngue nunca é ligada sozinha
  });

  it("a frase se monta da esquerda para a direita", () => {
    const { draws } = render(dynamic, 1.45, { multicam: false, emphasisCards: false });
    const shown = draws.map((d) => d.text.toLowerCase());
    expect(shown).toContain("isso");
    expect(shown).not.toContain("rotina");
  });

  it("palavra grande em negativo (modo Diferença) ou com eco, sempre a mesma sequência", () => {
    const base = render(dynamic, 1, { multicam: false }).scene;
    expect(typeLook(base, { t0: 1.0 })).toBe("negative");
    expect(typeLook(base, { t0: 1.1 })).toBe("echo");
    expect(typeLook(render(clean, 1).scene, { t0: 1 })).toBeNull();
  });

  it("'Sem legendas' vale também no Dynamic (nem frases de impacto)", () => {
    const { draws } = render({ ...dynamic, captions: false }, 2.5);
    for (const w of words) expect(draws.map((d) => d.text.toLowerCase())).not.toContain(w.w);
  });

  it("flashes podem ser desligados: nenhum retângulo branco no quadro", () => {
    for (let t = 1; t < 4.2; t += 0.05) {
      const { rects } = render(dynamic, t, { transition: "flash", flashes: false, multicam: false, removeSilence: true, minSilence: 0.01 }, PAUSES);
      expect(rects.some((r) => /rgba\(255,255,255/.test(r.fill))).toBe(false);
    }
  });
});

describe("flashes: controle positivo", () => {
  it("com flashes ligados e transição flash, algum quadro pisca (o teste acima não é vazio)", () => {
    let seen = false;
    for (let t = 1; t < 4.2 && !seen; t += 0.02) {
      const { rects } = render(dynamic, t, { transition: "flash", multicam: false, removeSilence: true, minSilence: 0.01 }, PAUSES);
      seen = rects.some((r) => /rgba\(255,255,255/.test(r.fill));
    }
    expect(seen).toBe(true);
  });
});
