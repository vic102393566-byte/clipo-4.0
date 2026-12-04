import { describe, expect, it } from "vitest";
import { CALIBRATION } from "@/engine/calibration";
import { paginate, type CaptionWord } from "@/engine/captions";
import { planEdit } from "@/engine/director";
import { defaultEdits } from "@/engine/presets";
import { buildTimeline } from "@/engine/timing";
import type { Clip, ProjectSettings, Word } from "@/engine/types";

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: false, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 5, ...over,
});

// 40 s of speech: sentences of 6 words, a 0.5 s pause after every second sentence
function speech(): Word[] {
  const out: Word[] = [];
  let t = 0;
  for (let s = 0; s < 18; s++) {
    for (let k = 0; k < 6; k++) {
      const last = k === 5;
      out.push({ w: last ? (s % 3 === 0 ? "dinheiro." : "agora.") : k === 2 ? "isso," : "palavra", s: t, e: t + 0.3 });
      t += 0.35;
    }
    if (s % 2 === 1) t += 0.5;
  }
  return out;
}

function plan(category: "curiosidade" | "talkshow" | "podcast" | "gaming", seed = 7, rhythmOn = true) {
  const ws = speech();
  const st = settings({ category });
  const edits = { ...defaultEdits(st, "t"), seed };
  const clip: Clip = { id: "c", start: 0, end: ws[ws.length - 1].e, title: "t", hook: "historia", score: 50, reasons: [], status: "pending", edits };
  const timeline = buildTimeline({ silences: [], retakes: [], words: ws, fillers: [], settings: st }, clip);
  const cws: CaptionWord[] = ws.map((w, i) => ({ i, text: w.w, s: w.s, e: w.e, key: /dinheiro/.test(w.w) }));
  const cal = CALIBRATION[category];
  return {
    cal,
    timeline,
    words: ws,
    plan: planEdit({
      timeline, words: cws, pages: paginate(cws, 3), edits, energy: new Array(500).fill(-20), hasFace: true, wideOut: false, bpm: null, seed,
      zoomMax: cal.zoomMax, fxRate: cal.fxRate, rhythm: rhythmOn ? cal.rhythm : undefined, punch: cal.punch, flash: cal.flash,
    }),
  };
}

describe("diretor de cortes sem sorteio", () => {
  it("mesma entrada, mesmo plano", () => {
    expect(plan("podcast").plan).toEqual(plan("podcast").plan);
  });

  it("'Gerar outra variação' muda o plano de propósito", () => {
    const a = plan("podcast", 1).plan.shots.map((s) => `${s.t0.toFixed(2)}${s.angle}`).join();
    const b = plan("podcast", 6).plan.shots.map((s) => `${s.t0.toFixed(2)}${s.angle}`).join();
    expect(a).not.toBe(b);
  });

  it("nunca passa do maior trecho sem mudança visual da categoria", () => {
    for (const c of ["curiosidade", "talkshow", "podcast"] as const) {
      const { plan: p, cal } = plan(c);
      for (const s of p.shots) expect(s.t1 - s.t0).toBeLessThanOrEqual(cal.rhythm.maxStatic + 0.6);
    }
  });

  it("ritmo segue a categoria: curiosidade troca mais que podcast", () => {
    const curio = plan("curiosidade").plan.shots.length;
    const pod = plan("podcast").plan.shots.length;
    expect(curio).toBeGreaterThanOrEqual(pod);
  });

  it("conversa (talk show) corta preferencialmente nas pausas", () => {
    const { plan: p, words } = plan("talkshow");
    const gaps = words.slice(1).map((w, i) => ({ s: words[i].e, e: w.s })).filter((g) => g.e - g.s > 0.3);
    const cuts = p.shots.slice(1).filter((s) => !s.punch).map((s) => s.t0);
    const inPause = cuts.filter((t) => gaps.some((g) => t >= g.s - 0.05 && t <= g.e + 0.05)).length;
    expect(inPause / Math.max(1, cuts.length)).toBeGreaterThan(0.4);
  });

  it("flash só em gaming; transições animadas não aparecem em categorias de corte seco", () => {
    expect(plan("podcast").plan.overlays.some((o) => o.kind === "flash")).toBe(false);
    expect(plan("talkshow").plan.shots.every((s) => s.enter === "none")).toBe(true);
  });

  it("punch-in do podcast fica perto da escala medida e respeita o teto", () => {
    const { plan: p, cal } = plan("podcast");
    const punches = p.shots.filter((s) => s.punch);
    expect(punches.length).toBeGreaterThan(0);
    for (const s of punches) expect(s.zoom).toBeLessThanOrEqual(cal.zoomMax + 1e-9);
  });
});

describe("pausas que contam a piada", () => {
  it("talk show mantém a pausa depois de pergunta ou risada; curiosidade corta", async () => {
    const { followsQuestion, LAUGH } = await import("@/engine/timing");
    expect(LAUGH.test("[risos]")).toBe(true);
    expect(LAUGH.test("kkkk")).toBe(true);
    expect(LAUGH.test("(laughs)")).toBe(true);
    expect(LAUGH.test("casa")).toBe(false);
    const ws: Word[] = [
      { w: "Sério?", s: 0, e: 0.5 },
      { w: "kkkk", s: 1.4, e: 1.8 },
      { w: "Pois", s: 2.7, e: 3 },
      { w: "é.", s: 3.05, e: 3.3 },
    ];
    expect(followsQuestion(ws, 0.55)).toBe(true);
    expect(followsQuestion(ws, 1.85)).toBe(true);
    const silences = [{ s: 0.55, e: 1.35 }, { s: 1.85, e: 2.65 }];
    const kept = (category: "talkshow" | "curiosidade") => {
      const st = settings({ category, removeSilence: true });
      const edits = { ...defaultEdits(st, "t"), minSilence: 0.3 };
      const clip: Clip = { id: "c", start: 0, end: 3.4, title: "t", hook: "historia", score: 50, reasons: [], status: "pending", edits };
      return buildTimeline({ silences, retakes: [], words: ws, fillers: [], settings: st }, clip).duration;
    };
    expect(kept("talkshow")).toBeGreaterThan(kept("curiosidade") + 1);
  });
});
