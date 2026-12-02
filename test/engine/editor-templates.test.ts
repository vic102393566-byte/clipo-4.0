import { describe, expect, it } from "vitest";
import { customStyle, overlayTimes } from "@/engine/compose";
import { styleById } from "@/engine/captions";
import { defaultEdits, migrateEdits } from "@/engine/presets";
import { applyTemplate, sanitizeTemplates, templateFromEdits } from "@/lib/templates";
import type { ProjectSettings } from "@/engine/types";

const settings = (extra: Partial<ProjectSettings> = {}): ProjectSettings => ({
  language: "auto",
  clipLength: "auto" as ProjectSettings["clipLength"],
  format: "9:16",
  captionStyle: "marca-texto",
  editPreset: "viral",
  faceTracking: true,
  removeSilence: true,
  removeFillers: true,
  removeRetakes: true,
  keywords: "",
  maxClips: 5,
  ...extra,
});

describe("CTA opcional e personalizável", () => {
  it("vídeos novos não ganham o “Siga para mais dicas” sozinhos", () => {
    expect(defaultEdits(settings(), "t").cta.enabled).toBe(false);
  });
  it("o CTA do kit de marca liga com o texto do criador", () => {
    const cta = defaultEdits(settings({ cta: "Comente EU QUERO" }), "t").cta;
    expect(cta).toMatchObject({ enabled: true, text: "Comente EU QUERO" });
  });
  it("projetos antigos mantêm o CTA que já tinham", () => {
    expect(migrateEdits({}).cta.enabled).toBe(true);
  });
  it("momento e duração do CTA escolhidos pelo criador", () => {
    const base = defaultEdits(settings(), "t");
    const auto = overlayTimes(20, base);
    expect(auto.ctaStart).toBeCloseTo(17.2, 5);
    expect(auto.ctaEnd).toBe(20);
    const custom = overlayTimes(20, { ...base, cta: { ...base.cta, start: 5, duration: 2 } });
    expect(custom).toMatchObject({ ctaStart: 5, ctaEnd: 7 });
    // never past the end
    expect(overlayTimes(20, { ...base, cta: { ...base.cta, start: 40, duration: 9 } }).ctaEnd).toBe(20);
  });
  it("tempo do gancho na tela", () => {
    expect(overlayTimes(20, { hookDuration: 5, cta: { enabled: false, text: "", style: "pill" } }).hookEnd).toBe(5);
    expect(overlayTimes(20).hookEnd).toBe(3.2);
  });
});

describe("fonte e cores da legenda", () => {
  it("o criador troca fonte e cores sem perder o resto do estilo", () => {
    const s = styleById("marca-texto");
    const c = customStyle(s, { font: "bebas", color: "#00ff00", activeColor: "#ff00ff", strokeColor: "#111111" });
    expect(c.font).toBe("bebas");
    expect(c.color).toBe("#00ff00");
    expect(c.active.color).toBe("#ff00ff");
    expect(c.active.kind).toBe(s.active.kind);
    expect(c.stroke?.color).toBe("#111111");
    expect(c.size).toBe(s.size);
  });
  it("sem personalização, o estilo fica igual", () => {
    const s = styleById("tomate");
    expect(customStyle(s, undefined)).toBe(s);
  });
});

describe("Salvar como modelo", () => {
  const edits = { ...defaultEdits(settings(), "Título do corte"), captionStyle: "tomate", captionX: 0.3, layout: "split" as const, smartFrame: false, cta: { enabled: true, text: "Link na bio", style: "card" as const, x: 0.4 }, music: { track: "lofi", url: "blob:xyz", volume: 0.3, duck: true } };

  it("guarda só a aparência — nunca título, cortes ou narração do corte", () => {
    const t = templateFromEdits({ ...edits, manualCuts: [{ s: 1, e: 2 }], voice: { id: "v" } } as never);
    expect(t).toMatchObject({ captionStyle: "tomate", captionX: 0.3, layout: "split", smartFrame: false, cta: { text: "Link na bio", x: 0.4 } });
    expect(t).not.toHaveProperty("hookTitle");
    expect(t).not.toHaveProperty("manualCuts");
    expect(t).not.toHaveProperty("voice");
    expect(t.music).toEqual({ track: "lofi", volume: 0.3, duck: true }); // a one-off upload is not carried over
  });

  it("aplicar o modelo preserva o conteúdo do corte", () => {
    const other = { ...defaultEdits(settings(), "Outro título"), manualCuts: [{ s: 3, e: 4 }] };
    const out = applyTemplate(other, templateFromEdits(edits));
    expect(out.hookTitle).toBe("Outro título");
    expect(out.manualCuts).toEqual([{ s: 3, e: 4 }]);
    expect(out.captionStyle).toBe("tomate");
    expect(out.cta.text).toBe("Link na bio");
  });

  it("modelo padrão vira a base de vídeos novos (via styleOverrides)", () => {
    const e = defaultEdits(settings({ styleOverrides: templateFromEdits(edits) }), "Novo");
    expect(e.cta).toMatchObject({ enabled: true, text: "Link na bio", style: "card" });
    expect(e.captionX).toBe(0.3);
    expect(e.hookTitle).toBe("Novo");
  });

  it("o servidor descarta chaves desconhecidas e entradas malformadas", () => {
    const list = sanitizeTemplates([
      { id: "tpl-1", name: "  Meu  ", edits: { captionStyle: "tomate", evil: "<script>" }, createdAt: "2026-12-01" },
      { id: "../x", name: "ruim", edits: {} },
      { id: "tpl-2", name: "", edits: {} },
      "lixo",
    ]);
    expect(list).toHaveLength(1);
    expect(list![0].name).toBe("Meu");
    expect(list![0].edits).toEqual({ captionStyle: "tomate" });
    expect(sanitizeTemplates("x")).toBeNull();
  });
});
