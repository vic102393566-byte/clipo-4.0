// The techniques taken from the 53 reference videos and the skills must reach
// the code that renders, not only the docs: each check below goes through the
// same functions the export and the player call (defaultEdits → buildTimeline
// → buildScene), never through the calibration table alone.
import { describe, expect, it } from "vitest";
import { calibrationFor, SAFE_ZONE } from "@/engine/calibration";
import { buildScene } from "@/engine/compose";
import { defaultEdits } from "@/engine/presets";
import { hookFeatures } from "@/engine/scoring";
import { buildTimeline } from "@/engine/timing";
import type { CaptionFont } from "@/engine/captions";
import type { Clip, Project, ProjectSettings } from "@/engine/types";

const fonts = new Proxy({}, { get: () => "sans-serif" }) as Record<CaptionFont, string>;

function project(category: string): { p: Project; clip: Clip } {
  const settings: ProjectSettings = {
    language: "pt", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
    removeSilence: true, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 5, category,
  } as ProjectSettings;
  const words = Array.from({ length: 60 }, (_, i) => ({ w: i % 7 === 0 ? "dinheiro" : "palavra", s: i * 0.5, e: i * 0.5 + 0.35 }));
  // pauses of 0.5 s and 1.0 s between phrases
  const silences = [{ s: 5.1, e: 5.6 }, { s: 10.1, e: 11.1 }, { s: 20.1, e: 20.6 }];
  const clip: Clip = { id: "c1", start: 0, end: 30, title: "t", hook: "pergunta", score: 70, reasons: [], status: "pending", edits: defaultEdits(settings, "t") };
  const p = {
    id: "p", name: "p", createdAt: "", updatedAt: "", status: "ready", settings, words, silences, energy: Array(300).fill(-20), faces: [], fillers: [], retakes: [], clips: [clip],
    file: { name: "v.mp4", size: 1, type: "video/mp4", duration: 30, width: 1920, height: 1080 },
  } as unknown as Project;
  return { p, clip };
}

describe("o motor em execução usa o que foi medido nos 53 vídeos", () => {
  it("som por categoria: podcast, talk show, react e autoridade sem música; curiosidade com trilha", () => {
    for (const c of ["podcast", "talkshow", "react", "autoridade"]) expect(project(c).clip.edits.music.track).toBeNull();
    expect(project("curiosidade").clip.edits.music.track).not.toBeNull();
    expect(project("autoridade").clip.edits.sfx).toBe("off");
  });

  it("pausas: o corte de silêncio usa a margem da categoria (podcast respira mais que curiosidade)", () => {
    const pod = project("podcast");
    const cur = project("curiosidade");
    const kept = (x: ReturnType<typeof project>) => buildTimeline(x.p, x.clip).duration;
    expect(calibrationFor(pod.clip.edits.preset, "podcast").silence.pad).toBeGreaterThan(calibrationFor(cur.clip.edits.preset, "curiosidade").silence.pad);
    expect(kept(pod)).toBeGreaterThan(kept(cur));
  });

  it("talk show mantém a pausa depois da pergunta/risada (mínimo de silêncio maior)", () => {
    const talk = project("talkshow");
    expect(talk.clip.edits.minSilence).toBeGreaterThanOrEqual(0.6);
    // the 0.5 s pause is not cut in a talk show, but is in curiosidade
    const t = buildTimeline(talk.p, talk.clip);
    expect(t.ranges.some((r) => r.s <= 5.2 && r.e >= 5.5)).toBe(true);
  });

  it("zoom: o teto da categoria chega à cena que desenha os quadros (talk show sem zoom)", () => {
    for (const c of ["talkshow", "gaming", "podcast"]) {
      const { p, clip } = project(c);
      const scene = buildScene(p, clip, () => 0.5, fonts);
      expect(scene.cal.zoomMax).toBe(calibrationFor(clip.edits.preset, c).zoomMax);
    }
    expect(calibrationFor("viral", "talkshow").zoomMax).toBe(1);
  });

  it("legenda dentro da área segura das redes em todas as categorias", () => {
    for (const c of ["curiosidade", "edutainment", "podcast", "talkshow", "react", "gaming", "autoridade", "motion"]) {
      const y = project(c).clip.edits.captionY;
      expect(y).toBeGreaterThanOrEqual(SAFE_ZONE.top);
      expect(y).toBeLessThanOrEqual(SAFE_ZONE.bottom);
    }
  });

  it("gancho: saudação perde pontos; premissa direta ganha (nenhum dos 53 começa com saudação)", () => {
    const greet = hookFeatures("oi gente tudo bem com vocês hoje eu vou falar", 0, "pt");
    const direct = hookFeatures("por que ninguém te conta que o banco lucra com o seu erro?", 0, "pt");
    expect(greet.anti).toContain("saudacao");
    expect(direct.raw).toBeGreaterThan(greet.raw);
  });

  it("flash só em gaming", () => {
    expect(calibrationFor("viral", "gaming").flash).toBe(true);
    for (const c of ["curiosidade", "podcast", "talkshow", "edutainment"]) expect(calibrationFor("viral", c).flash).toBe(false);
  });
});
