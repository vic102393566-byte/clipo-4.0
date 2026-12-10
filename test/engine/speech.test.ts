import { describe, expect, it } from "vitest";
import { AUTO_MIN_SCORE, autoClipCap, findClips, selectClips } from "@/engine/hooks";
import { defaultEdits } from "@/engine/presets";
import { bedUnder, cutThroughWords, detectStutters, guardCut, hookLineFor, isCrowdCue, topicOverlap } from "@/engine/speech";
import { buildTimeline } from "@/engine/timing";
import type { Clip, ProjectSettings, Word } from "@/engine/types";

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: true, removeFillers: true, removeRetakes: false, keywords: "", maxClips: 5, ...over,
});
/** words laid one after another, `gap` seconds apart */
const say = (text: string, start = 0, dur = 0.3, gap = 0.05): Word[] =>
  text.split(" ").map((w, i) => ({ w, s: start + i * (dur + gap), e: start + i * (dur + gap) + dur }));
const clip = (end: number, over: Partial<Clip["edits"]> = {}): Clip => ({
  id: "c1", start: 0, end, title: "t", hook: "historia", score: 50, reasons: [], status: "pending",
  edits: { ...defaultEdits(settings({ editPreset: "podcast" }), "t"), minSilence: 0.3, ...over },
});

describe("cortes de pausa que respeitam a fala", () => {
  it("guarda a cauda depois da palavra e o ataque antes da próxima", () => {
    const w: Word[] = [{ w: "casa", s: 0, e: 0.5 }, { w: "nova", s: 1.5, e: 1.9 }];
    const c = guardCut({ s: 0.45, e: 1.55 }, w)!;
    expect(c.s).toBeCloseTo(0.57, 6);
    expect(c.e).toBeCloseTo(1.46, 6);
  });

  it("não corta uma palavra dita baixinho dentro da pausa", () => {
    const w: Word[] = [{ w: "então", s: 0, e: 0.4 }, { w: "olha", s: 0.9, e: 1.1 }, { w: "aqui", s: 1.8, e: 2.1 }];
    expect(guardCut({ s: 0.5, e: 1.7 }, w)).toBeNull();
  });

  it("projetos novos: a linha do tempo nunca atravessa uma palavra; antigos ficam iguais", () => {
    const words: Word[] = [...say("isso muda tudo", 0), { w: "sério", s: 1.6, e: 1.9 }, ...say("e depois veio", 3)];
    // the silence detector (100 ms) overlaps the soft word "sério" and the next attack
    const silences = [{ s: 1.1, e: 2.95 }];
    const project = { words, silences, retakes: [], fillers: [], settings: settings({ removeFillers: false }) };
    const old = buildTimeline(project, clip(4.1));
    expect(cutThroughWords(old.ranges, words).map((w) => w.w)).toContain("sério");
    const guarded = buildTimeline(project, clip(4.1, { speechGuard: true }));
    expect(cutThroughWords(guarded.ranges, words)).toEqual([]);
  });

  it("mantém a pausa curta depois de uma pergunta", () => {
    const words: Word[] = [...say("sabe por quê?", 0), ...say("porque funciona", 1.35)];
    const project = { words, silences: [{ s: 1.0, e: 1.33 }], retakes: [], fillers: [], settings: settings({ removeFillers: false }) };
    const tl = buildTimeline(project, clip(2.1, { speechGuard: true, minSilence: 0.2 }));
    expect(tl.ranges).toHaveLength(1);
  });

  it("vícios cortados não levam o começo ou o fim das palavras vizinhas", () => {
    const words: Word[] = [{ w: "eu", s: 0, e: 0.2 }, { w: "éé", s: 0.21, e: 0.6 }, { w: "acho", s: 0.61, e: 0.9 }];
    const project = { words, silences: [], retakes: [], fillers: [1], settings: settings() };
    const tl = buildTimeline(project, clip(1, { speechGuard: true }));
    expect(cutThroughWords(tl.ranges, [words[0], words[2]])).toEqual([]);
  });
});

describe("gaguejos e repetições", () => {
  it("marca a primeira tomada de 'escuta, escuta' e o começo falso", () => {
    const w = say("escuta, escuta o que eu vou dizer pre- presente");
    expect(detectStutters(w).map((i) => w[i].w)).toEqual(["escuta,", "pre-"]);
  });
  it("preserva repetições retóricas e números", () => {
    expect(detectStutters(say("ora, ora vejam só não, não e muito, muito bom 10 10"))).toEqual([]);
  });
  it("não junta palavras iguais separadas por uma pausa longa", () => {
    expect(detectStutters([{ w: "certo", s: 0, e: 0.3 }, { w: "certo", s: 1.2, e: 1.5 }])).toEqual([]);
  });
});

describe("conduções de público", () => {
  it("reconhece 'diga comigo' e 'amém' isolado, não frases comuns", () => {
    expect(isCrowdCue("Diga comigo: eu sou livre!", "pt")).toBe(true);
    expect(isCrowdCue("Amém!", "pt")).toBe(true);
    expect(isCrowdCue("Say it with me.", "en")).toBe(true);
    expect(isCrowdCue("Ele disse amém e foi embora.", "pt")).toBe(false);
    expect(isCrowdCue("O mercado caiu dez por cento.", "pt")).toBe(false);
  });
  it("um corte não começa numa condução de público", () => {
    const text = [
      "Diga comigo: eu consigo.",
      "Ninguém te conta o segredo de quem economiza muito dinheiro todo mês.",
      "Você separa o dinheiro antes de gastar qualquer centavo do salário.",
      "Depois você investe essa parte num lugar seguro e esquece dela.",
      "Em dois anos você tem uma reserva que muda a sua vida inteira.",
    ].join(" ");
    const w = say(text);
    const clips = findClips({ words: w, energy: [], duration: w[w.length - 1].e, length: "short", maxClips: 3, language: "pt" });
    expect(clips.length).toBeGreaterThan(0);
    for (const c of clips) expect(c.text.startsWith("Diga")).toBe(false);
  });
});

describe("assunto repetido", () => {
  it("mede a sobreposição de assunto entre dois textos", () => {
    const a = "investir dinheiro tesouro direto rende mais que poupança segura";
    expect(topicOverlap(a, "o tesouro direto rende mais que a poupança e é seguro para investir dinheiro")).toBeGreaterThanOrEqual(0.6);
    expect(topicOverlap(a, "meu cachorro fugiu ontem pela janela da cozinha quebrada")).toBe(0);
  });
  it("dois trechos sobre o mesmo assunto viram um corte só", () => {
    const part = (n: number) =>
      `O tesouro direto rende mais que a poupança, número ${n}. Investir dinheiro no tesouro direto é seguro e rende mais. A poupança perde para a inflação todo ano. Por isso o tesouro direto ganha da poupança.`;
    const other = "Meu cachorro fugiu pela janela da cozinha ontem à noite. Procuramos o cachorro pelo bairro inteiro até de manhã. Um vizinho achou o cachorro dormindo na garagem dele. Agora a janela da cozinha tem tela.";
    const w = say(`${part(1)} ${other} ${part(2)}`);
    const clips = findClips({ words: w, energy: [], duration: w[w.length - 1].e, length: "short", maxClips: 5, language: "pt" });
    const tesouro = clips.filter((c) => /tesouro/i.test(c.text) && !/cachorro/i.test(c.text));
    expect(tesouro.length).toBeLessThanOrEqual(1);
  });
});

describe("gancho na tela", () => {
  const energy = (len: number, loud: [number, number]) => Array.from({ length: Math.ceil(len * 10) }, (_, i) => (i / 10 >= loud[0] && i / 10 <= loud[1] ? -12 : -24));

  it("começo fraco: usa a frase forte do próprio corte, sem inventar texto", () => {
    const text = [
      "Então hoje eu queria falar um pouco sobre isso aqui com vocês.",
      "A gente vê muita coisa por aí sobre esse tema todo dia.",
      "Ninguém te conta que o segredo do dinheiro é gastar menos do que ganha.",
      "E isso vale para qualquer pessoa em qualquer momento da vida.",
    ].join(" ");
    const w = say(text);
    const strong = w.findIndex((x) => x.w === "Ninguém");
    const line = hookLineFor(w, energy(w[w.length - 1].e, [w[strong].s, w[strong].s + 4]), 0, w[w.length - 1].e, "pt");
    expect(line?.text).toMatch(/^Ninguém te conta/);
    expect(text).toContain(line!.text);
  });

  it("começo forte: mantém o que já existe", () => {
    const text = [
      "Você sabia que noventa por cento das pessoas erram nisso?",
      "A gente vê muita coisa por aí sobre esse tema todo dia.",
      "Ninguém te conta que o segredo do dinheiro é gastar menos do que ganha.",
      "E isso vale para qualquer pessoa em qualquer momento da vida.",
    ].join(" ");
    const w = say(text);
    expect(hookLineFor(w, [], 0, w[w.length - 1].e, "pt")).toBeNull();
  });
});

describe("quantidade automática", () => {
  it("número escolhido é teto, não cota; automático corta os fracos", () => {
    const c = [90, 80, 70, 60, 50, 40, 30].map((score) => ({ score }));
    expect(selectClips(c, 3, 600)).toHaveLength(3);
    const auto = selectClips(c, 0, 3600);
    expect(auto.every((x, i) => i < 3 || x.score >= AUTO_MIN_SCORE)).toBe(true);
    expect(auto).toHaveLength(4);
    expect(selectClips([{ score: 20 }], 0, 600)).toHaveLength(1);
  });
  it("teto proporcional à duração do vídeo", () => {
    expect(autoClipCap(60)).toBe(3);
    expect(autoClipCap(3600)).toBe(30);
    expect(autoClipCap(1200)).toBe(10);
  });
});

describe("música por baixo da fala", () => {
  it("detecta trilha contínua sob a voz e não confunde com silêncio limpo", () => {
    const words = Array.from({ length: 10 }, (_, i) => ({ w: "fala", s: i * 2.0, e: i * 2.0 + 0.6 }));
    const withBed = Array.from({ length: 200 }, (_, i) => ((i % 20) < 6 ? -14 : -22));
    const clean = Array.from({ length: 200 }, (_, i) => ((i % 20) < 6 ? -14 : -70));
    expect(bedUnder(withBed, words, 0, 20)).toBe(true);
    expect(bedUnder(clean, words, 0, 20)).toBe(false);
  });
});
