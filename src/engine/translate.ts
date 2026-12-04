import { sentences } from "./analysis";
import { isKeyword, type CaptionWord } from "./captions";
import type { Word } from "./types";

// Optional caption translation. The audio is never changed: only the text on
// screen. A translation has no word timing, so each translated sentence is
// spread over the time its original sentence was spoken (by letter count),
// which keeps the caption in sync sentence by sentence, not word by word.

export type TranslatedSegment = { s: number; e: number; text: string };
export type CaptionTranslation = { language: string; from: string | null; segments: TranslatedSegment[]; provider: string };

/** The transcript split into sentences to translate (long ones are cut at ~24 words). */
export function translationSegments(words: Word[]): TranslatedSegment[] {
  const out: TranslatedSegment[] = [];
  for (const s of sentences(words)) {
    const ws = words.slice(s.from, s.to + 1);
    for (let k = 0; k < ws.length; k += 24) {
      const part = ws.slice(k, k + 24);
      out.push({ s: part[0].s, e: part[part.length - 1].e, text: part.map((w) => w.w.trim()).join(" ") });
    }
  }
  return out;
}

/** Caption words built from the translation for the range [from, to]. Indexes are negative: no word edits apply. */
export function translatedWords(t: CaptionTranslation, from: number, to: number): CaptionWord[] {
  const out: CaptionWord[] = [];
  let i = -1;
  for (const seg of t.segments) {
    if (seg.e < from || seg.s > to) continue;
    const parts = seg.text.split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    const total = parts.reduce((n, p) => n + p.length + 1, 0);
    const span = Math.max(0.2, seg.e - seg.s);
    let acc = 0;
    for (const p of parts) {
      const s = seg.s + (acc / total) * span;
      acc += p.length + 1;
      const e = seg.s + (acc / total) * span;
      out.push({ i: i--, text: p, s, e: Math.max(s + 0.05, e - 0.02), key: isKeyword(p) });
    }
  }
  return out;
}
