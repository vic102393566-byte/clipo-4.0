import { describe, expect, it } from "vitest";
import { findClips, findClipsBySilence, splitWholeVideo } from "@/engine/hooks";
import type { Word } from "@/engine/types";

// 22 s of speech (shorter than the minimum length of most categories)
const words: Word[] = [];
for (let i = 0; i < 60; i++) words.push({ w: i % 10 === 9 ? "result." : "word", s: 0.3 + i * 0.35, e: 0.6 + i * 0.35 });

describe("vídeo curto", () => {
  it("a seleção normal não acha trecho do tamanho mínimo, mas a divisão em frases gera o corte", () => {
    expect(findClips({ words, energy: new Array(220).fill(-20), silences: [], duration: 22, length: "auto", maxClips: 5, keywords: "", category: "podcast", language: "en" })).toHaveLength(0);
    const whole = splitWholeVideo({ words, energy: new Array(220).fill(-20), length: "auto", category: "podcast", language: "en" });
    expect(whole.length).toBeGreaterThanOrEqual(1);
    expect(whole[0].start).toBeLessThan(1);
  });

  it("sem fala transcrita, o vídeo inteiro vira um corte", () => {
    const c = findClipsBySilence({ duration: 12, silences: [], energy: new Array(120).fill(-20), length: "auto", maxClips: 5, category: "podcast" });
    expect(c).toHaveLength(1);
    expect(c[0].end).toBe(12);
    expect(findClipsBySilence({ duration: 2, silences: [], energy: [], length: "auto", maxClips: 5, category: "podcast" })).toHaveLength(0);
  });
});
