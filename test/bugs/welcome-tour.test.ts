import { describe, expect, it } from "vitest";
import { TOUR_STEPS } from "@/components/shell/WelcomeTour";
import { NETWORK_ORDER, networkStatus } from "@/lib/network-status";
import { planById } from "@/lib/plans";

// The tour only promises what exists; these checks fail if a limit or an integration state changes.
const TRIAL_HOURS = 24;
const TRIAL_VIDEO_HOURS = 2;

describe("tutorial de boas-vindas", () => {
  const text = TOUR_STEPS.map((s) => [s.title, s.body, ...s.points].join(" ")).join("\n");

  it("ensina os 8 temas pedidos, nesta ordem", () => {
    expect(TOUR_STEPS.map((s) => s.title)).toEqual([
      "Crie um projeto e envie seu vídeo",
      "Gere cortes inteligentes",
      "Escolha legendas e estilo de edição",
      "Exporte o vídeo",
      "Conecte suas redes",
      "Publique e agende",
      "Laboratório de ganchos",
      "Teste grátis de 24 horas",
    ]);
  });

  it("os limites do teste grátis batem com o código", async () => {
    const { TRIAL_MS, TRIAL_SECONDS } = await import("@/lib/trial");
    expect(TRIAL_MS / 3_600_000).toBe(TRIAL_HOURS);
    expect(TRIAL_SECONDS / 3600).toBe(TRIAL_VIDEO_HOURS);
    expect(text).toContain(`${TRIAL_VIDEO_HOURS} horas de vídeo`);
    const criador = planById("criador");
    expect(text).toContain(`${criador.accounts} rede social conectada`);
    expect(text).toContain(criador.resolution);
  });

  it("o estado das redes no tutorial é o mesmo da página Conexões", () => {
    const st = (p: string) => networkStatus(p, { direct: true, admin: false }).stage;
    expect(st("youtube")).toBe("tested");
    expect(text).toMatch(/YouTube: publicação testada/);
    expect([st("instagram"), st("facebook")]).toEqual(["beta", "beta"]);
    expect(text).toMatch(/Instagram .* Facebook .* em Beta/);
    expect(st("tiktok")).toBe("review");
    expect(text).toMatch(/TikTok aguarda a aprovação/);
    expect(st("twitter")).toBe("soon");
    // Threads and Pinterest: built, but members cannot connect until the network approves Clipo's app,
    // so "chegam em breve" stays true for them (only the administrator tests the integration)
    for (const p of ["threads", "pinterest"]) {
      expect(networkStatus(p, { direct: false, admin: false }).stage).toBe("soon");
      expect(networkStatus(p, { direct: true, admin: false })).toMatchObject({ stage: "review", connectable: false });
    }
    expect(text).toMatch(/Threads e Pinterest chegam em breve/);
    expect(st("kwai")).toBe("unavailable");
    expect(NETWORK_ORDER).toHaveLength(9);
  });
});
