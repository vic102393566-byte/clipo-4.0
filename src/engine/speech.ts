import { sentences, hasBackgroundBed, type Sentence } from "./analysis";
import { antiPatterns, keywords, norm, weakOpener, type HookLang } from "./hookLang";
import { hookFeatures } from "./scoring";
import type { Range, Word } from "./types";

// Speech-aware cutting, adapted from a professional editor's method (docs/motor-de-edicao/skills-editor-video.md):
// a pause is only cut where the voice is really silent, never through a word; a word said softly inside a pause
// stays; stutters ("escuta, escuta") go, rhetorical doubles ("ora, ora") stay; audience prompts ("diga comigo")
// never open or close a clip. Pure functions: the timeline, the clip finder and the tests share them.

/** Speech kept around a cut: the tail after the voice and the attack before it (approved values: 70 / 40 ms). */
export const TAIL = 0.07;
export const ATTACK = 0.04;

function firstAfter(words: Word[], t: number) {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].e <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Shrinks a pause cut so it never touches a word: the last word before it keeps its tail, the next keeps its
 * attack, and a whole word inside the pause (said softly, under the silence threshold) cancels the cut.
 * Returns null when nothing safe is left to cut.
 */
export function guardCut(cut: Range, words: Word[], tail = TAIL, attack = ATTACK): Range | null {
  let s = cut.s;
  let e = cut.e;
  for (let i = firstAfter(words, s - 2); i < words.length && words[i].s < e + 2; i++) {
    const w = words[i];
    if (w.e <= s - tail || w.s >= e + attack) continue;
    // the whole word sits in the pause: soft speech, keep it
    if (w.s >= cut.s - 0.02 && w.e <= cut.e + 0.02) return null;
    if (w.s < s && w.e > s - tail) s = w.e + tail;
    else if (w.e > e && w.s < e + attack) e = w.s - attack;
    else if (w.s >= s && w.e <= e) return null;
  }
  return e - s >= 0.05 ? { s, e } : null;
}

// repeated on purpose: "ora, ora", "não, não", "muito, muito", "corre, corre", "sim, sim"
const RHETORICAL = new Set(["ora", "nao", "nunca", "muito", "bem", "sim", "ja", "corre", "vai", "anda", "calma", "pronto", "isso", "no", "yes", "very", "so", "si", "muy", "never", "go"]);

/**
 * Stutters: a word said twice in a row ("escuta, escuta", "que que", "uma, uma") or a false start ("pre- presente").
 * Returns the index of the first take of each pair; the second one (the complete take) stays.
 */
export function detectStutters(words: Word[]): number[] {
  const out: number[] = [];
  const clean = (w: string) => norm(w).replace(/[^a-z0-9-]/g, "");
  for (let i = 0; i + 1 < words.length; i++) {
    const a = clean(words[i].w);
    const b = clean(words[i + 1].w);
    if (!a || !b || words[i + 1].s - words[i].e > 0.5) continue;
    const bare = a.replace(/-$/, "");
    if (/^\d/.test(bare)) continue;
    if (a === b && !RHETORICAL.has(a)) out.push(i);
    // false start: a cut-off fragment ("pre-") followed by the word it began
    else if (a.endsWith("-") && bare.length >= 2 && b.startsWith(bare) && b.length > bare.length) out.push(i);
  }
  return out;
}

/** Audience prompts: they manage the room, they carry no idea of their own. */
const CROWD: Record<HookLang, RegExp> = {
  pt: /\b(diga comigo|fala comigo|repete comigo|repita comigo|repete (isso|ai|aqui)|anota (ai|isso)|quero ouvir um amem|(da|de) gloria|levanta a mao|bate palma|olha (pro|para o) (seu )?(lado|irmao)|vira (pro|para o) (seu )?lado|fala (pro|para o) (seu )?(irmao|vizinho)|comenta ai|deixa (o|seu) like|se inscreve|ativa o sininho|cortam isso)\b|^(amem|aleluia|gloria a deus)[.!?]*$/,
  en: /\b(say it with me|repeat after me|turn to your neighbou?r|give (it up|a hand)|can i get an amen|hit (the )?like|smash (that|the) like|subscribe|ring the bell)\b|^(amen|hallelujah)[.!?]*$/,
  es: /\b(di conmigo|repite conmigo|dile a tu (hermano|vecino)|levanta la mano|dale like|suscribete|activa la campanita)\b|^(amen|aleluya|gloria a dios)[.!?]*$/,
};

export function isCrowdCue(text: string, lang: HookLang | null) {
  const t = norm(text).replace(/[,;:]/g, "");
  return (lang ? [lang] : (["pt", "en", "es"] as HookLang[])).some((l) => CROWD[l].test(t));
}

/** Music, a band or a crowd under the speech of this stretch: jump cuts would make it skip. */
export function bedUnder(energy: number[], words: Word[], s: number, e: number, hop = 0.1) {
  const a = Math.max(0, Math.floor(s / hop));
  const b = Math.min(energy.length, Math.ceil(e / hop));
  if (b - a < 50) return false;
  const local = words.filter((w) => w.e > s && w.s < e).map((w) => ({ s: w.s - a * hop, e: w.e - a * hop }));
  return hasBackgroundBed(energy.slice(a, b), local, hop);
}

/** Topic overlap of two clips (shared content words over the smaller set): 1 = same subject. */
export function topicOverlap(a: string, b: string) {
  const ka = keywords(a);
  const kb = keywords(b);
  const small = Math.min(ka.size, kb.size);
  if (small < 4) return 0;
  let shared = 0;
  for (const k of ka) if (kb.has(k)) shared++;
  return shared / small;
}

/**
 * The opening line a clip should show when its first sentence does not hold: the strongest complete sentence
 * of the clip itself (3–8 s, stands alone, ideally where the voice rises). Null when the opening is already
 * strong, or nothing inside is clearly better — the technique is not applied by default.
 */
export function hookLineFor(
  words: Word[],
  energy: number[],
  start: number,
  end: number,
  lang: HookLang | null,
  stats?: { mean: number; sd: number },
): { text: string; s: number; e: number } | null {
  const from = firstAfter(words, start - 0.05);
  const inClip: Word[] = [];
  for (let i = from; i < words.length && words[i].s <= end + 0.05; i++) if (words[i].s >= start - 0.05 && words[i].e <= end + 0.05) inClip.push(words[i]);
  const sents = sentences(inClip);
  if (sents.length < 3) return null;
  const mean = stats?.mean ?? energy.reduce((s, x) => s + x, 0) / Math.max(1, energy.length);
  const sd = stats?.sd ?? (Math.sqrt(energy.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, energy.length)) || 1);
  const z = (s: Sentence) => {
    const a = Math.max(0, Math.floor(s.s * 10));
    const b = Math.min(energy.length, Math.ceil(s.e * 10));
    let m = 0;
    for (let i = a; i < b; i++) m += energy[i];
    return b > a ? (m / (b - a) - mean) / sd : 0;
  };
  const open = hookFeatures(sents[0].text, z(sents[0]), lang);
  // a strong opening (question, bold claim, story start) stays as it is
  if (open.raw >= 1.6) return null;
  let best: { s: Sentence; raw: number } | null = null;
  for (const s of sents.slice(1)) {
    const dur = s.e - s.s;
    const n = s.to - s.from + 1;
    if (dur < 2.5 || dur > 8.5 || n < 5 || n > 24) continue;
    if (weakOpener(s.text, lang) || isCrowdCue(s.text, lang)) continue;
    const anti = antiPatterns(s.text, lang);
    if (anti.includes("referencia_solta") || anti.includes("saudacao")) continue;
    const f = hookFeatures(s.text, z(s), lang);
    if (!best || f.raw > best.raw) best = { s, raw: f.raw };
  }
  // only when clearly better than the opening
  if (!best || best.raw < 1.6 || best.raw < open.raw + 1) return null;
  return { text: best.s.text, s: best.s.s, e: best.s.e };
}

/**
 * Coherence check after the cuts: words of the clip the edit would clip or drop (not wholly inside one kept range).
 * Pass only the words meant to stay (fillers and retakes removed on purpose are left out by the caller).
 */
export function cutThroughWords(ranges: Range[], words: Word[], slack = 0.03): Word[] {
  if (!ranges.length) return [];
  const a = ranges[0].s;
  const b = ranges[ranges.length - 1].e;
  return words.filter((w) => w.e > a + slack && w.s < b - slack && !ranges.some((r) => w.s >= r.s - slack && w.e <= r.e + slack));
}
