import { describe, expect, it } from "vitest";
import { buildScene, drawFrame } from "@/engine/compose";
import type { CaptionFont } from "@/engine/captions";
import { defaultEdits } from "@/engine/presets";
import type { Clip, Project, ProjectSettings, Word } from "@/engine/types";

// a 2D context that records the text drawn (prévia, miniaturas e exportação usam este mesmo drawFrame)
function fakeCtx() {
  const texts: string[] = [];
  const grad = { addColorStop() {} };
  const target: Record<string, unknown> = {
    measureText: (t: string) => ({ width: t.length * 20, actualBoundingBoxAscent: 30, actualBoundingBoxDescent: 8 }),
    fillText: (t: string) => texts.push(t),
    strokeText: () => {},
    createLinearGradient: () => grad,
    createRadialGradient: () => grad,
    getImageData: () => ({ data: new Uint8ClampedArray(4) }),
  };
  const ctx = new Proxy(target, { get: (o, k) => (k in o ? o[k as string] : () => {}), set: (o, k, v) => ((o[k as string] = v), true) });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, texts };
}

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: false, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 5, ...over,
});
const words: Word[] = "isso mudou completamente minha rotina de trabalho".split(" ").map((w, i) => ({ w, s: 1 + i * 0.4, e: 1.35 + i * 0.4 }));
const fonts = new Proxy({}, { get: () => "sans-serif" }) as Record<CaptionFont, string>;

function render(over: Partial<ProjectSettings>, t = 1.5) {
  const st = settings(over);
  const project = { words, silences: [], retakes: [], fillers: [], settings: st, energy: [], faces: [], sceneCuts: [], saliency: [], file: { name: "a.mp4", size: 1, type: "video/mp4", duration: 10, width: 1920, height: 1080 } } as unknown as Project;
  const clip: Clip = { id: "c", start: 0.8, end: 4.2, title: "t", hook: "historia", score: 50, reasons: [], status: "pending", edits: { ...defaultEdits(st, "t"), showHookTitle: false, emphasisCards: false, multicam: false } };
  const scene = buildScene(project, clip, () => 0.5, fonts);
  const { ctx, texts } = fakeCtx();
  drawFrame(ctx, 1080, 1920, null, 1920, 1080, t, scene);
  return { texts: texts.join(" ").toLowerCase(), scene };
}

describe("legenda na prévia e na exportação", () => {
  it("com legendas: a fala aparece no quadro", () => {
    expect(render({}).texts).toMatch(/mudou|isso/);
  });

  it("sem legendas: nenhuma palavra da fala é desenhada e não há som de troca de legenda", () => {
    const { texts, scene } = render({ captions: false });
    for (const w of words) expect(texts).not.toContain(w.w);
    expect(scene.sfx.some((s) => s.kind === "page")).toBe(false);
  });

  it("somente cortes sem legendas: quadro limpo", () => {
    expect(render({ captions: false, editMode: "cuts" }).texts.trim()).toBe("");
  });
});
