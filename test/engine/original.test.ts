import { describe, expect, it } from "vitest";
import { keepsOriginal, originalCandidate, originalEdits } from "@/engine/editModes";
import { defaultEdits } from "@/engine/presets";
import { buildTimeline } from "@/engine/timing";
import type { Clip, ClipEdits, ProjectSettings, Range, Word } from "@/engine/types";

// "Everything off" (cuts, pause removal, captions and effects) must give back the original:
// same duration, same content, no automatic cut anywhere.

const off = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: false, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 5,
  captions: false, editMode: "cuts", ...over,
});

// 95.4 s of speech with long pauses, fillers and a retake: plenty an edit would normally remove
const DURATION = 95.4;
function material() {
  const words: Word[] = [];
  const silences: Range[] = [];
  let t = 0.8;
  for (let i = 0; i < 120; i++) {
    words.push({ w: i % 9 === 0 ? "né" : "palavra", s: t, e: t + 0.3 });
    t += 0.35;
    if (i % 10 === 9) {
      silences.push({ s: t, e: t + 1.2 });
      t += 1.2;
    }
  }
  const fillers = words.map((w, i) => (w.w === "né" ? i : -1)).filter((i) => i >= 0);
  const retakes: Range[] = [{ s: 10, e: 14 }];
  return { words, silences, fillers, retakes };
}

function clipOf(settings: ProjectSettings, edits?: ClipEdits): Clip {
  const m = material();
  const c = originalCandidate(DURATION, "Entrevista completa.mp4", m.words);
  return { id: "c1", start: c.start, end: c.end, title: c.title, hook: c.hook, score: c.score, reasons: c.reasons, status: "pending", edits: edits ?? originalEdits(defaultEdits(settings, c.title)) };
}

describe("vídeo original preservado (tudo desligado)", () => {
  it("reconhece o modo só quando cortes, silêncio, vícios, takes, legendas e efeitos estão desligados", () => {
    expect(keepsOriginal(off())).toBe(true);
    expect(keepsOriginal(off({ removeSilence: true }))).toBe(false);
    expect(keepsOriginal(off({ removeFillers: true }))).toBe(false);
    expect(keepsOriginal(off({ removeRetakes: true }))).toBe(false);
    expect(keepsOriginal(off({ captions: undefined }))).toBe(false); // captions on
    expect(keepsOriginal(off({ editMode: "full" }))).toBe(false); // effects on
  });

  it("um único corte do começo ao fim do arquivo, com o nome do vídeo", () => {
    const c = originalCandidate(DURATION, "Entrevista completa.mp4", []);
    expect([c.start, c.end, c.title]).toEqual([0, DURATION, "Entrevista completa"]);
  });

  it("a linha do tempo mantém a duração inteira, mesmo com pausas, vícios e takes no material", () => {
    const m = material();
    const settings = off();
    const timeline = buildTimeline({ ...m, settings }, clipOf(settings));
    expect(timeline.ranges).toEqual([{ s: 0, e: DURATION }]);
    expect(timeline.duration).toBeCloseTo(DURATION, 6);
    // every instant of the source maps to the same instant of the output
    for (const t of [0, 0.5, 10, 12, 47.3, DURATION - 0.01]) expect(timeline.toOutput(t)).toBeCloseTo(t, 6);
  });

  it("modelo, preset ou estilo de referência que peça cortes ou aparas não encurta o original", () => {
    const settings = off({ styleOverrides: { removeSilence: true, trimStart: 2, trimEnd: -3, manualCuts: [{ s: 20, e: 25 }] } as Partial<ClipEdits> });
    const edits = originalEdits(defaultEdits(settings, "t"));
    expect(edits).toMatchObject({ removeSilence: false, trimStart: 0, trimEnd: 0, manualCuts: [], splits: [] });
    const timeline = buildTimeline({ ...material(), settings }, clipOf(settings, edits));
    expect(timeline.duration).toBeCloseTo(DURATION, 6);
  });

  it("sem efeitos adicionados: sem música, sons, zooms, transições, legendas ou título", () => {
    const e = originalEdits(defaultEdits(off(), "t"));
    expect(e).toMatchObject({ captions: false, zoomMode: "off", transition: "none", sfx: "off", filter: "natural", showHookTitle: false, emphasisCards: false, stickers: false });
    expect(e.music.track).toBeNull();
    expect(e.voice).toBeNull();
  });

  it("controle: com a remoção de silêncio ligada, o mesmo material fica mais curto", () => {
    const settings = off({ removeSilence: true });
    const edits = { ...defaultEdits(settings, "t"), speechGuard: true };
    const timeline = buildTimeline({ ...material(), settings }, clipOf(settings, edits));
    expect(timeline.duration).toBeLessThan(DURATION - 5);
  });
});
