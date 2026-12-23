import { describe, expect, it } from "vitest";
import { cropPath, faceYPath, framingBudget } from "@/engine/face";
import { planFraming, wideWidth } from "@/engine/framing";
import { dropIsolated, foregroundRegion, smoothTrack } from "@/engine/subjects";
import type { FaceSample, SaliencySample, SubjectSample } from "@/engine/types";

// Phase 1 of the 9:16 reframing: small faces and webcams, bodies and visual regions (animation without a
// human face), a safe wide framing at low confidence, a calm camera, and no false faces.

const W169 = 16 / 9;
const W916 = 9 / 16;
const times = (a: number, b: number) => Array.from({ length: Math.round((b - a) * 3) }, (_, i) => a + i / 3);
const face = (t: number, x: number, extra: Partial<FaceSample> = {}): FaceSample => ({ t, x, y: 0.4, w: 0.12, h: 0.22, score: 0.9, ...extra });
const spread = (t: number): SaliencySample => ({ t, cols: Array.from({ length: 16 }, () => 120) });
const plan = (faces: FaceSample[], saliency: SaliencySample[], subjects: SubjectSample[] = [], sceneCuts: number[] = []) =>
  planFraming({ faces, saliency, sceneCuts, ranges: [{ s: 0, e: 10 }], srcAspect: W169, outAspect: W916, subjects });

/** a flat-colour frame (sky) with a coloured character at x0..x1 (share of the width) */
function frame(w: number, h: number, x0: number, x1: number, y0 = 0.25, y1 = 0.9) {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const inside = x >= x0 * w && x < x1 * w && y >= y0 * h && y < y1 * h;
      px[i] = inside ? 200 + ((x * 7) % 40) : 110;
      px[i + 1] = inside ? 60 : 170;
      px[i + 2] = inside ? 90 : 230;
      px[i + 3] = 255;
    }
  return px;
}

describe("região em destaque (anime e animação, sem rosto humano)", () => {
  it("acha o personagem contra o fundo liso, à direita", () => {
    const r = foregroundRegion(frame(48, 27, 0.6, 0.8), 48, 27);
    expect(r).not.toBeNull();
    expect(r!.x).toBeGreaterThan(0.6);
    expect(r!.x).toBeLessThan(0.8);
    expect(r!.w).toBeLessThan(0.3);
    expect(r!.score).toBeGreaterThan(0.5);
  });

  it("quadro vazio (só céu) ou tudo igual: sem região — não inventa assunto", () => {
    expect(foregroundRegion(frame(48, 27, 0, 0), 48, 27)).toBeNull();
  });
});

describe("enquadramento com corpos e regiões", () => {
  const sub = (boxes: SubjectSample["boxes"]) => times(0, 10).map((t) => ({ t, boxes }));

  it("sem rosto, uma pessoa de costas/longe (corpo): segue a pessoa", () => {
    const spans = plan([], times(0, 10).map(spread), sub([{ x: 0.75, y: 0.5, w: 0.12, h: 0.6, kind: "person", score: 0.8 }]));
    expect(spans.map((s) => s.mode)).toEqual(["subject"]);
    expect(spans[0].cx).toBeCloseTo(0.75, 1);
  });

  it("anime sem rosto detectado: segue o personagem em destaque (não o centro)", () => {
    const spans = plan([], times(0, 10).map(spread), sub([{ x: 0.22, y: 0.5, w: 0.2, h: 0.6, kind: "region", score: 0.7 }]));
    expect(spans.map((s) => s.mode)).toEqual(["subject"]);
    expect(spans[0].cx).toBeLessThan(0.3);
  });

  it("duas pessoas afastadas que cabem num plano aberto: plano aberto, não o recorte que corta uma delas", () => {
    const faces = times(0, 10).map((t) => face(t, 0.5, { n: 2, x0: 0.3, x1: 0.72 }));
    const spans = plan(faces, times(0, 10).map(spread));
    expect(spans.map((s) => s.mode)).toEqual(["wide"]);
    expect(wideWidth(W169)).toBeCloseTo(0.5625, 3);
  });

  it("pessoas nas pontas do quadro: quadro inteiro (todas visíveis)", () => {
    const faces = times(0, 10).map((t) => face(t, 0.5, { n: 2, x0: 0.05, x1: 0.95 }));
    expect(plan(faces, times(0, 10).map(spread)).map((s) => s.mode)).toEqual(["fit"]);
  });

  it("baixa confiança e conteúdo espalhado: enquadramento seguro (quadro inteiro)", () => {
    expect(plan([], times(0, 10).map(spread)).map((s) => s.mode)).toEqual(["fit"]);
  });

  it("webcam achada só pelas sondagens de canto (1 a cada 3 amostras): tela dividida", () => {
    const faces = times(0, 10).filter((_, i) => i % 3 === 0).map((t) => face(t, 0.06, { y: 0.85, w: 0.05, h: 0.1 }));
    const spans = plan(faces, times(0, 10).map(spread));
    expect(spans.map((s) => s.mode)).toEqual(["split"]);
  });
});

describe("câmera suave", () => {
  it("rosto parado com ruído: a câmera não treme (zona morta)", () => {
    const faces = times(0, 10).map((t, i) => face(t, 0.5 + (i % 2 ? 0.02 : -0.02)));
    const x = cropPath(faces);
    let travel = 0;
    for (let t = 0.1; t < 10; t += 1 / 30) travel += Math.abs(x(t) - x(t - 1 / 30));
    expect(travel).toBeLessThan(0.02);
  });

  it("pessoa que anda: a câmera acompanha sem saltos (velocidade limitada) e chega ao destino", () => {
    const faces = times(0, 10).map((t) => face(t, t < 4 ? 0.3 : 0.7));
    const x = cropPath(faces);
    let maxStep = 0;
    for (let t = 0.1; t < 10; t += 1 / 30) maxStep = Math.max(maxStep, Math.abs(x(t) - x(t - 1 / 30)));
    expect(maxStep).toBeLessThan(0.3 / 30 + 1e-3); // ≤ 30% of the frame per second
    expect(x(1)).toBeCloseTo(0.3, 1);
    expect(x(9.5)).toBeCloseTo(0.7, 1);
  });

  it("corte de cena: troca seca no corte (sem deslizar de um plano para o outro)", () => {
    const faces = times(0, 10).map((t) => face(t, t < 5 ? 0.2 : 0.8));
    const x = cropPath(faces, [5]);
    expect(x(4.95)).toBeCloseTo(0.2, 1);
    expect(x(5.05)).toBeCloseTo(0.8, 1);
  });

  it("vertical: cabeça que balança na fala não faz a câmera subir e descer", () => {
    const faces = times(0, 10).map((t, i) => face(t, 0.5, { y: 0.4 + (i % 2 ? 0.025 : -0.025) }));
    const y = faceYPath(faces);
    let travel = 0;
    for (let t = 0.1; t < 10; t += 1 / 30) travel += Math.abs(y(t) - y(t - 1 / 30));
    expect(travel).toBeLessThan(0.02);
  });

  it("sem amostras: posição de descanso", () => {
    expect(smoothTrack([], [], { rest: 0.42 })(3)).toBe(0.42);
  });
});

describe("falsos rostos e aparelhos modestos", () => {
  it("detecção isolada (flor, grama) cai; rosto visto em sequência fica", () => {
    const real = times(0, 3).map((t) => ({ t, x: 0.5, y: 0.4, score: 0.7 }));
    const fake = { t: 1.5, x: 0.9, y: 0.8, score: 0.6 };
    const kept = dropIsolated([...real, fake]);
    expect(kept).toHaveLength(real.length);
    expect(dropIsolated([{ ...fake, score: 0.95 }])).toHaveLength(1);
  });

  it("celular/PC modesto: passagem mais leve (quadros menores, menos sondagens)", () => {
    const low = framingBudget({ deviceMemory: 2, hardwareConcurrency: 4 });
    const high = framingBudget({ deviceMemory: 8, hardwareConcurrency: 8 });
    expect(low.low).toBe(true);
    expect(low.width).toBeLessThan(high.width);
    expect(low.tileEvery).toBeGreaterThan(high.tileEvery);
    expect(low.bodyEvery).toBeGreaterThan(high.bodyEvery);
  });
});

describe("plano aberto no vídeo vertical", () => {
  it("janela quadrada do original na largura toda, um pouco acima do centro, sem passar de 80% da altura", async () => {
    const { wideBand } = await import("@/engine/compose");
    const b = wideBand(1080, 1920, 1920, 1080);
    expect(b.ww).toBeCloseTo(0.5625, 3);
    expect(b.dw).toBeCloseTo(1080, 0);
    expect(b.dh).toBeCloseTo(1080, 0);
    expect(b.dy + b.dh / 2).toBeLessThan(960);
    // the same geometry at the preview size (360×640): preview and export frame alike
    const p = wideBand(360, 640, 1920, 1080);
    expect(p.dw / 360).toBeCloseTo(b.dw / 1080, 3);
    expect(p.dy / 640).toBeCloseTo(b.dy / 1920, 3);
  });
});
