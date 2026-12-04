import { describe, expect, it } from "vitest";
import { bestWindow, cropWidth, detectCam, framingAt, planFraming } from "@/engine/framing";
import type { FaceSample, SaliencySample } from "@/engine/types";

const W169 = 16 / 9;
const W916 = 9 / 16;

/** samples every 1/3 s between a and b */
const times = (a: number, b: number) => Array.from({ length: Math.round((b - a) * 3) }, (_, i) => a + i / 3);
const face = (t: number, x: number, extra: Partial<FaceSample> = {}): FaceSample => ({ t, x, y: 0.4, w: 0.12, h: 0.22, score: 0.9, ...extra });
/** content concentrated around column `at` (0–15), or spread evenly */
const sal = (t: number, at: number | "spread"): SaliencySample => ({ t, cols: Array.from({ length: 16 }, (_, i) => (at === "spread" ? 120 : Math.max(0, 255 - Math.abs(i - at) * 90))) });

const plan = (faces: FaceSample[], saliency: SaliencySample[], extra: { sceneCuts?: number[]; e?: number } = {}) =>
  planFraming({ faces, saliency, sceneCuts: extra.sceneCuts ?? [], ranges: [{ s: 0, e: extra.e ?? 10 }], srcAspect: W169, outAspect: W916 });

describe("enquadramento inteligente 9:16", () => {
  it("16:9 → 9:16 mostra cerca de 32% da largura", () => {
    expect(cropWidth(W169, W916)).toBeCloseTo(0.316, 2);
    expect(cropWidth(W169, W169)).toBe(1);
  });

  it("com rosto: segue o rosto", () => {
    const spans = plan(times(0, 10).map((t) => face(t, 0.7)), times(0, 10).map((t) => sal(t, 11)));
    expect(spans.every((s) => s.mode === "face")).toBe(true);
    expect(spans[0].cx).toBeCloseTo(0.7, 2);
  });

  it("sem rosto e com um elemento principal: segue o elemento (não corta no centro)", () => {
    const spans = plan([], times(0, 10).map((t) => sal(t, 2)));
    expect(spans.map((s) => s.mode)).toEqual(["subject"]);
    expect(spans[0].cx).toBeLessThan(0.3);
  });

  it("sem rosto e conteúdo espalhado (slides, jogo em tela cheia): preserva o quadro inteiro", () => {
    const spans = plan([], times(0, 10).map((t) => sal(t, "spread")));
    expect(spans.map((s) => s.mode)).toEqual(["fit"]);
  });

  it("projeto antigo sem medição e sem rosto: quadro inteiro (nunca o corte cego no centro)", () => {
    expect(plan([], []).map((s) => s.mode)).toEqual(["fit"]);
  });

  it("gameplay com webcam no canto: tela dividida com a caixa da câmera", () => {
    const faces = times(0, 10).map((t) => face(t, 0.86, { y: 0.8, w: 0.06, h: 0.1 }));
    const spans = plan(faces, times(0, 10).map((t) => sal(t, "spread")));
    expect(spans.map((s) => s.mode)).toEqual(["split"]);
    const cam = spans[0].cam!;
    expect(cam.x + cam.w).toBeLessThanOrEqual(1);
    expect(cam.x).toBeGreaterThan(0.6);
  });

  it("duas pessoas afastadas: mostra as duas; próximas: centraliza o grupo", () => {
    const far = times(0, 10).map((t) => face(t, 0.2, { n: 2, x0: 0.15, x1: 0.85 }));
    expect(plan(far, []).map((s) => s.mode)).toEqual(["fit"]);
    const near = times(0, 10).map((t) => face(t, 0.4, { n: 2, x0: 0.4, x1: 0.6 }));
    const s = plan(near, []);
    expect(s[0].mode).toBe("face");
    expect(s[0].cx).toBeCloseTo(0.5, 2);
  });

  it("adapta por cena: rosto na 1ª cena, gameplay espalhado na 2ª (troca seca no corte da fonte)", () => {
    const faces = times(0, 5).map((t) => face(t, 0.5));
    const saliency = [...times(0, 5).map((t) => sal(t, 8)), ...times(5, 10).map((t) => sal(t, "spread"))];
    const spans = plan(faces, saliency, { sceneCuts: [5] });
    expect(spans.map((s) => s.mode)).toEqual(["face", "fit"]);
    const after = framingAt(spans, 5.1)!;
    expect(after.mode).toBe("fit");
    expect(after.prev).toBeUndefined(); // different shots: no blend across the cut
  });

  it("dentro da mesma cena a troca de enquadramento é suave", () => {
    const saliency = [...times(0, 6).map((t) => sal(t, 2)), ...times(6, 12).map((t) => sal(t, "spread"))];
    const spans = plan([], saliency, { e: 12 });
    expect(spans.map((s) => s.mode)).toEqual(["subject", "fit"]);
    const mid = framingAt(spans, spans[1].t0 + 0.2)!;
    expect(mid.prev?.mode).toBe("subject");
    expect(mid.blend).toBeGreaterThan(0);
    expect(mid.blend).toBeLessThan(1);
    expect(framingAt(spans, spans[1].t0 + 1)!.blend).toBe(1);
  });

  it("trechos curtos demais não viram trocas nervosas", () => {
    // 1 s of spread content inside a long subject shot
    const saliency = times(0, 15).map((t) => sal(t, t >= 5 && t < 6 ? "spread" : 3));
    const spans = plan([], saliency, { e: 15 });
    expect(new Set(spans.map((s) => s.mode))).toEqual(new Set(["subject"]));
  });

  it("janela de maior conteúdo", () => {
    const w = bestWindow([0, 0, 0, 10, 10, 0, 0, 0], 0.25);
    expect(w.cx).toBeCloseTo(0.5, 2);
    expect(w.coverage).toBe(1);
  });

  it("rosto grande no centro não é confundido com webcam", () => {
    expect(detectCam(times(0, 3).map((t) => face(t, 0.5, { h: 0.4 })), null)).toBeNull();
  });

  it("react: aceita a webcam maior e menos no canto do react, mas nunca um rosto central grande", () => {
    // webcam box at the top-right, face 30% tall: too big for gameplay rules, typical of a react
    const reactCam = times(0, 3).map((t) => face(t, 0.68, { y: 0.22, h: 0.3 }));
    expect(detectCam(reactCam, null)).toBeNull();
    expect(detectCam(reactCam, null, true)).not.toBeNull();
    expect(detectCam(times(0, 3).map((t) => face(t, 0.5, { h: 0.4 })), null, true)).toBeNull();
  });
});
