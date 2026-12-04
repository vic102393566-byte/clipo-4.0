import { describe, expect, it } from "vitest";
import { translatedWords, translationSegments } from "@/engine/translate";
import type { Word } from "@/engine/types";

const words = (text: string, start = 0): Word[] => text.split(" ").map((w, i) => ({ w, s: start + i * 0.4, e: start + i * 0.4 + 0.3 }));

describe("tradução opcional das legendas", () => {
  it("divide a transcrição em frases com o tempo original", () => {
    const segs = translationSegments(words("O banco cobra uma taxa. Ninguém percebe isso."));
    expect(segs).toHaveLength(2);
    expect(segs[0].text).toBe("O banco cobra uma taxa.");
    expect(segs[1].s).toBeCloseTo(2, 5);
  });

  it("espalha a frase traduzida no tempo da frase original, sem sair dele", () => {
    const t = { language: "en", from: "pt", provider: "x", segments: [{ s: 0, e: 1.9, text: "The bank charges a fee." }, { s: 2, e: 3.5, text: "Nobody notices." }] };
    const ws = translatedWords(t, 0, 10);
    expect(ws.map((w) => w.text).join(" ")).toBe("The bank charges a fee. Nobody notices.");
    for (const w of ws) expect(w.i).toBeLessThan(0); // no edits of the original words apply
    const first = ws.filter((w) => w.s < 2);
    expect(Math.max(...first.map((w) => w.e))).toBeLessThanOrEqual(1.9);
    expect(translatedWords(t, 2.1, 10).every((w) => w.s >= 2)).toBe(true);
  });
});
