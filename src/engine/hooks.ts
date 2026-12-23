import type { HookType } from "@/lib/social";
import { sentences, type Sentence } from "./analysis";
import { CALIBRATION, type Category } from "./calibration";
import { hookLang, isGreeting, keywords, norm, weakOpener, type HookLang } from "./hookLang";
import { hookFeatures, scoreSpan } from "./scoring";
import { hookLineFor, isCrowdCue, topicOverlap } from "./speech";
import { LENGTH_PRESETS, type ClipLength, type ClipScore, type Range, type Word } from "./types";

// The free, deterministic clip finder. It reads the transcript and the voice
// energy the way an editor would: a strong first line, a complete thought,
// a clean ending. The optional AI pass re-scores these candidates.

export type Candidate = {
  start: number;
  end: number;
  title: string;
  hook: HookType;
  score: number;
  scoreInfo: ClipScore;
  reasons: string[];
  text: string;
  /** on-screen opening when the first line is weak: the strongest sentence of the clip itself (speech.hookLineFor) */
  hookLine?: string;
};

/** "Automático": as many clips as the video really has, never padded to reach a number. */
export const AUTO_CLIPS = 0;
/** How many clips a video of this length can hold at most when the creator lets the Clipo decide. */
export function autoClipCap(duration: number) {
  return Math.max(3, Math.min(30, Math.round(duration / 120)));
}
/** Minimum score of an automatic clip beyond the first three (quality over quantity). */
export const AUTO_MIN_SCORE = 55;

const TERMINAL = /[.!?…]["”]?$/;

/** Seconds the timeline will cut between s and e (pauses, retakes, fillers): returns 0 when nothing is cut. */
export type CutEstimator = (s: number, e: number) => number;

/**
 * Same rules as the timeline (engine/timing.ts): a pause of at least minSilence loses all but `pad` on each
 * side; retakes and fillers go whole. Prefix sums keep it cheap inside the candidate loops.
 */
export function cutEstimator(o: { silences: Range[]; minSilence: number; pad: number; ranges?: Range[] }): CutEstimator {
  const cuts = [
    ...o.silences.filter((r) => r.e - r.s >= o.minSilence && r.e - r.s > o.pad * 2 + 0.06).map((r) => ({ s: r.s + o.pad, e: r.e - o.pad })),
    ...(o.ranges ?? []),
  ].sort((a, b) => a.s - b.s);
  const sum = [0];
  for (const c of cuts) sum.push(sum[sum.length - 1] + Math.max(0, c.e - c.s));
  const first = (t: number) => {
    let lo = 0, hi = cuts.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cuts[m].s < t) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  return (s, e) => {
    if (!cuts.length || e <= s) return 0;
    const a = first(s), b = first(e);
    let total = sum[b] - sum[a];
    // a cut that starts inside but runs past the end counts only up to the end
    if (b > a && cuts[b - 1].e > e) total -= cuts[b - 1].e - e;
    return Math.max(0, Math.min(e - s, total));
  };
}

/**
 * The same idea told twice? Short clips: most of the smaller one's key words are shared (as before).
 * Long clips naturally share a talk's theme words, so they need real repetition: a run of 8 identical words
 * (a retold story or phrase) or most of their vocabulary in common.
 */
export function isRepeat(a: string, b: string) {
  const wa = norm(a).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const wb = norm(b).replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  if (Math.min(wa.length, wb.length) < 120) return topicOverlap(a, b) >= 0.6;
  const runs = new Set<string>();
  for (let i = 0; i + 8 <= wa.length; i++) runs.add(wa.slice(i, i + 8).join(" "));
  for (let i = 0; i + 8 <= wb.length; i++) if (runs.has(wb.slice(i, i + 8).join(" "))) return true;
  const ka = keywords(a), kb = keywords(b);
  let shared = 0;
  for (const k of ka) if (kb.has(k)) shared++;
  return shared / Math.max(1, ka.size + kb.size - shared) >= 0.6;
}

function energyStats(energy: number[], s: number, e: number, hop = 0.1) {
  const a = Math.max(0, Math.floor(s / hop));
  const b = Math.min(energy.length, Math.ceil(e / hop));
  if (b <= a) return { mean: -60, std: 0 };
  let sum = 0;
  for (let i = a; i < b; i++) sum += energy[i];
  const mean = sum / (b - a);
  let v = 0;
  for (let i = a; i < b; i++) v += (energy[i] - mean) ** 2;
  return { mean, std: Math.sqrt(v / (b - a)) };
}

/** "Automático" follows the category's observed lengths; explicit choices are the creator's. */
export function lengthRange(length: ClipLength, category?: Category) {
  return length === "auto" && category ? { ...LENGTH_PRESETS.auto, ...CALIBRATION[category].length } : LENGTH_PRESETS[length];
}

export function titleFrom(text: string) {
  let t = text.replace(/\s+/g, " ").trim();
  t = t.replace(/^(então|bom|e aí|olha|gente|galera|tipo|né|é|e|mas|aí),?\s+/i, "");
  if (t.length > 64) t = `${t.slice(0, 61).replace(/\s+\S*$/, "")}…`;
  return t.charAt(0).toUpperCase() + t.slice(1);
}

type Ctx = {
  sents: Sentence[];
  words: Word[];
  energy: number[];
  silences: Range[];
  globalMean: number;
  globalStd: number;
  preset: (typeof LENGTH_PRESETS)[ClipLength];
  lang: HookLang | null;
  /** picture kept after the last word (category: reactions and music beats in react/edutainment) */
  tail: number;
  /** what the timeline will cut: lengths are measured on the final clip */
  cut?: CutEstimator;
};

/** Length of sentences i..j in the final clip. */
const finalLen = (ctx: Ctx, i: number, j: number) => {
  const s = ctx.sents[i].s, e = ctx.sents[j].e;
  return e - s - (ctx.cut ? ctx.cut(s, e) : 0);
};

function spanCandidate(ctx: Ctx, i: number, j: number): Candidate {
  const first = ctx.sents[i];
  const last = ctx.sents[j];
  const span = ctx.sents.slice(i, j + 1);
  const fullText = span.map((s) => s.text).join(" ");
  const firstE = energyStats(ctx.energy, first.s, first.e);
  const spanE = energyStats(ctx.energy, first.s, last.e);
  const scoreInfo = scoreSpan({
    firstText: first.text,
    lastText: last.text,
    fullText,
    start: first.s,
    end: last.e,
    wordCount: last.to - first.from + 1,
    firstEnergyZ: (firstE.mean - ctx.globalMean) / (ctx.globalStd || 1),
    energyStd: spanE.std,
    silences: ctx.silences,
    ideal: ctx.preset.ideal,
    min: ctx.preset.min,
    max: ctx.preset.max,
    finalLength: finalLen(ctx, i, j),
    lang: ctx.lang,
  });
  const hf = hookFeatures(first.text, 0, ctx.lang);
  return {
    start: Math.max(0, first.s - 0.08),
    // end right after the last word (measured: ~0.1 s), or keep the reaction beat where the category does,
    // never running into the next sentence
    end: last.e + Math.max(0.12, Math.min(ctx.tail, (ctx.sents[j + 1]?.s ?? Infinity) - last.e - 0.06)),
    title: titleFrom(first.text),
    hook: hf.hook,
    score: scoreInfo.total,
    scoreInfo,
    reasons: scoreInfo.strengths,
    text: fullText,
  };
}

function pickNonOverlapping(cands: Candidate[], max: number) {
  const picked: Candidate[] = [];
  for (const c of [...cands].sort((a, b) => b.score - a.score)) {
    const overlaps = picked.some((p) => Math.min(p.end, c.end) - Math.max(p.start, c.start) > 0.25 * Math.min(c.end - c.start, p.end - p.start));
    // one subject per clip: the same idea told twice in the video gives one clip (the better one)
    const sameTopic = !overlaps && picked.some((p) => isRepeat(p.text, c.text));
    if (!overlaps && !sameTopic) picked.push(c);
    if (picked.length >= max) break;
  }
  return picked;
}

export function findClips(opts: {
  words: Word[];
  energy: number[];
  silences?: Range[];
  duration: number;
  length: ClipLength;
  maxClips: number;
  keywords?: string;
  extra?: number; // how many more candidates to return (for the AI re-ranking)
  category?: Category;
  /** spoken language (detected); unknown reads PT, EN and ES */
  language?: string | null;
  /** what the timeline will cut (pauses, retakes, fillers): the chosen length is the final clip's */
  cut?: CutEstimator;
}): Candidate[] {
  const preset = lengthRange(opts.length, opts.category);
  const sents = sentences(opts.words);
  if (!sents.length) return [];
  const lang = hookLang(opts.language);
  const mean = opts.energy.reduce((s, x) => s + x, 0) / Math.max(1, opts.energy.length);
  const std = Math.sqrt(opts.energy.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, opts.energy.length)) || 1;
  const ctx: Ctx = { sents, words: opts.words, energy: opts.energy, silences: opts.silences ?? [], globalMean: mean, globalStd: std, preset, lang, tail: opts.category ? CALIBRATION[opts.category].tail : 0.12, cut: opts.cut };
  const kw = (opts.keywords ?? "")
    .toLowerCase()
    .split(/[,;]+/)
    .map((k) => k.trim())
    .filter(Boolean);

  // rank possible first sentences by hook strength
  const ranked = sents
    .map((s, i) => {
      const e = energyStats(opts.energy, s.s, s.e);
      const hf = hookFeatures(s.text, (e.mean - mean) / std, lang);
      const kwHit = kw.length && kw.some((k) => s.text.toLowerCase().includes(k)) ? 1.5 : 0;
      return { i, raw: hf.raw + kwHit };
    })
    .sort((a, b) => b.raw - a.raw);
  const starts = ranked.slice(0, Math.min(70, Math.max(16, Math.ceil(sents.length * 0.45))));
  // the whole video is read: the best opening of every stretch also gets a try, so long videos are not
  // judged only by their globally strongest lines (those may all sit in one part)
  const window = Math.max(20, preset.ideal / 2);
  const tried = new Set(starts.map((x) => x.i));
  const bestIn = new Map<number, { i: number; raw: number }>();
  for (const r of ranked) {
    const k = Math.floor(sents[r.i].s / window);
    if (!bestIn.has(k)) bestIn.set(k, r);
  }
  for (const r of bestIn.values()) if (!tried.has(r.i)) starts.push(r);

  const cands: Candidate[] = [];
  for (const { i: i0 } of starts) {
    const tryStarts = [i0];
    // a hook that leans on the previous line gets one sentence of context
    if (i0 > 0 && weakOpener(sents[i0].text, lang) && sents[i0 - 1].text.split(/\s+/).length < 16) tryStarts.push(i0 - 1);
    // an answer is stronger with the question that asked for it (talk shows, podcasts, interviews)
    else if (i0 > 0 && /\?["”]?$/.test(sents[i0 - 1].text.trim()) && sents[i0].s - sents[i0 - 1].e < 2.5 && sents[i0 - 1].text.split(/\s+/).length <= 24) tryStarts.push(i0 - 1);
    for (let i of tryStarts) {
      // never open on a greeting or an audience prompt: start on the next sentence (the premise comes first)
      while (i < sents.length - 1 && (isGreeting(sents[i].text.trim(), lang) || isCrowdCue(sents[i].text, lang))) i++;
      let best: Candidate | null = null;
      for (let j = i; j < sents.length; j++) {
        const dur = finalLen(ctx, i, j);
        if (dur > preset.max) break;
        if (dur < preset.min) continue;
        // only end on a full thought (or on the last sentence before the limit)
        const nextTooLong = j + 1 >= sents.length || finalLen(ctx, i, j + 1) > preset.max;
        if (!TERMINAL.test(sents[j].text.trim()) && !nextTooLong) continue;
        // never end on "diga comigo" / "quero ouvir um amém": the clip ends on the idea
        if (isCrowdCue(sents[j].text, lang) && !nextTooLong) continue;
        const c = spanCandidate(ctx, i, j);
        if (kw.length && kw.some((k) => c.text.toLowerCase().includes(k))) {
          c.score = Math.min(100, c.score + 6);
          c.scoreInfo = { ...c.scoreInfo, total: c.score, strengths: [...c.scoreInfo.strengths, "fala sobre o tema que você buscou"] };
          c.reasons = c.scoreInfo.strengths;
        }
        if (!best || c.score > best.score) best = c;
      }
      if (best) cands.push(best);
    }
  }
  // a weak opening gets the strongest line of the clip itself as the on-screen hook (never invented text)
  const stats = { mean, sd: std };
  for (const c of cands) {
    const line = hookLineFor(opts.words, opts.energy, c.start, c.end, lang, stats);
    if (!line) continue;
    c.hookLine = titleFrom(line.text);
    c.scoreInfo = { ...c.scoreInfo, strengths: [...c.scoreInfo.strengths.slice(0, 2), "gancho na tela: frase forte do próprio corte"] };
    c.reasons = c.scoreInfo.strengths;
  }
  const max = opts.maxClips > 0 ? opts.maxClips : autoClipCap(opts.duration);
  return pickNonOverlapping(cands, max + (opts.extra ?? 0));
}

/**
 * Final pick. A number chosen by the creator is a ceiling, never a quota; "Automático" keeps the clips
 * that hold up on their own (score ≥ AUTO_MIN_SCORE), at least the best three, up to autoClipCap.
 */
export function selectClips<T extends { score: number }>(cands: T[], maxClips: number, duration: number): T[] {
  const sorted = [...cands].sort((a, b) => b.score - a.score);
  if (maxClips > 0) return sorted.slice(0, maxClips);
  const cap = autoClipCap(duration);
  return sorted.filter((c, i) => i < 3 || c.score >= AUTO_MIN_SCORE).slice(0, cap);
}

/** Builds (and honestly scores) a clip that starts at a given moment — used when the creator makes one by hand. */
export function clipAt(opts: { words: Word[]; energy: number[]; silences?: Range[]; start: number; length: ClipLength; language?: string | null }): Candidate | null {
  const preset = LENGTH_PRESETS[opts.length];
  const sents = sentences(opts.words);
  const i = sents.findIndex((x) => x.e > opts.start + 0.05);
  if (i < 0) return null;
  const mean = opts.energy.reduce((s, x) => s + x, 0) / Math.max(1, opts.energy.length);
  const std = Math.sqrt(opts.energy.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, opts.energy.length)) || 1;
  const ctx: Ctx = { sents, words: opts.words, energy: opts.energy, silences: opts.silences ?? [], globalMean: mean, globalStd: std, preset, lang: hookLang(opts.language), tail: 0.12 };
  let best: Candidate | null = null;
  for (let j = i; j < sents.length; j++) {
    const dur = sents[j].e - sents[i].s;
    if (dur > preset.max) break;
    const c = spanCandidate(ctx, i, j);
    if (dur >= Math.min(preset.min, 8) && (!best || c.score >= best.score)) best = c;
  }
  return best ?? spanCandidate(ctx, i, i);
}

/** "Corte completo": the whole video, in consecutive clips that start and end on sentences. */
export function splitWholeVideo(opts: { words: Word[]; energy: number[]; silences?: Range[]; length: ClipLength; category?: Category; language?: string | null; cut?: CutEstimator }): Candidate[] {
  const preset = lengthRange(opts.length, opts.category);
  const sents = sentences(opts.words);
  const mean = opts.energy.reduce((s, x) => s + x, 0) / Math.max(1, opts.energy.length);
  const std = Math.sqrt(opts.energy.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, opts.energy.length)) || 1;
  const ctx: Ctx = { sents, words: opts.words, energy: opts.energy, silences: opts.silences ?? [], globalMean: mean, globalStd: std, preset, lang: hookLang(opts.language), tail: opts.category ? CALIBRATION[opts.category].tail : 0.12, cut: opts.cut };
  const out: Candidate[] = [];
  let i = 0;
  while (i < sents.length) {
    let j = i;
    while (j + 1 < sents.length && finalLen(ctx, i, j + 1) <= preset.max && (finalLen(ctx, i, j) < preset.ideal || !TERMINAL.test(sents[j].text.trim()))) j++;
    out.push(spanCandidate(ctx, i, j));
    i = j + 1;
  }
  return out;
}

/** Fallback when there is no transcript: cut on silences. Honest, modest scores. */
export function findClipsBySilence(opts: { duration: number; silences: Range[]; energy: number[]; length: ClipLength; maxClips: number; category?: Category }): Candidate[] {
  const preset = lengthRange(opts.length, opts.category);
  const out: Candidate[] = [];
  let s = 0;
  let k = 1;
  // shorter than the minimum length: the whole video is the clip
  const minimum = opts.duration < preset.min && opts.duration >= 3 ? 0 : preset.min;
  while (s < opts.duration - minimum && out.length < opts.maxClips && (minimum > 0 || out.length === 0)) {
    const target = s + preset.ideal;
    const cut = opts.silences.find((r) => r.s > s + preset.min && r.s < s + preset.max && Math.abs(r.s - target) < preset.ideal * 0.5);
    const e = cut ? cut.s + 0.1 : Math.min(opts.duration, s + preset.ideal);
    const st = energyStats(opts.energy, s, e);
    const pace = Math.max(0, Math.min(10, 6 + (st.std - 4) * 0.6));
    const breakdown = { hook: 3, clarity: 5, value: 3, pace: Math.round(pace * 10) / 10, fit: 8 };
    const total = Math.round((breakdown.hook * 0.34 + breakdown.clarity * 0.2 + breakdown.value * 0.2 + breakdown.pace * 0.14 + breakdown.fit * 0.12) * 10);
    out.push({
      start: s,
      end: e,
      title: `Trecho ${k++}`,
      hook: "historia",
      score: total,
      scoreInfo: { total, breakdown, source: "regras", strengths: ["cortado nas pausas naturais"], weaknesses: ["sem transcrição, a nota não avalia o que é dito"] },
      reasons: ["cortado nas pausas naturais"],
      text: "",
    });
    s = cut ? cut.e - 0.1 : e;
  }
  return out;
}

export { sentences, type Sentence };
