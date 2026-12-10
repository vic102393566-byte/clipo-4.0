import { calibrationFor } from "./calibration";
import { guardCut } from "./speech";
import type { Clip, Project, Range, Word } from "./types";

/** Laughter as Whisper writes it: "[risos]", "(laughs)", "haha", "kkkk", "jajaja". */
export const LAUGH = /^[[(]?(risos?|risadas?|laughs?|laughter|risas?)[\])]?[.,!]?$|^(ha|he|ja|je|rs|k){2,}[.,!]*$/i;

/** A pause right after a question or a laugh (the beat before the answer or the punchline) — kept in humor/talk shows and reacts. */
export function followsQuestion(words: Word[], silenceStart: number) {
  let lo = 0;
  let hi = words.length - 1;
  let idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].e <= silenceStart + 0.15) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  if (idx < 0 || silenceStart - words[idx].e >= 0.3) return false;
  const w = words[idx].w.trim();
  return /\?["”]?$/.test(w) || LAUGH.test(w);
}

/**
 * The output timeline of a clip: its source range minus long silences,
 * repeated takes and filler words. Everything (preview, captions, export)
 * goes through this mapping so what you see is what you export.
 */
export type Timeline = {
  ranges: Range[]; // kept source ranges, in order
  starts: number[]; // output start of each range
  duration: number;
  toSource: (tOut: number) => number;
  toOutput: (tSrc: number) => number | null;
  nextKept: (tSrc: number) => number | null; // where to jump when inside a cut
};

export function buildTimeline(project: Pick<Project, "silences" | "retakes" | "words" | "fillers" | "settings">, clip: Clip): Timeline {
  const e = clip.edits;
  const s0 = Math.max(0, clip.start + e.trimStart);
  const e0 = Math.max(s0 + 0.5, clip.end + e.trimEnd);

  const cuts: Range[] = [];
  const guard = e.speechGuard === true;
  if (e.removeSilence) {
    // speech kept on each side of a cut depends on the category: tight for fast
    // narration (40 ms), natural breathing for conversation and podcasts (110–150 ms)
    const cal = calibrationFor(e.preset, project.settings.category);
    const pad = cal.silence.pad;
    for (const r of project.silences) {
      const len = r.e - r.s;
      if (len < e.minSilence || len <= pad * 2 + 0.06) continue;
      if (cal.silence.protectAfterQuestion && len <= cal.silence.protectAfterQuestion && followsQuestion(project.words, r.s)) continue;
      // the reaction after the last line is the ending in react/edutainment: keep it
      if (cal.tail > 0.3 && r.e >= e0 - 0.05) continue;
      // the beat after a question is part of the delivery
      if (guard && len <= 0.35 && followsQuestion(project.words, r.s)) continue;
      const c = { s: r.s + pad, e: r.e - pad };
      // never through a word: its tail and attack stay, a word said softly inside the pause stays
      const safe = guard ? guardCut(c, project.words) : c;
      if (safe) cuts.push(safe);
    }
  }
  if (project.settings.removeRetakes) cuts.push(...project.retakes);
  // ranges the creator deleted by hand in the timeline
  for (const m of e.manualCuts ?? []) cuts.push({ s: m.s, e: m.e });
  if (project.settings.removeFillers) {
    const isFiller = new Set(project.fillers);
    for (const i of project.fillers) {
      const w = project.words[i];
      if (!w) continue;
      if (!guard) {
        cuts.push({ s: w.s - 0.02, e: w.e + 0.03 });
        continue;
      }
      // the neighbours keep their own start and end
      const prev = project.words[i - 1];
      const next = project.words[i + 1];
      const s = Math.max(w.s - 0.02, prev && !isFiller.has(i - 1) ? prev.e + 0.02 : -Infinity);
      const en = Math.min(w.e + 0.03, next && !isFiller.has(i + 1) ? next.s - 0.02 : Infinity);
      if (en - s > 0.03) cuts.push({ s, e: en });
    }
  }

  let kept: Range[] = [{ s: s0, e: e0 }];
  for (const c of cuts.sort((a, b) => a.s - b.s)) {
    if (c.e <= s0 || c.s >= e0) continue;
    const next: Range[] = [];
    for (const k of kept) {
      if (c.e <= k.s || c.s >= k.e) next.push(k);
      else {
        if (c.s > k.s) next.push({ s: k.s, e: c.s });
        if (c.e < k.e) next.push({ s: c.e, e: k.e });
      }
    }
    kept = next;
  }
  kept = kept.filter((k) => k.e - k.s > 0.12);
  if (!kept.length) kept = [{ s: s0, e: e0 }];

  const starts: number[] = [];
  let acc = 0;
  for (const k of kept) {
    starts.push(acc);
    acc += k.e - k.s;
  }

  return {
    ranges: kept,
    starts,
    duration: acc,
    toSource(tOut) {
      const t = Math.max(0, Math.min(acc - 1e-3, tOut));
      let i = kept.length - 1;
      while (i > 0 && starts[i] > t) i--;
      return kept[i].s + (t - starts[i]);
    },
    toOutput(tSrc) {
      for (let i = 0; i < kept.length; i++) {
        if (tSrc >= kept[i].s && tSrc <= kept[i].e) return starts[i] + (tSrc - kept[i].s);
      }
      return null;
    },
    nextKept(tSrc) {
      for (const k of kept) if (k.s > tSrc) return k.s;
      return null;
    },
  };
}
