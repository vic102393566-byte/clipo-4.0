import { describe, expect, it } from "vitest";
import { ContentBoxCollector } from "@/engine/contentBox";

describe("bordas do original", () => {
  const N = 64;
  /** a frame: detailed picture in rows [a, b), the rest filled by `fill(y, x)` */
  function frame(a: number, b: number, fill: (y: number, x: number) => number, seed: number) {
    const g = new Float32Array(N * N);
    for (let y = 0; y < N; y++)
      for (let x = 0; x < N; x++) g[y * N + x] = y >= a && y < b ? 40 + (((x * 37 + y * 91 + seed * 13) % 17) * 11) : fill(y, x);
    return g;
  }
  it("faixas pretas em cima e embaixo", () => {
    const c = new ContentBoxCollector();
    for (let s = 0; s < 8; s++) c.add(frame(16, 48, () => 2, s));
    const box = c.result()!;
    expect(box.kind).toBe("bars");
    expect(box.y).toBeGreaterThan(0.24);
    expect(box.y + box.h).toBeLessThan(0.76);
    expect(box.x).toBe(0);
    expect(box.w).toBe(1);
  });
  it("vídeo horizontal sobre fundo desfocado em quadro vertical", () => {
    const c = new ContentBoxCollector();
    for (let s = 0; s < 8; s++) c.add(frame(20, 44, (y) => 90 + y * 0.4, s)); // smooth gradient = blurred fill
    const box = c.result()!;
    expect(box.kind).toBe("blur");
    expect(box.y).toBeGreaterThan(0.3);
    expect(box.h).toBeLessThan(0.4);
  });
  it("quadro cheio, céu liso só em cima: não corta nada", () => {
    const c = new ContentBoxCollector();
    for (let s = 0; s < 8; s++) c.add(frame(12, 64, () => 150, s));
    expect(c.result()).toBeNull();
  });
});
