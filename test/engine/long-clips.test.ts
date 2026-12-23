import { describe, expect, it } from "vitest";
import { cutEstimator, findClips, lengthRange, selectClips } from "@/engine/hooks";
import type { Range, Word } from "@/engine/types";

// Regression: a ~25 min talk on one theme with "Até 3 min" gave only three clips of 1:00–1:40.
// Causes: (1) the finder measured the raw span while the clip shown is the timeline after pauses are cut;
// (2) the "same subject" filter compared long clips by shared words, so passages about the same theme
// that never overlap were dropped as repeats; (3) the 3 min preset aimed at 2 min.

/** Deterministic talk: a shared theme vocabulary, one sub-subject per ~3 min, pauses between sentences. */
/** dense = one theme repeated all the time (few distinct words): the case that used to give 2–3 clips */
function talk(minutes = 25, seed = 7, dense = false) {
  let x = seed;
  const rnd = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648);
  const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const theme = ["negócio", "cliente", "vendas", "empresa", "dinheiro", "mercado", "produto", "resultado", "estratégia", "equipe", "marketing", "crescimento"];
  // a real talk uses hundreds of words: syllable-made words for the general vocabulary and each sub-subject
  const syl = ["ba", "ce", "di", "fo", "gu", "la", "me", "ni", "po", "ru", "sa", "te", "vi", "xo", "za", "tra", "pre", "cli", "mor", "lan"];
  const word = () => Array.from({ length: 3 }, () => pick(syl)).join("");
  const general = Array.from({ length: dense ? 0 : 160 }, word);
  const subjects = Array.from({ length: 9 }, () => Array.from({ length: dense ? 4 : 14 }, word));
  const glue = ["o", "a", "de", "que", "um", "uma", "para", "com", "não", "mais", "isso", "quando", "muito", "sempre", "porque"];
  const hooks = ["Ninguém te conta isso:", "O maior erro que eu vi foi", "Presta atenção nisso:", "Eu perdi muito dinheiro quando", "A verdade é que"];
  const words: Word[] = [];
  const silences: Range[] = [];
  let t = 1;
  while (t < minutes * 60 - 5) {
    const sub = subjects[Math.floor(t / 170) % subjects.length];
    const n = 10 + Math.floor(rnd() * 7);
    const parts: string[] = rnd() < 0.12 ? pick(hooks).split(" ") : [];
    while (parts.length < n) {
      const r = rnd();
      parts.push(r < 0.4 ? pick(glue) : r < 0.55 ? pick(theme) : r < 0.75 || !general.length ? pick(sub) : pick(general));
    }
    parts[parts.length - 1] += rnd() < 0.15 ? "?" : ".";
    for (const w of parts) {
      words.push({ w, s: t, e: t + 0.3 });
      t += 0.38;
    }
    const pause = 0.5 + rnd() * 0.9;
    silences.push({ s: t, e: t + pause });
    t += pause;
  }
  return { words, silences, duration: t + 1 };
}

describe("cortes longos (Até 3 min) num vídeo de 25 min", () => {
  const v = talk();
  const energy = new Array(Math.ceil(v.duration / 0.1)).fill(-20);
  const cut = cutEstimator({ silences: v.silences, minSilence: 0.45, pad: 0.11 });

  it("o preset de 3 minutos mira perto de 2 min e meio e nunca passa de 3 min", () => {
    const p = lengthRange("xl");
    expect(p.max).toBeLessThanOrEqual(178);
    expect(p.ideal).toBeGreaterThanOrEqual(140);
    expect(p.min).toBeGreaterThanOrEqual(90);
  });

  it("mede a duração final (depois de cortar as pausas) e gera vários cortes, sem repetir trecho", () => {
    const clips = selectClips(findClips({ words: v.words, energy, silences: v.silences, duration: v.duration, length: "xl", maxClips: 0, language: "pt", cut }), 0, v.duration);
    expect(clips.length).toBeGreaterThanOrEqual(6);
    const p = lengthRange("xl");
    for (const c of clips) {
      const final = c.end - c.start - cut(c.start, c.end);
      expect(final).toBeGreaterThanOrEqual(p.min - 1);
      expect(final).toBeLessThanOrEqual(p.max + 1);
    }
    // no two clips share more than a quarter of the shorter one
    for (const a of clips) for (const b of clips) if (a !== b) expect(Math.min(a.end, b.end) - Math.max(a.start, b.start)).toBeLessThan(0.25 * Math.min(a.end - a.start, b.end - b.start));
    // spread over the whole video, not only its first part
    expect(Math.max(...clips.map((c) => c.end))).toBeGreaterThan(v.duration * 0.75);
  });

  it("tema único e repetitivo: trechos diferentes do mesmo assunto não são descartados como repetição", () => {
    const d = talk(25, 7, true);
    const e = new Array(Math.ceil(d.duration / 0.1)).fill(-20);
    const c = cutEstimator({ silences: d.silences, minSilence: 0.45, pad: 0.11 });
    const clips = selectClips(findClips({ words: d.words, energy: e, silences: d.silences, duration: d.duration, length: "xl", maxClips: 10, language: "pt", cut: c }), 10, d.duration);
    expect(clips.length).toBeGreaterThanOrEqual(6);
  });

  it("a mesma história contada duas vezes continua virando um corte só", async () => {
    const { isRepeat } = await import("@/engine/hooks");
    const story = "Eu perdi muito dinheiro quando contratei o primeiro sócio sem contrato e ele levou os clientes da empresa para o concorrente.";
    const a = `${story} ${"Depois disso a empresa mudou o jeito de vender e de cuidar do cliente.".repeat(4)}`;
    const b = `Lembra que eu falei? ${story} ${"Por isso hoje todo acordo da empresa tem contrato assinado com prazo e multa.".repeat(4)}`;
    expect(isRepeat(a, b)).toBe(true);
    // two different parts of a talk on the same theme are not repeats
    const s = v.words;
    const textOf = (from: number, to: number) => s.filter((w) => w.s >= from && w.e <= to).map((w) => w.w).join(" ");
    expect(isRepeat(textOf(30, 170), textOf(700, 840))).toBe(false);
  });
});
