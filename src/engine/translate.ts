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

/* ---------------- translating a project (captions + on-screen texts) ---------------- */

type ClipTexts = { title: string; hookLine?: string; hookTitle?: string };
/** Per clip: the translated texts and the originals (restored when the creator goes back). */
export type TranslatedClipTexts = Record<string, { to: ClipTexts; from: ClipTexts }>;
export type ProjectTranslation = CaptionTranslation & { clipTexts?: TranslatedClipTexts };

type TranslatableProject = {
  words: Word[];
  detectedLanguage?: string | null;
  captionTranslation?: ProjectTranslation;
  clips: { id: string; title: string; hookLine?: string; edits: { captionLanguage?: string; hookTitle?: string } }[];
};

export type TranslateResult = { ok: true; provider: string } | { ok: false; error: string };
type Post = (lines: string[], target: string, source: string | null) => Promise<{ lines?: string[]; provider?: string; error?: string; ok: boolean }>;

/** Calls the free translation route (Groq free tier); never a paid service. */
export const translateRoute: Post = async (lines, target, source) => {
  const r = await fetch("/api/ai/translate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ lines, target, source }) }).catch(() => null);
  const j = ((await r?.json().catch(() => null)) ?? {}) as { lines?: string[]; provider?: string; error?: string };
  return { ...j, ok: !!r?.ok };
};

async function translateLines(lines: string[], target: string, source: string | null, post: Post) {
  const out: string[] = [];
  let provider = "";
  for (let k = 0; k < lines.length; k += 60) {
    const batch = lines.slice(k, k + 60);
    const j = await post(batch, target, source);
    if (!j.ok || !j.lines || j.lines.length !== batch.length || j.lines.some((l) => !l.trim()))
      throw new Error(j.error ?? "O serviço de tradução não respondeu agora.");
    provider = j.provider ?? provider;
    out.push(...j.lines);
  }
  return { out, provider };
}

/**
 * Translates the captions and the clips' on-screen texts (title, hook) into `target`.
 * All or nothing: if any part fails, the project is left exactly as it was and the
 * error says so (a failed translation is never reported as done). The audio is untouched.
 */
export async function translateProject(p: TranslatableProject, target: string, post: Post = translateRoute): Promise<TranslateResult> {
  const source = p.detectedLanguage ?? null;
  if (!target || target === source) return { ok: false, error: "As legendas já estão no idioma falado." };
  if (!p.words.length) return { ok: false, error: "Não há fala transcrita para traduzir." };
  try {
    const segs = translationSegments(p.words);
    const caps = await translateLines(segs.map((s) => s.text), target, source, post);
    // titles and hooks: each distinct text once
    const originals = p.clips.map<ClipTexts>((c) => ({ title: c.title, hookLine: c.hookLine, hookTitle: c.edits.hookTitle }));
    const unique = [...new Set(originals.flatMap((o) => [o.title, o.hookLine, o.hookTitle]).filter((t): t is string => !!t && !!t.trim()))];
    const texts = unique.length ? await translateLines(unique, target, source, post) : { out: [], provider: caps.provider };
    const map = new Map(unique.map((t, i) => [t, texts.out[i].trim()]));
    const tr = (t?: string) => (t ? (map.get(t) ?? t) : t);

    const clipTexts: TranslatedClipTexts = {};
    p.clips.forEach((c, i) => {
      const from = originals[i];
      const to: ClipTexts = { title: tr(from.title)!, hookLine: tr(from.hookLine), hookTitle: tr(from.hookTitle) };
      clipTexts[c.id] = { from, to };
      c.title = to.title;
      c.hookLine = to.hookLine;
      c.edits.hookTitle = to.hookTitle;
      c.edits.captionLanguage = target;
    });
    p.captionTranslation = { language: target, from: source, segments: segs.map((s, i) => ({ ...s, text: caps.out[i].trim() })), provider: caps.provider || texts.provider, clipTexts };
    return { ok: true, provider: caps.provider };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "O serviço de tradução não respondeu agora." };
  }
}

/** Back to the spoken language: captions, and the titles/hooks the creator did not edit since. */
export function revertTranslation(p: TranslatableProject) {
  const texts = p.captionTranslation?.clipTexts ?? {};
  for (const c of p.clips) {
    const t = texts[c.id];
    if (t) {
      if (c.title === t.to.title) c.title = t.from.title;
      if (c.hookLine === t.to.hookLine) c.hookLine = t.from.hookLine;
      if (c.edits.hookTitle === t.to.hookTitle) c.edits.hookTitle = t.from.hookTitle;
    }
    c.edits.captionLanguage = undefined;
  }
}

/** Re-applies a translation already made (switching back and forth costs no new call). */
export function reapplyTranslation(p: TranslatableProject) {
  const tr = p.captionTranslation;
  if (!tr) return false;
  for (const c of p.clips) {
    const t = tr.clipTexts?.[c.id];
    if (t) {
      if (c.title === t.from.title) c.title = t.to.title;
      if (c.hookLine === t.from.hookLine) c.hookLine = t.to.hookLine;
      if (c.edits.hookTitle === t.from.hookTitle) c.edits.hookTitle = t.to.hookTitle;
    }
    c.edits.captionLanguage = tr.language;
  }
  return true;
}
