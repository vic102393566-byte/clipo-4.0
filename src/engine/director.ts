import type { CaptionPage, CaptionWord } from "./captions";
import { emojiFor, isKeyword } from "./captions";
import type { Timeline } from "./timing";
import type { ClipEdits, Pace, Transition } from "./types";

// The edit director: decides, for every moment of a clip, which "camera" is on,
// when to cut, what pops on screen and which sound plays. Calibrated on 51
// short videos with 1M+ views each (2.7 billion views in total):
//   - one visual change every 1.8 s (median), irregular: p25 1.0 s, p75 3.2 s
//   - changes are hard cuts between framings, not smooth zoom in/out loops
//   - when they punch in, it is a big jump (×1.4 median)
//   - the first change lands in the first 1–3 s; about half use a music bed
// One camera becomes several: wide, medium, close, extreme close and offset
// framings around the tracked face, switched on the beats of the speech.
// Nothing is drawn at random: cut points come from sentence ends, commas and
// pauses (pauses first in conversation categories), aimed at the category's
// measured shot length and never longer than its longest measured hold.

export type Angle = "wide" | "medium" | "close" | "xclose" | "left" | "right";
export type SfxKind = "whoosh" | "swoosh" | "pop" | "ding" | "boom" | "thump" | "riser" | "glitch" | "cash" | "click" | "tick";

export type Shot = { t0: number; t1: number; angle: Angle; zoom: number; dx: number; enter: Transition; punch: boolean };
export type Overlay =
  | { kind: "emphasis"; t0: number; t1: number; lines: { text: string; big: boolean }[]; money: boolean; layered?: boolean }
  | { kind: "badge"; t0: number; t1: number; text: string }
  | { kind: "emoji"; t0: number; t1: number; char: string; side: 1 | -1 }
  | { kind: "flash"; t0: number; t1: number };
export type Cue = { t: number; kind: SfxKind; gain: number };
export type EditPlan = { shots: Shot[]; overlays: Overlay[]; cues: Cue[]; beats: number[]; native: number };

// Lognormal shot lengths: many quick changes and a few long holds, like the
// reference set (median gap 1.8 s, mean ~3.1 s → ~19 changes per minute).
const PACE: Record<Pace, { median: number; sigma: number; min: number; max: number; fx: number }> = {
  calmo: { median: 3.2, sigma: 0.6, min: 1.4, max: 8, fx: 0.06 },
  dinamico: { median: 2.0, sigma: 0.8, min: 0.7, max: 7, fx: 0.12 },
  frenetico: { median: 1.4, sigma: 0.75, min: 0.5, max: 4.5, fx: 0.18 },
};

/** Zoom factor of each framing, relative to the base crop around the face. */
export function angleZoom(angle: Angle, wide: boolean) {
  const z = wide
    ? { wide: 1, medium: 1.2, close: 1.45, xclose: 1.75, left: 1.15, right: 1.15 }
    : { wide: 1, medium: 1.18, close: 1.42, xclose: 1.8, left: 1.12, right: 1.12 };
  return z[angle];
}

const clean = (s: string) => s.replace(/[.,!?;:"“”…()]/g, "").trim();
const MONEY = /^(r\$\S*|\d+[.,]?\d*\s*(mil|k|milhões?|bi)?|reais|mil|milhões?|bilhões?|\d+%|por\s?cento|dinheiro|grana|lucro|salário)$/i;
const ORDINAL: [RegExp, string][] = [
  [/^(primeir[oa]|1º|1ª)$/i, "1"],
  [/^(segund[oa]|2º|2ª)$/i, "2"],
  [/^(terceir[oa]|3º|3ª)$/i, "3"],
  [/^(quart[oa]|4º|4ª)$/i, "4"],
  [/^(quint[oa]|5º|5ª)$/i, "5"],
];

const LIST_NOUN = /^(dica|dicas|passo|ponto|erro|motivo|coisa|lugar|regra|hábito|sinal|segredo|ponto|item|tópico|estratégia|lição|pergunta|mito|truque)$/;

type OutWord = CaptionWord & { o0: number; o1: number };

export function planEdit(input: {
  timeline: Timeline;
  words: CaptionWord[];
  pages: CaptionPage[];
  edits: ClipEdits;
  energy: number[];
  hasFace: boolean;
  wideOut: boolean;
  bpm: number | null;
  seed: number;
  sceneCuts?: number[]; // the source's own cuts, in source time
  zoomMax?: number; // category ceiling of the digital zoom (1 = no zoom)
  fxRate?: number; // 0..1 share of animated transitions kept (reports: 90–100% hard cuts)
  /** measured rhythm of the category (calibration.ts); used when the creator kept the category's pace */
  rhythm?: { shotMedian: number; maxStatic: number; preferPauses: boolean };
  /** punch-in on emphasis: least seconds between them (0 = only the spacing rule) and how close */
  punch?: { every: number; scale: number };
  /** flash on the strongest word: only categories that use it (gaming); default keeps the old behaviour */
  flash?: boolean;
  /** two-layer captions: the peak word pops above the running caption instead of replacing it */
  layered?: boolean;
}): EditPlan {
  const { timeline, edits } = input;
  const dur = timeline.duration;
  const base = PACE[edits.pace ?? "dinamico"];
  // No dice: every cut is chosen from the speech. The seed only picks one of a few
  // explicit variations ("Gerar outra variação"): where the framing cycle starts and
  // whether shots lean a little shorter or longer.
  const seed = input.seed >>> 0;
  const variant = { phase: seed % 4, stretch: 0.88 + ((Math.floor(seed / 4) % 5) * 0.06) };
  const rh = input.rhythm;
  const pace = {
    ...base,
    median: (rh ? rh.shotMedian : base.median) * variant.stretch,
    max: rh ? Math.max(base.min + 0.5, Math.min(rh.maxStatic, Math.max(base.max, rh.shotMedian * 3))) : base.max,
  };
  const preferPauses = rh?.preferPauses ?? false;

  // words in output time
  const words: OutWord[] = [];
  for (const w of input.words) {
    const o0 = timeline.toOutput(w.s);
    const o1 = timeline.toOutput(w.e);
    if (o0 === null || o1 === null) continue;
    words.push({ ...w, o0, o1 });
  }

  // energy z-score per word (louder words are better punch-ins)
  const en = input.energy;
  const mean = en.reduce((s, x) => s + x, 0) / Math.max(1, en.length);
  const sd = Math.sqrt(en.reduce((s, x) => s + (x - mean) ** 2, 0) / Math.max(1, en.length)) || 1;
  const loud = (w: OutWord) => {
    const a = Math.floor(w.s * 10);
    const b = Math.max(a + 1, Math.ceil(w.e * 10));
    let m = -99;
    for (let i = a; i < b && i < en.length; i++) m = Math.max(m, en[i]);
    return (m - mean) / sd;
  };

  // beat grid (music starts with the clip)
  const beats: number[] = [];
  if (input.bpm && edits.music.track && edits.beatSync) {
    const step = 60 / input.bpm;
    for (let t = 0; t < dur; t += step) beats.push(t);
  }
  const nearBeat = (t: number) => {
    if (!beats.length) return null;
    const k = Math.round(t / (60 / input.bpm!));
    const b = k * (60 / input.bpm!);
    return Math.abs(b - t) < 0.12 ? b : null;
  };

  // ---------- candidate cut points (between words) ----------
  type Cand = { t: number; strength: number };
  const cands: Cand[] = [];
  for (let i = 1; i < words.length; i++) {
    const a = words[i - 1];
    const b = words[i];
    let strength = 1;
    const pause = b.o0 - a.o1 > 0.3;
    if (/[.!?…]["”]?$/.test(a.text)) strength = 3;
    else if (/[,;:]$/.test(a.text) || pause) strength = 2;
    // conversation (talk show, edutainment) cuts in the pauses; narration cuts on the text beats
    if (preferPauses && (pause || b.o0 - a.o1 > 0.15)) strength += 1;
    // fast, continuous speech has no gaps between words: cut right where the next word starts
    let t = b.o0 - a.o1 >= 0.03 ? (a.o1 + b.o0) / 2 : b.o0;
    const nb = nearBeat(t);
    if (nb !== null && nb > a.o1 - 0.04 && nb < b.o0 + 0.04) {
      t = nb;
      strength += 1;
    }
    cands.push({ t, strength });
  }
  const jumps = timeline.starts.slice(1).filter((t) => t > 0.3 && t < dur - 0.3);

  // ---------- shot boundaries ----------
  const bounds: { t: number; strength: number; jump: boolean }[] = jumps.map((t) => ({ t, strength: 4, jump: true }));
  let t = 0;
  let guard = 0;
  while (t < dur - pace.min && guard++ < 500) {
    // aim at the category's typical shot; the speech structure (sentence ends, commas,
    // pauses) moves each cut, which is what keeps the rhythm irregular and natural
    const d = Math.min(pace.max, Math.max(pace.min, pace.median));
    const target = t + d;
    const nextJump = jumps.find((j) => j > t + 0.25);
    if (nextJump !== undefined && nextJump <= target + 0.2) {
      t = nextJump;
      continue;
    }
    let best: Cand | null = null;
    let bestScore = -Infinity;
    for (const c of cands) {
      if (c.t < t + pace.min || c.t > t + pace.max) continue;
      const score = c.strength * 0.8 - Math.abs(c.t - target) / d * 2.4;
      if (score > bestScore) {
        bestScore = score;
        best = c;
      }
    }
    if (!best) {
      // nothing to snap to (music, silence, b-roll talk): cut on time
      if (target < dur - 0.5) {
        bounds.push({ t: target, strength: 0, jump: false });
        t = target;
        continue;
      }
      break;
    }
    bounds.push({ t: best.t, strength: best.strength, jump: false });
    t = best.t;
  }
  // the source already cuts here: our camera stays put around those moments
  const native = (input.sceneCuts ?? []).map((t) => timeline.toOutput(t)).filter((t): t is number => t !== null);
  for (let k = bounds.length - 1; k >= 0; k--) {
    if (!bounds[k].jump && native.some((n) => Math.abs(n - bounds[k].t) < pace.min + 0.3)) bounds.splice(k, 1);
  }
  bounds.sort((a, b) => a.t - b.t);
  const merged: typeof bounds = [];
  for (const b of bounds) {
    const last = merged[merged.length - 1];
    if (last && b.t - last.t < 0.45) {
      if (b.strength > last.strength) merged[merged.length - 1] = b;
      continue;
    }
    if (b.t < 0.4 || b.t > dur - 0.3) continue;
    merged.push(b);
  }

  // ---------- punch-ins on the strongest words ----------
  const strong = words
    .map((w) => ({ w, score: (isKeyword(w.text) ? 1.2 : 0) + (MONEY.test(clean(w.text)) ? 1.2 : 0) + Math.max(0, loud(w)) * 0.8 }))
    .filter((x) => x.score > 1.4 && x.w.o0 > 1.2 && x.w.o0 < dur - 1.5)
    .sort((a, b) => b.score - a.score);
  const punches: number[] = [];
  const punchGap = Math.max(6, input.punch?.every ?? 0);
  for (const s of strong) {
    if (punches.length >= Math.max(1, Math.floor(dur / Math.max(8, punchGap)))) break;
    // the punch-in lands where the emphasis sentence starts, if that is close, not mid-word
    const k = words.indexOf(s.w);
    let j = k;
    while (j > 0 && k - j < 6 && !/[.!?…]["”]?$/.test(words[j - 1].text) && s.w.o0 - words[j - 1].o0 < 1.5) j--;
    const at = (j > 0 && /[.!?…]["”]?$/.test(words[j - 1].text) ? words[j].o0 : s.w.o0) - 0.02;
    if (at < 1.2 || punches.some((p) => Math.abs(p - at) < punchGap)) continue;
    punches.push(at);
  }
  for (const p of punches) {
    // a cut already planned at that sentence start becomes the punch-in (source jump cuts stay as they are)
    const near = merged.find((b) => Math.abs(b.t - p) < 0.35);
    if (near) {
      if (!near.jump) near.strength = 5;
      continue;
    }
    merged.push({ t: p, strength: 5, jump: false });
  }
  merged.sort((a, b) => a.t - b.t);

  // ---------- angles ----------
  const shots: Shot[] = [];
  const times = [0, ...merged.map((b) => b.t), dur];
  let prev: Angle = "medium";
  let lastFx = -10;
  let fxBudget = 0;
  let wideTurn = variant.phase;
  let tightTurn = variant.phase;
  const fxPool: Transition[] = edits.transition === "none" ? [] : [edits.transition];
  // framings in a fixed order: a new sentence moves between the open and the tight side;
  // a cut inside a sentence stays on the same side with a smaller change
  const OPEN: Angle[] = input.hasFace ? ["wide", "left", "wide", "right"] : ["wide"];
  const TIGHT: Angle[] = ["close", "medium"];
  for (let i = 0; i < times.length - 1; i++) {
    const t0 = times[i];
    const t1 = times[i + 1];
    const b = i > 0 ? merged[i - 1] : null;
    const isPunch = !!b && b.strength === 5;
    const openSide: boolean = prev === "wide" || prev === "left" || prev === "right";
    let angle: Angle;
    if (i === 0) angle = input.hasFace ? "close" : "medium";
    else if (isPunch) angle = prev === "xclose" ? "close" : "xclose";
    else if (prev === "xclose") angle = "close"; // back out of a punch-in
    else if (b && (b.strength >= 3 || b.jump) === openSide) angle = TIGHT[tightTurn++ % TIGHT.length];
    else angle = OPEN[wideTurn++ % OPEN.length];
    if (angle === prev) angle = openSide ? "close" : "wide";
    let enter: Transition = "none";
    if (b && !isPunch && fxPool.length && (b.strength >= 3 || b.jump) && t0 - lastFx > 5) {
      // a fixed share of the eligible cuts, not a coin flip
      fxBudget += pace.fx * 2.2 * (input.fxRate ?? 1);
      if (fxBudget >= 1) {
        enter = fxPool[0];
        lastFx = t0;
        fxBudget -= 1;
      }
    }
    // framings keep their order (wide < medium < close < extreme) but stay under the category ceiling
    const cap = input.zoomMax ?? 1.8;
    const raw = isPunch && input.punch?.scale ? Math.max(input.punch.scale, angleZoom("close", input.wideOut)) : angleZoom(angle, input.wideOut);
    const zoom = cap >= 1.8 ? raw : 1 + (raw - 1) * Math.max(0, cap - 1) / (angleZoom("xclose", input.wideOut) - 1);
    const dx = angle === "left" ? -0.12 : angle === "right" ? 0.12 : 0;
    shots.push({ t0, t1, angle, zoom, dx, enter, punch: isPunch });
    prev = angle;
  }

  // ---------- overlays ----------
  const overlays: Overlay[] = [];
  const busy = (a: number, b: number) => overlays.some((o) => o.kind !== "flash" && !(b < o.t0 - 0.2 || a > o.t1 + 0.2));
  const ctaStart = dur >= 6.5 ? Math.max(3.6, dur - 2.8) : dur;

  if (edits.emphasisCards && words.length > 6) {
    const cards = strong.filter((s) => s.w.o0 > 1.6 && s.w.o1 < ctaStart - 0.3);
    let placed = 0;
    const maxCards = Math.max(1, Math.floor(dur / 9));
    let lastCard = -10;
    for (const s of cards) {
      if (placed >= maxCards) break;
      if (s.w.o0 - lastCard < 6) continue;
      const k = words.indexOf(s.w);
      const from = Math.max(0, k - (k > 0 && !/[.!?…,]$/.test(words[k - 1].text) ? 1 : 0));
      let to = k;
      while (to + 1 < words.length && to - from < 3 && !/[.!?…,]$/.test(words[to].text) && words[to + 1].o0 - words[to].o1 < 0.25) to++;
      const span = words.slice(from, to + 1);
      const t0 = span[0].o0 - 0.05;
      const t1 = Math.min(ctaStart - 0.2, Math.max(t0 + 0.9, span[span.length - 1].o1 + 0.3), t0 + 2.2);
      if (busy(t0, t1)) continue;
      if (input.layered) {
        // second layer: only the peak word, short, while the small caption keeps running below
        const t1w = Math.min(ctaStart - 0.2, Math.max(s.w.o0 + 0.7, s.w.o1 + 0.35), s.w.o0 + 1.3);
        overlays.push({ kind: "emphasis", t0: s.w.o0 - 0.04, t1: t1w, lines: [{ text: clean(s.w.text), big: true }], money: MONEY.test(clean(s.w.text)), layered: true });
        lastCard = s.w.o0;
        placed++;
        continue;
      }
      const lines: { text: string; big: boolean }[] = [];
      const before = span.filter((w) => w !== s.w && w.o0 < s.w.o0).map((w) => clean(w.text)).join(" ");
      const after = span.filter((w) => w !== s.w && w.o0 > s.w.o0).map((w) => clean(w.text)).join(" ");
      if (before) lines.push({ text: before, big: false });
      lines.push({ text: clean(s.w.text), big: true });
      if (after) lines.push({ text: after, big: false });
      overlays.push({ kind: "emphasis", t0, t1, lines, money: MONEY.test(clean(s.w.text)) });
      lastCard = s.w.o0;
      placed++;
    }
  }

  if (edits.stickers) {
    for (let k = 0; k < words.length; k++) {
      const w = words[k];
      const ord = ORDINAL.find(([re]) => re.test(clean(w.text)));
      if (!ord || w.o0 < 0.8) continue;
      // only real lists: "primeiro: …", "em primeiro lugar", "segunda dica" — not "primeiro-ministro" or "segundo ele"
      const next = clean(words[k + 1]?.text ?? "").toLowerCase();
      const prevW = clean(words[k - 1]?.text ?? "").toLowerCase();
      const listy = /[,:]$/.test(w.text) || prevW === "em" || LIST_NOUN.test(next);
      if (!listy) continue;
      const t0 = w.o0;
      const t1 = Math.min(ctaStart, t0 + 1.6);
      if (busy(t0, t1)) continue;
      overlays.push({ kind: "badge", t0, t1, text: ord[1] });
    }
    let lastEmoji = -10;
    let side: 1 | -1 = 1;
    for (const w of words) {
      if (w.o0 - lastEmoji < 4.5 || w.o0 < 1.5 || w.o1 > ctaStart - 0.3) continue;
      if (!isKeyword(w.text) && !MONEY.test(clean(w.text))) continue;
      const char = emojiFor(w.text);
      if (!char) continue;
      const t0 = w.o0;
      const t1 = t0 + 1.1;
      if (busy(t0, t1)) continue;
      overlays.push({ kind: "emoji", t0, t1, char, side });
      side = side === 1 ? -1 : 1;
      lastEmoji = w.o0;
    }
  }
  if (strong[0] && edits.sfx !== "off" && (input.flash ?? true)) {
    const t0 = strong[0].w.o0 - 0.02;
    overlays.push({ kind: "flash", t0, t1: t0 + 0.14 });
  }
  overlays.sort((a, b) => a.t0 - b.t0);

  // ---------- sound design ----------
  const placed: (Cue & { prio: number })[] = [];
  if (edits.sfx !== "off") {
    const soft = edits.sfx === "suave";
    const gamer = edits.sfx === "gamer";
    // at most one sound every 0.45 s; the more important one wins
    const add = (t: number, kind: SfxKind, gain: number, prio: number) => {
      const clash = placed.findIndex((c) => Math.abs(c.t - t) < 0.45);
      if (clash >= 0) {
        if (placed[clash].prio >= prio) return;
        placed.splice(clash, 1);
      }
      placed.push({ t: Math.max(0, t), kind, gain, prio });
    };
    add(0.02, soft ? "whoosh" : "boom", soft ? 0.5 : 0.8, 9);
    for (const s of shots) {
      if (s.enter !== "none" && s.t0 > 0) add(s.t0 - 0.12, s.enter === "glitch" || gamer ? "glitch" : "whoosh", 0.7, 6);
      else if (s.punch && !soft) add(s.t0, "thump", 0.55, 5);
    }
    for (const o of overlays) {
      if (o.kind === "emphasis") {
        add(o.t0 - 0.05, "swoosh", soft ? 0.45 : 0.6, 7);
        if (o.money && !soft) add(o.t0 + 0.22, "cash", 0.6, 7);
      } else if (o.kind === "badge") add(o.t0, gamer ? "tick" : "ding", 0.6, 7);
      else if (o.kind === "emoji" && !soft) add(o.t0, "pop", 0.45, 4);
    }
    if (ctaStart < dur && edits.cta.enabled) add(ctaStart - 0.05, soft ? "swoosh" : "pop", 0.5, 6);
  }
  const cues: Cue[] = placed.sort((a, b) => a.t - b.t).map(({ t, kind, gain }) => ({ t, kind, gain }));

  return { shots, overlays, cues, beats, native: native.filter((n) => n > 0 && n < dur).length };
}

export function shotAt(plan: EditPlan, t: number) {
  const s = plan.shots;
  let lo = 0;
  let hi = s.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (s[mid].t0 <= t) lo = mid;
    else hi = mid - 1;
  }
  return { shot: s[lo], index: lo };
}

/** Changes per minute, for the editor to show the rhythm in plain numbers. */
export function changesPerMinute(plan: EditPlan, duration: number) {
  return Math.round(((plan.shots.length - 1) / Math.max(1, duration)) * 60);
}
