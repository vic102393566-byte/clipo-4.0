import { TARGET_RATE } from "./media";
import type { Range, Word } from "./types";

/** RMS energy in dB, one value per `hop` seconds. */
export function energyProfile(samples: Float32Array, hop = 0.1): number[] {
  const n = Math.floor(hop * TARGET_RATE);
  const out: number[] = [];
  for (let i = 0; i + n <= samples.length; i += n) {
    let sum = 0;
    for (let j = i; j < i + n; j++) sum += samples[j] * samples[j];
    const rms = Math.sqrt(sum / n);
    out.push(Math.max(-90, 20 * Math.log10(rms + 1e-9)));
  }
  return out;
}

function percentile(xs: number[], p: number) {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))] ?? -60;
}

/**
 * Silence detection with an adaptive threshold: anything a few dB above the
 * noise floor counts as voice. Works for noisy phone recordings too.
 */
export function detectSilences(energy: number[], hop = 0.1, minSilence = 0.35): Range[] {
  if (!energy.length) return [];
  const floor = percentile(energy, 0.1);
  const voice = percentile(energy, 0.7);
  const threshold = Math.min(voice - 6, Math.max(floor + 8, -48));
  const out: Range[] = [];
  let start = -1;
  for (let i = 0; i <= energy.length; i++) {
    const silent = i < energy.length && energy[i] < threshold;
    if (silent && start < 0) start = i;
    if (!silent && start >= 0) {
      const s = start * hop;
      const e = i * hop;
      if (e - s >= minSilence) out.push({ s, e });
      start = -1;
    }
  }
  return out;
}

/** Split long audio into ~maxSec chunks, cutting inside silences when possible. */
export function chunkPlan(duration: number, silences: Range[], maxSec = 95): Range[] {
  const chunks: Range[] = [];
  let s = 0;
  while (s < duration - 0.5) {
    let e = Math.min(duration, s + maxSec);
    if (e < duration) {
      const candidates = silences.filter((r) => r.s > s + maxSec * 0.55 && r.s < e);
      if (candidates.length) {
        const best = candidates.reduce((a, b) => (b.e - b.s > a.e - a.s ? b : a));
        e = (best.s + best.e) / 2;
      }
    }
    chunks.push({ s, e });
    s = e;
  }
  return chunks;
}

// pure hesitation sounds (PT, EN, ES): always cuttable
const FILLERS = new Set([
  "hum", "hmm", "humm", "ahn", "ãhn", "ã", "ãã", "éé", "ééé", "eh", "ehh", "uhm", "hã", "ah", "ahh", "aham",
  "um", "umm", "uh", "uhh", "erm", "er", "mm", "mmm", "ehm", "eeh", "mmh",
]);
// real words that are fillers only when short and isolated by a pause ("né", EN "like", ES "este")
const SOFT_FILLERS = new Set(["né", "tipo", "é", "like", "este", "esto"]);
// common words elsewhere: a filler only when a hesitation pause follows
const PAUSE_AFTER_ONLY = new Set(["like", "este", "esto"]);

const clean = (w: string) =>
  w
    .toLowerCase()
    .normalize("NFC")
    .replace(/[.,!?;:"“”…()]/g, "")
    .trim();

/** Indexes of filler words ("hum", "ééé", "uh", a trailing "né"…) that can be cut. */
export function detectFillers(words: Word[]): number[] {
  const out: number[] = [];
  words.forEach((w, i) => {
    const c = clean(w.w);
    if (FILLERS.has(c)) out.push(i);
    else if (SOFT_FILLERS.has(c) && w.e - w.s < 0.45) {
      const next = words[i + 1];
      const gapAfter = next ? next.s - w.e : 1;
      const prev = words[i - 1];
      const gapBefore = prev ? w.s - prev.e : 1;
      if (gapAfter > 0.3 || (gapBefore > 0.4 && !PAUSE_AFTER_ONLY.has(c))) out.push(i);
    }
  });
  return out;
}

export type Sentence = { text: string; s: number; e: number; from: number; to: number };

export function sentences(words: Word[]): Sentence[] {
  const out: Sentence[] = [];
  let from = 0;
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    const endPunct = /[.!?…]["”]?$/.test(w.w.trim());
    const pause = next ? next.s - w.e : 99;
    const long = i - from >= 28;
    if (endPunct || pause > 0.75 || long || !next) {
      const slice = words.slice(from, i + 1);
      out.push({ text: slice.map((x) => x.w).join(" ").replace(/\s+/g, " ").trim(), s: slice[0].s, e: w.e, from, to: i });
      from = i + 1;
    }
  }
  return out.filter((s) => s.text.length > 0);
}

/**
 * Repeated takes: when a creator restarts a sentence, the earlier attempt is
 * very similar to the next one. We keep the last take and mark the others.
 */
export function detectRetakes(sents: Sentence[]): Range[] {
  const tokens = (t: string) => clean(t).split(/\s+/).filter((x) => x.length > 2);
  const out: Range[] = [];
  for (let i = 0; i < sents.length - 1; i++) {
    const a = sents[i];
    for (let j = i + 1; j < Math.min(sents.length, i + 3); j++) {
      const b = sents[j];
      if (b.s - a.e > 10) break;
      const ta = tokens(a.text);
      const tb = new Set(tokens(b.text));
      if (ta.length < 3) continue;
      const overlap = ta.filter((x) => tb.has(x)).length / ta.length;
      const samePrefix = ta.slice(0, 3).join(" ") === tokens(b.text).slice(0, 3).join(" ");
      if (overlap > 0.7 || (samePrefix && overlap > 0.45)) {
        out.push({ s: a.s, e: sents[j - 1].e });
        break;
      }
    }
  }
  return out;
}
