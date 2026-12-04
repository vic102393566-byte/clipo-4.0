import { describe, expect, it } from "vitest";
import { blend, CALIBRATION, CATEGORIES, CATEGORY_CAPTION_STYLE, MEASURED, SAFE_ZONE, weight } from "@/engine/calibration";
import { styleById } from "@/engine/captions";
import { defaultEdits, seedFrom } from "@/engine/presets";
import type { ProjectSettings } from "@/engine/types";

const settings = (over: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "auto", clipLength: "auto", format: "9:16", captionStyle: "marca-texto", editPreset: "viral", faceTracking: true,
  removeSilence: true, removeFillers: false, removeRetakes: false, keywords: "", maxClips: 5, ...over,
});

describe("calibração por categoria: medições como referência, não regra", () => {
  it("o peso da medição cresce com a amostra e com a confiança", () => {
    expect(weight(10, 1)).toBeGreaterThan(weight(2, 1));
    expect(weight(6, 0.4)).toBeLessThan(weight(6, 1));
    // the blend always stays between the prior and the measurement
    const b = blend(0.72, 0.6, 6, 0.75);
    expect(b).toBeLessThan(0.72);
    expect(b).toBeGreaterThan(0.6);
    expect(blend(1, null, 10, 1)).toBe(1);
  });

  it("as 8 categorias existem, com evidência registrada", () => {
    expect(CATEGORIES).toHaveLength(8);
    for (const c of CATEGORIES) {
      expect(CALIBRATION[c].evidence.videos).toBe(MEASURED[c].n);
      expect(styleById(CATEGORY_CAPTION_STYLE[c]).id).toBe(CATEGORY_CAPTION_STYLE[c]);
    }
    expect(CALIBRATION.gaming.evidence.level).toBe("baixa");
    expect(CALIBRATION.curiosidade.evidence.level).toBe("boa");
  });

  it("amostra pequena move pouco; amostra grande move mais", () => {
    // gaming (2 videos) measured 128 s vs prior 100 s; curiosity (10) measured 51.5 s vs 40 s
    const gamingShift = (CALIBRATION.gaming.length.ideal - 100) / (128.1 - 100);
    const curioShift = (CALIBRATION.curiosidade.length.ideal - 40) / (51.5 - 40);
    expect(gamingShift).toBeLessThan(curioShift);
  });

  it("podcast deixa de ser 'calmo': planos de ~2 s e punch-in leve (medido em 6 vídeos)", () => {
    const pod = CALIBRATION.podcast;
    expect(pod.pace).toBe("dinamico");
    expect(pod.rhythm.shotMedian).toBeLessThan(3);
    expect(pod.punch.every).toBeGreaterThan(0);
    expect(pod.punch.scale).toBeGreaterThan(1.1);
    expect(pod.punch.scale).toBeLessThanOrEqual(pod.zoomMax);
  });

  it("legenda sempre dentro da área segura das redes", () => {
    for (const c of CATEGORIES) {
      expect(CALIBRATION[c].captionY).toBeGreaterThanOrEqual(SAFE_ZONE.top);
      expect(CALIBRATION[c].captionY).toBeLessThanOrEqual(SAFE_ZONE.bottom);
    }
  });

  it("talk show mantém pausas depois de perguntas; react prefere tela dividida e mantém a reação no fim", () => {
    expect(CALIBRATION.talkshow.silence.protectAfterQuestion).toBeGreaterThanOrEqual(1);
    expect(CALIBRATION.talkshow.captionLook).toBe("destaque");
    expect(CALIBRATION.curiosidade.captionLook).toBe("caixa");
    expect(CALIBRATION.react.preferSplit).toBe(true);
    expect(CALIBRATION.react.tail).toBeGreaterThan(1);
    expect(CALIBRATION.curiosidade.tail).toBeLessThan(0.5);
  });

  it("efeitos só onde a categoria usa: flash apenas em gaming", () => {
    expect(CATEGORIES.filter((c) => CALIBRATION[c].flash)).toEqual(["gaming"]);
  });

  it("edição padrão é determinística e herda o ritmo da categoria", () => {
    const a = defaultEdits(settings({ category: "podcast" }), "Mesmo título");
    const b = defaultEdits(settings({ category: "podcast" }), "Mesmo título");
    expect(a.seed).toBe(b.seed);
    expect(a.seed).toBe(seedFrom("Mesmo título"));
    expect(a.pace).toBe(CALIBRATION.podcast.pace);
    expect(defaultEdits(settings({ category: "autoridade" }), "t").pace).toBe("calmo");
  });
});
