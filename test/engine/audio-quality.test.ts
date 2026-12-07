import { describe, expect, it } from "vitest";
import { compress, finishMix, limit, measureLufs, placePacket, prepareSpeech, samplePeak } from "@/engine/audioChain";
import { backgroundOf, hasBackgroundBed } from "@/engine/analysis";

const rate = 48000;
const sine = (f: number, amp: number, sec: number, phase = 0) => Float32Array.from({ length: Math.round(rate * sec) }, (_, i) => amp * Math.sin((2 * Math.PI * f * i) / rate + phase));

/** Distortion against the input after the best linear gain: residual-to-signal in dB (higher = cleaner). */
function fidelity(out: Float32Array, ref: Float32Array) {
  let xy = 0, xx = 0;
  for (let i = 0; i < ref.length; i++) {
    xy += out[i] * ref[i];
    xx += ref[i] * ref[i];
  }
  const g = xy / xx;
  let e = 0, s = 0;
  for (let i = 0; i < ref.length; i++) {
    e += (out[i] - g * ref[i]) ** 2;
    s += (g * ref[i]) ** 2;
  }
  return 10 * Math.log10(s / Math.max(1e-20, e));
}

describe("áudio fiel ao original", () => {
  it("modo Original não muda nenhuma amostra quando não há pico acima de -1 dBFS", () => {
    const L = sine(220, 0.5, 2);
    const R = sine(330, 0.4, 2);
    const l0 = L.slice(), r0 = R.slice();
    prepareSpeech(L, R, rate, "original");
    finishMix(L, R, rate, "original");
    expect(L).toEqual(l0);
    expect(R).toEqual(r0);
  });

  it("modo Equilibrado só muda o volume: forma de onda e graves intactos", () => {
    // voz grave + baixo de música a 50 Hz, já masterizados
    const L = sine(50, 0.25, 4).map((v, i) => v + 0.2 * Math.sin((2 * Math.PI * 180 * i) / rate));
    const R = L.slice();
    const ref = L.slice();
    prepareSpeech(L, R, rate, "equilibrado");
    const r = finishMix(L, R, rate, "equilibrado");
    expect(r.limited).toBe(0);
    expect(fidelity(L, ref)).toBeGreaterThan(80); // pure gain: nothing else changed
  });

  it("o limitador não distorce: ganho constante ao longo dos ciclos da onda (sem efeito metálico)", () => {
    // 100 Hz tone 6 dB over the ceiling for 1 s: a gain that wobbles each cycle would create harmonics
    const L = sine(100, 1.0, 1.5);
    const R = L.slice();
    const ref = L.slice();
    limit(L, R, rate, -6);
    expect(samplePeak(L, R)).toBeLessThanOrEqual(Math.pow(10, -6 / 20) + 1e-6);
    // steady part (after the attack settles): almost pure scaled sine
    expect(fidelity(L.slice(rate * 0.3, rate * 1.2), ref.slice(rate * 0.3, rate * 1.2))).toBeGreaterThan(40);
  });

  it("o nivelador da voz segue a fala, não a forma de onda", () => {
    const L = sine(150, 0.6, 2);
    const R = L.slice();
    const ref = L.slice();
    compress(L, R, rate, { threshold: -20, ratio: 3 });
    expect(fidelity(L.slice(rate, rate * 2), ref.slice(rate, rate * 2))).toBeGreaterThan(35);
    expect(measureLufs(L, R, rate)).toBeLessThan(measureLufs(ref, ref, rate));
  });
});

describe("sincronia e emenda das amostras", () => {
  it("pacotes seguidos encaixam sem buraco nem sobreposição, mesmo com tempos quebrados", () => {
    const srcRate = 44100;
    const total = srcRate * 2;
    const out = { L: new Float32Array(total), R: new Float32Array(total) };
    const range = { s: 12.3456789, e: 12.3456789 + 2 };
    // AAC packets of 1024 frames from a time that is not on the grid
    let t = 12.0;
    let k = 0;
    while (t < range.e + 0.1) {
      const a = Float32Array.from({ length: 1024 }, (_, f) => 1 + ((k * 1024 + f) % 7)); // never zero
      placePacket(out, a, a, t, srcRate, range, 0);
      k++;
      t = 12.0 + (k * 1024) / srcRate;
    }
    const zeros = out.L.reduce((n, v, i) => n + (v === 0 && i < total - 2 ? 1 : 0), 0);
    expect(zeros).toBe(0);
    // sample-exact: output i is source sample round((range.s - 12) * rate) + i
    const first = -Math.round((12.0 - range.s) * srcRate);
    expect(out.L[0]).toBe(1 + (first % 7));
    expect(out.L[total - 3]).toBe(1 + ((first + total - 3) % 7));
  });
});

describe("música automática", () => {
  const words = (from: number, to: number, gap: number) => {
    const w: { s: number; e: number }[] = [];
    for (let t = from; t < to; t += 0.4 + gap) w.push({ s: t, e: t + 0.4 });
    return w;
  };
  it("original com trilha ou plateia entre as falas: não soma outra música", () => {
    const energy = Array.from({ length: 300 }, (_, i) => (i % 20 < 12 ? -14 : -22)); // speech, then loud gaps
    const w = [];
    for (let i = 0; i < 300; i += 20) w.push({ s: i * 0.1, e: (i + 12) * 0.1 - 0.3 });
    expect(hasBackgroundBed(energy, w)).toBe(true);
  });
  it("voz limpa com pausas silenciosas: a música automática continua disponível", () => {
    const energy = Array.from({ length: 300 }, (_, i) => (i % 20 < 12 ? -16 : -62));
    const w = [];
    for (let i = 0; i < 300; i += 20) w.push({ s: i * 0.1, e: (i + 12) * 0.1 - 0.3 });
    expect(hasBackgroundBed(energy, w)).toBe(false);
    expect(hasBackgroundBed([], words(0, 10, 0.2))).toBe(false);
    expect(backgroundOf(energy, w)).toBe("clean");
  });
  it("fala contínua, sem pausas para medir: na dúvida, sem música automática", () => {
    const energy = Array.from({ length: 300 }, () => -18);
    const w = Array.from({ length: 75 }, (_, i) => ({ s: i * 0.4, e: i * 0.4 + 0.38 }));
    expect(backgroundOf(energy, w)).toBe("unknown");
  });
});
