import { describe, expect, it } from "vitest";
import { findClips } from "@/engine/hooks";
import { antiPatterns, hookCriteria, hookLang, isGreeting, mechanisms, promiseKept, weakEnd } from "@/engine/hookLang";
import { hookFeatures, scoreSpan } from "@/engine/scoring";
import type { Word } from "@/engine/types";

const words = (text: string, start = 0, gap = 0.05, dur = 0.3): Word[] =>
  text.split(" ").map((w, i) => ({ w, s: start + i * (dur + gap), e: start + i * (dur + gap) + dur }));

describe("ganchos em PT, EN e ES", () => {
  it("normaliza o código de idioma", () => {
    expect(hookLang("pt-BR")).toBe("pt");
    expect(hookLang("en")).toBe("en");
    expect(hookLang("fr")).toBeNull();
    expect(hookLang(null)).toBeNull();
  });

  it("reconhece os mecanismos nos três idiomas", () => {
    expect(mechanisms("Nobody tells you this about credit cards", "en")).toContain("curiosidade");
    expect(mechanisms("Stop drinking coffee before 10 am", "en")).toContain("contraintuitivo");
    expect(mechanisms("Nadie te dice el secreto de los bancos", "es")).toContain("curiosidade");
    expect(mechanisms("¿Por qué los aviones son blancos?", "es")).toContain("pergunta");
    expect(mechanisms("As maiores fraudes da história", "pt")).toContain("superlativo");
    expect(mechanisms("Esse cara tentou atravessar o oceano a nado", "pt")).toContain("personagem");
    expect(mechanisms("This guy tried to swim across the ocean", "en")).toContain("personagem");
    expect(mechanisms("I spent 10 years as a doctor", "en")).toContain("autoridade");
  });

  it("detecta saudação, enrolação e provocação vaga nos três idiomas", () => {
    expect(isGreeting("Oi gente, tudo bem?", "pt")).toBe(true);
    expect(isGreeting("Hey guys, welcome back", "en")).toBe(true);
    expect(isGreeting("Hola amigos, ¿qué tal?", "es")).toBe(true);
    expect(antiPatterns("In this video I'm going to show you my setup", "en")).toContain("enrolacao");
    expect(antiPatterns("Neste vídeo eu vou falar sobre investimentos", "pt")).toContain("enrolacao");
    expect(antiPatterns("No vas a creer lo que pasó", "es")).toContain("provocacao_vaga");
    // a character introduction is not a loose reference
    expect(antiPatterns("Esse cara comprou uma ilha", "pt")).not.toContain("referencia_solta");
    expect(antiPatterns("Isso mudou tudo pra ele", "pt")).toContain("referencia_solta");
  });

  it("saudação e enrolação derrubam a nota do gancho", () => {
    const good = hookFeatures("Nobody tells you why airplanes are white?", 0, "en").raw;
    const greet = hookFeatures("Hey guys, welcome back to the channel", 0, "en").raw;
    expect(good).toBeGreaterThan(greet + 2);
  });

  it("energia da voz só conta quando a frase se sustenta sozinha", () => {
    const alone = hookFeatures("O banco cobra essa taxa escondida", 2, "pt").raw - hookFeatures("O banco cobra essa taxa escondida", 0, "pt").raw;
    const leaning = hookFeatures("Mas isso ele nunca contou", 2, "pt").raw - hookFeatures("Mas isso ele nunca contou", 0, "pt").raw;
    expect(alone).toBeGreaterThan(0);
    expect(leaning).toBe(0);
  });

  it("fim no meio da ideia nos três idiomas", () => {
    expect(weakEnd("and then he said that", "en")).toBe(true);
    expect(weakEnd("y luego dijo que", "es")).toBe(true);
    expect(weakEnd("ele nunca voltou.", "pt")).toBe(false);
  });

  it("promessa cumprida: avisa sem eliminar", () => {
    expect(promiseKept("Why airplanes are painted white", "So that is why airplanes stay white: heat.").kept).toBe(true);
    expect(promiseKept("Why airplanes are painted white", "Anyway, subscribe for more videos.").kept).toBe(false);
    const s = scoreSpan({
      firstText: "Why are airplanes painted white?",
      lastText: "Anyway, subscribe for more.",
      fullText: "Why are airplanes painted white? It has a long story. Many people never notice. Anyway, subscribe for more.",
      start: 0, end: 30, wordCount: 18, firstEnergyZ: 0, energyStd: 3, silences: [], ideal: 30, min: 15, max: 60, lang: "en",
    });
    expect(s.weaknesses.join(" ")).toMatch(/promete/);
    expect(s.hookRubric?.find((c) => c.key === "verdade")?.score).toBe(0);
    expect(s.total).toBeGreaterThan(0);
  });

  it("rubrica da hook-writer: 6 critérios de 0 a 2", () => {
    const r = hookCriteria("Esse cara perdeu 3 milhões em um dia", "e foi assim que ele perdeu os 3 milhões.", "pt");
    expect(Object.keys(r.criteria)).toHaveLength(6);
    for (const v of Object.values(r.criteria)) expect(v).toBeGreaterThanOrEqual(0);
    expect(r.criteria.especificidade).toBe(2);
    expect(r.criteria.verdade).toBe(2);
    expect(r.criteria.direto).toBe(2);
  });

  it("começa o corte na pergunta que antecede a resposta", () => {
    const text =
      "A gente gravou o dia inteiro ontem. Você já dormiu na rua? Já dormi três noites na rua quando tinha dezoito anos e aprendi muito com aquilo tudo. " +
      "Foi a fase mais difícil da minha vida inteira e eu nunca contei isso pra ninguém. Hoje eu entendo por que aquilo aconteceu comigo.";
    const w = words(text);
    const clips = findClips({ words: w, energy: [], duration: w[w.length - 1].e, length: "short", maxClips: 3, language: "pt" });
    expect(clips.some((c) => c.text.startsWith("Você já dormiu na rua?"))).toBe(true);
  });

  it("vídeo em inglês: não abre em saudação", () => {
    const text =
      "Hey guys, welcome back to the channel. Nobody tells you this about airplanes. They are painted white because white reflects the sun and keeps the cabin cool. " +
      "Paint is also heavy, and every kilo costs fuel. That is why airplanes are white.";
    const w = words(text);
    const clips = findClips({ words: w, energy: [], duration: w[w.length - 1].e, length: "short", maxClips: 2, language: "en" });
    expect(clips.length).toBeGreaterThan(0);
    for (const c of clips) expect(c.text.startsWith("Hey guys")).toBe(false);
  });
});
