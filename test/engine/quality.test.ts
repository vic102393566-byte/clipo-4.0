import { describe, expect, it } from "vitest";
import { allowedQualities, clampQuality, defaultQuality, estimateMb, nativeLong, networkWarnings, outputFps, outputSize, planMaxQuality, qualityNote, videoBitrate, networkIssues } from "@/engine/quality";

describe("resoluções por plano", () => {
  it("Criador até 1080p, Pro até 1440p, Agência até 4K, administrador tudo", () => {
    expect(allowedQualities(planMaxQuality("criador"))).toEqual(["720", "1080"]);
    expect(allowedQualities(planMaxQuality("pro"))).toEqual(["720", "1080", "1440"]);
    expect(allowedQualities(planMaxQuality("agencia"))).toEqual(["720", "1080", "1440", "2160"]);
    expect(planMaxQuality("criador", true)).toBe("2160");
    expect(planMaxQuality(undefined)).toBe("1080");
  });
  it("uma escolha acima do plano cai para o máximo do plano; menores continuam permitidas", () => {
    expect(clampQuality("2160", "1080")).toBe("1080");
    expect(clampQuality("720", "2160")).toBe("720");
  });
  it("dimensões verticais 9:16 de cada resolução", () => {
    expect(outputSize("9:16", 1920)).toEqual({ width: 1080, height: 1920 });
    expect(outputSize("9:16", 2560)).toEqual({ width: 1440, height: 2560 });
    expect(outputSize("9:16", 3840)).toEqual({ width: 2160, height: 3840 });
    expect(outputSize("16:9", 3840)).toEqual({ width: 3840, height: 2160 });
  });
});

describe("sem fingir resolução", () => {
  it("1080p horizontal cortado em 9:16 tem 1080 linhas reais: 4K seria ampliação 3,6×", () => {
    const n = nativeLong({ width: 1920, height: 1080 }, "9:16");
    expect(n).toBe(1080);
    expect(qualityNote("2160", n)).toMatch(/ampliado 3\.6×/);
    expect(qualityNote("1080", nativeLong({ width: 1080, height: 1920 }, "9:16"))).toMatch(/nativo/);
  });
  it("padrão: o maior que o plano permite sem ampliar, nunca abaixo de 1080p", () => {
    expect(defaultQuality("2160", nativeLong({ width: 2160, height: 3840 }, "9:16"))).toBe("2160");
    expect(defaultQuality("2160", nativeLong({ width: 3840, height: 2160 }, "9:16"))).toBe("1080"); // 4K horizontal → 2160 real lines tall: 1440p would already enlarge 1.2×
    expect(defaultQuality("1440", nativeLong({ width: 1920, height: 1080 }, "9:16"))).toBe("1080");
  });
  it("as bordas detectadas reduzem os pixels reais considerados", () => {
    expect(nativeLong({ width: 1080, height: 1920 }, "9:16", { w: 1, h: 0.32 })).toBeLessThan(700);
  });
});

describe("codificação", () => {
  it("taxa de bits acima do recomendado para upload e teto do Instagram respeitado em 1440p60", () => {
    expect(videoBitrate("1080", 30)).toBe(12e6);
    expect(videoBitrate("1080", 60)).toBe(18e6);
    expect(videoBitrate("1440", 60)).toBeLessThanOrEqual(25e6);
    expect(videoBitrate("2160", 30)).toBe(40e6);
  });
  it("mantém a taxa de quadros do original (até 60)", () => {
    expect(outputFps(59.94)).toBe(59.94);
    expect(outputFps(60.02)).toBe(60);
    expect(outputFps(23.98)).toBe(23.976);
    expect(outputFps(25)).toBe(25);
    expect(outputFps(120)).toBe(60);
    expect(outputFps(undefined)).toBe(30);
  });
  it("avisa quando a rede não aceita a largura do arquivo", () => {
    expect(networkWarnings("2160", "9:16", ["instagram", "tiktok", "youtube"])).toEqual(["instagram"]);
    expect(networkWarnings("1080", "9:16", ["instagram", "facebook"])).toEqual([]);
    expect(estimateMb("1080", 30, 60)).toBeGreaterThan(80);
  });
});

describe("limite de tamanho das redes", () => {
  it("4K a 60 fps em 47 s passa de 300 MB: Instagram avisa; TikTok aceita", () => {
    expect(networkIssues("1440", "9:16", ["instagram", "tiktok"], 350)).toEqual([{ platform: "instagram", why: "size" }]);
    expect(networkIssues("2160", "9:16", ["instagram"], 350)).toEqual([{ platform: "instagram", why: "width" }]);
    expect(networkIssues("1080", "9:16", ["instagram", "tiktok"], 120)).toEqual([]);
  });
});
