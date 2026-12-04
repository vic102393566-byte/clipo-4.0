import { describe, expect, it } from "vitest";
import { layoutCaption } from "@/engine/captions";

// monospace stand-in for the canvas: each character is 0.6 × font size wide
const measure = (label: string, size: number) => label.length * size * 0.6;
const space = (size: number) => size * 0.3;
const items = (text: string) => text.split(" ").map((label) => ({ label }));

describe("legenda: duas linhas no máximo, palavra longa reduz a fonte", () => {
  it("bloco curto fica do tamanho do estilo", () => {
    const r = layoutCaption(items("ISSO MUDA TUDO"), measure, 100, 900, space);
    expect(r.size).toBe(100);
    expect(r.lines).toHaveLength(1);
  });

  it("palavra maior que a linha reduz a fonte em vez de vazar", () => {
    const r = layoutCaption(items("EXTRAORDINARIAMENTE"), measure, 100, 900, space);
    expect(r.size).toBeLessThan(100);
    expect(measure("EXTRAORDINARIAMENTE", r.size)).toBeLessThanOrEqual(900 + 1e-6);
  });

  it("bloco que pediria 3 linhas cabe em 2 com fonte menor", () => {
    const r = layoutCaption(items("O BANCO COBRA UMA TAXA ESCONDIDA TODO MÊS"), measure, 100, 900, space);
    expect(r.lines.length).toBeLessThanOrEqual(2);
    expect(r.size).toBeGreaterThanOrEqual(62);
  });

  it("nunca encolhe abaixo do mínimo legível", () => {
    const r = layoutCaption(items("UMA FRASE MUITO MAS MUITO MAS MUITO LONGA DEMAIS PARA CABER EM DUAS LINHAS DE LEGENDA"), measure, 100, 900, space);
    expect(r.size).toBeGreaterThanOrEqual(62 - 1e-9);
  });
});
