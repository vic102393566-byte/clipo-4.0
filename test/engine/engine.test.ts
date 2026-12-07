import { describe, expect, it } from "vitest";
import { cleanVoice, limit, master, measureLufs } from "@/engine/audioChain";
import { CALIBRATION, categoryOf } from "@/engine/calibration";
import { capHighlights, captionWords, isProfanity, maskWord, paginate, toneOf, type CaptionPage } from "@/engine/captions";
import { planEdit } from "@/engine/director";
import { cropPath } from "@/engine/face";
import { findClips, lengthRange } from "@/engine/hooks";
import { faceBandFill, placeCaption } from "@/engine/placement";
import { defaultEdits, migrateEdits } from "@/engine/presets";
import { hookFeatures } from "@/engine/scoring";
import { buildTimeline } from "@/engine/timing";
import type { Clip, ProjectSettings, Word } from "@/engine/types";

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: true, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 5, ...over,
});
const words = (text: string, start = 0, gap = 0.05, dur = 0.3): Word[] =>
  text.split(" ").map((w, i) => ({ w, s: start + i * (dur + gap), e: start + i * (dur + gap) + dur }));
const clipOf = (preset: string, start: number, end: number, over: Partial<Clip["edits"]> = {}): Clip => {
  const edits = { ...defaultEdits(settings({ editPreset: preset }), "t"), ...over };
  return { id: "c1", start, end, title: "t", hook: "historia", score: 50, reasons: [], status: "pending", edits };
};

describe("categorias", () => {
  it("cada visual existente cai numa categoria; projeto pode escolher outra", () => {
    expect(categoryOf("viral")).toBe("curiosidade");
    expect(categoryOf("podcast")).toBe("podcast");
    expect(categoryOf("educativo")).toBe("edutainment");
    expect(categoryOf("minimal")).toBe("autoridade");
    expect(categoryOf("viral", "talkshow")).toBe("talkshow");
    expect(categoryOf("x", "inexistente")).toBe("curiosidade");
  });

  it("cortes novos herdam silêncio, posição e trilha da categoria; os antigos não mudam", () => {
    const pod = defaultEdits(settings({ editPreset: "podcast" }), "t");
    expect(pod.minSilence).toBe(CALIBRATION.podcast.silence.min);
    expect(pod.music.track).toBeNull();
    expect(pod.sfx).toBe("off");
    const talk = defaultEdits(settings({ category: "talkshow" }), "t");
    expect(talk.transition).toBe("none");
    expect(talk.captionY).toBe(0.76);
    expect(migrateEdits({ captionY: 0.68, minSilence: 0.45 }).censor).toEqual({ text: false, audio: "off" });
  });

  it("duração automática segue a categoria; escolha explícita do criador continua valendo", () => {
    expect(lengthRange("auto", "edutainment")).toMatchObject(CALIBRATION.edutainment.length);
    expect(CALIBRATION.edutainment.length.ideal).toBeGreaterThan(90); // the references run longer (~150 s), with a small sample
    expect(lengthRange("short", "edutainment")).toMatchObject({ max: 32 });
  });
});

describe("seleção de trechos e ganchos", () => {
  it("reconhece os mecanismos novos de gancho", () => {
    expect(hookFeatures("Uma arma torta consegue atirar ou a bala nem sai?", 0).reasons).toContain("pergunta que parece impossível");
    expect(hookFeatures("Eu comi nesse restaurante 500 vezes", 0).reasons).toContain("número que surpreende");
    expect(hookFeatures("Se você tem três desses sinais, presta atenção", 0).reasons).toContain("fala com quem se identifica");
    expect(hookFeatures("Falei: chefe, documento na mão!", 0).reasons).toContain("começa no meio da ação");
  });

  it("nunca abre um corte em saudação", () => {
    const text =
      "Oi gente, tudo bem com vocês? Ninguém te conta esse segredo sobre dinheiro. " +
      "Você paga imposto errado todo mês e perde muito. A regra é simples e funciona sempre. " +
      "Faça isso hoje e economize de verdade no fim do mês. Depois me conta nos comentários se funcionou para você também.";
    const ws = words(text);
    const clips = findClips({ words: ws, energy: new Array(400).fill(-20), duration: 40, length: "short", maxClips: 3 });
    expect(clips.length).toBeGreaterThan(0);
    for (const c of clips) expect(c.text.startsWith("Oi gente")).toBe(false);
  });
});

describe("remoção de silêncios", () => {
  const ws = [...words("isso é sério?", 0), ...words("não acredito", 2.0)];
  const silences = [{ s: ws[2].e, e: 2.0 }];
  const project = (category?: string) => ({ silences, retakes: [], words: ws, fillers: [], settings: settings({ category }) });

  it("curiosidade: corta com margem curta (40 ms)", () => {
    const tl = buildTimeline(project("curiosidade"), clipOf("viral", 0, 3, { minSilence: 0.18 }));
    expect(tl.ranges).toHaveLength(2);
    expect(tl.ranges[0].e).toBeCloseTo(silences[0].s + 0.04, 3);
  });

  it("podcast: margem natural de respiração (110 ms)", () => {
    const tl = buildTimeline(project("podcast"), clipOf("podcast", 0, 3, { minSilence: 0.4 }));
    expect(tl.ranges[0].e).toBeCloseTo(silences[0].s + 0.11, 3);
  });

  it("talk show: mantém a pausa depois de uma pergunta (o tempo da piada)", () => {
    const tl = buildTimeline(project("talkshow"), clipOf("viral", 0, 3, { minSilence: 0.6 }));
    expect(tl.ranges).toHaveLength(1);
  });

  it("legenda quebra em pausas a partir de 0,25 s", () => {
    const cw = [...words("um dois", 0), { w: "três", s: 0.95, e: 1.2 }].map((w, i) => ({ i, text: w.w, s: w.s, e: w.e }));
    expect(paginate(cw, 4).length).toBe(2);
  });
});

describe("legendas", () => {
  it("cor por significado", () => {
    expect(toneOf("imposto")).toBe("risk");
    expect(toneOf("lucro,")).toBe("gain");
    expect(toneOf("R$50")).toBe("gain");
    expect(toneOf("hoje")).toBe("key");
  });

  it("destaque colorido em no máximo 30% dos blocos", () => {
    const pages: CaptionPage[] = Array.from({ length: 10 }, (_, i) => ({ s: i, e: i + 1, words: [{ i, text: "lucro", s: i, e: i + 1, key: true }] }));
    capHighlights(pages);
    expect(pages.filter((p) => p.words.some((w) => w.key)).length).toBe(3);
  });

  it("censura opcional: máscara mantém a primeira e a última letra", () => {
    expect(maskWord("porra!")).toBe("p***a!");
    expect(isProfanity("Caralho,")).toBe(true);
    expect(isProfanity("arma")).toBe(false);
    const ws = words("que porra é essa");
    const off = captionWords(ws, 0, 9, { wordEdits: {}, hiddenWords: [] });
    const on = captionWords(ws, 0, 9, { wordEdits: {}, hiddenWords: [], censor: { text: true } });
    expect(off[1].text).toBe("porra");
    expect(on[1].text).toBe("p***a");
  });

  it("não cobre o rosto e respeita as zonas da interface das redes", () => {
    // face from 45% to 75% of the frame: preferred 68% would hit the mouth
    const y = placeCaption(0.68, 0.08, { top: 0.45, bottom: 0.75 }, true);
    expect(y + 0.04 <= 0.45 || y - 0.04 >= 0.75).toBe(true);
    expect(y - 0.04).toBeGreaterThanOrEqual(0.12);
    expect(y + 0.04).toBeLessThanOrEqual(0.78);
    // no face: keeps the creator's position, clamped to the safe zone
    expect(placeCaption(0.68, 0.08, null, true)).toBe(0.68);
    expect(placeCaption(0.92, 0.08, null, true)).toBeCloseTo(0.74, 5);
    // horizontal output: no platform zones
    expect(placeCaption(0.85, 0.08, null, false)).toBe(0.85);
  });

  it("mapeia o rosto da fonte para o quadro recortado", () => {
    const band = faceBandFill(0.4, 0.2, 0.46, 1)!;
    expect(band.top).toBeCloseTo(0.28, 2);
    expect(band.bottom).toBeCloseTo(0.55, 2);
  });
});

describe("enquadramento e câmera", () => {
  it("o enquadramento não desliza entre duas câmeras (reinicia na troca de cena)", () => {
    const faces = [0, 0.5, 1, 1.5, 2.5, 3, 3.5, 4].map((t) => ({ t, x: t < 2 ? 0.3 : 0.7, y: 0.4, w: 0.1, h: 0.2, score: 0.9 }));
    const x = cropPath(faces, [2]);
    expect(x(1.9)).toBeCloseTo(0.3, 5);
    expect(x(2.1)).toBeCloseTo(0.7, 5);
    const noCuts = cropPath(faces);
    expect(noCuts(2.2)).toBeGreaterThan(0.3); // without the cut it eases across
  });

  const plan = (zoomMax: number, fxRate: number) => {
    const ws = words("primeiro ponto. segundo ponto, dinheiro e lucro. terceiro ponto agora. quarto ponto aqui. quinto ponto final.", 0, 0.05, 0.4);
    const clip = clipOf("viral", 0, 20, { transition: "flash" });
    const timeline = buildTimeline({ silences: [], retakes: [], words: ws, fillers: [], settings: settings() }, clip);
    const cws = ws.map((w, i) => ({ i, text: w.w, s: w.s, e: w.e, key: /dinheiro|lucro/.test(w.w) }));
    return planEdit({ timeline, words: cws, pages: paginate(cws, 3), edits: clip.edits, energy: new Array(300).fill(-20), hasFace: true, wideOut: false, bpm: null, seed: 3, zoomMax, fxRate });
  };

  it("zoom respeita o teto da categoria", () => {
    expect(Math.max(...plan(1.12, 1).shots.map((s) => s.zoom))).toBeLessThanOrEqual(1.12 + 1e-9);
    expect(Math.max(...plan(1, 1).shots.map((s) => s.zoom))).toBe(1);
  });

  it("categorias de corte seco não recebem transições animadas", () => {
    expect(plan(1.25, 0).shots.every((s) => s.enter === "none")).toBe(true);
  });
});

describe("áudio", () => {
  const rate = 48000;
  const peak = (x: Float32Array) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  const sine = (f: number, amp: number, sec: number) => Float32Array.from({ length: rate * sec }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / rate));

  it("mede loudness como a EBU (seno 1 kHz a -23 dBFS em estéreo = -23 LUFS)", () => {
    const a = Math.pow(10, -23 / 20);
    expect(measureLufs(sine(1000, a, 5), sine(1000, a, 5), rate)).toBeCloseTo(-23, 0);
  });

  it("aproxima de -14 LUFS sem passar do teto de pico", () => {
    const L = sine(440, 0.2, 6);
    const R = sine(440, 0.2, 6);
    const { after } = master(L, R, rate, -14, -1);
    expect(after).toBeGreaterThan(-14.6);
    expect(after).toBeLessThan(-13.4);
    expect(peak(L)).toBeLessThanOrEqual(Math.pow(10, -1 / 20) + 1e-6);
  });

  it("não esmaga um áudio baixo com picos: o ganho para antes de exigir mais de 3 dB do limitador", () => {
    const L = sine(440, 0.05, 6);
    const R = sine(440, 0.05, 6);
    for (let i = rate * 2; i < rate * 2.05; i++) L[i] = R[i] = 0.98; // a shout/click peak
    const r = master(L, R, rate, -14, -1);
    expect(r.limited).toBeLessThanOrEqual(3.05);
    expect(peak(L)).toBeLessThanOrEqual(Math.pow(10, -1 / 20) + 1e-6);
  });

  it("modo Reforçar voz tira o ronco grave", () => {
    const L = sine(40, 0.5, 2);
    const R = sine(40, 0.5, 2);
    cleanVoice(L, R, rate);
    const rms = Math.sqrt(L.slice(rate).reduce((s, x) => s + x * x, 0) / rate);
    expect(rms).toBeLessThan(0.5 / Math.SQRT2 / 2.5); // 40 Hz hum cut by ~8 dB or more
  });

  it("limitador nunca deixa passar do teto", () => {
    const L = Float32Array.from({ length: 4800 }, (_, i) => (i % 100 === 0 ? 1.5 : 0.1));
    const R = L.slice();
    limit(L, R, rate, -1);
    expect(peak(L)).toBeLessThanOrEqual(Math.pow(10, -1 / 20) + 1e-6);
  });
});
