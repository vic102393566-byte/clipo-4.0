import { describe, expect, it } from "vitest";
import { outputAt, resumeAt, SEEK_SLACK, step } from "@/engine/playback";
import type { Timeline } from "@/engine/timing";
import type { Range } from "@/engine/types";

// Same mapping as buildTimeline, from explicit kept ranges.
function timeline(ranges: Range[]): Timeline {
  const starts: number[] = [];
  let acc = 0;
  for (const k of ranges) {
    starts.push(acc);
    acc += k.e - k.s;
  }
  return {
    ranges,
    starts,
    duration: acc,
    toSource: (t) => {
      let i = ranges.length - 1;
      while (i > 0 && starts[i] > t) i--;
      return ranges[i].s + (t - starts[i]);
    },
    toOutput: (t) => {
      for (let i = 0; i < ranges.length; i++) if (t >= ranges[i].s && t <= ranges[i].e) return starts[i] + (t - ranges[i].s);
      return null;
    },
    nextKept: (t) => ranges.find((k) => k.s > t)?.s ?? null,
  };
}

// 10–14 s kept, 14–15.2 cut (silence), 15.2–18 kept, 18–18.5 cut (filler), 18.5–22 kept
const tl = timeline([
  { s: 10, e: 14 },
  { s: 15.2, e: 18 },
  { s: 18.5, e: 22 },
]);

/** Simulates the player loop: a browser that lands each seek `landing` seconds early. */
function playThrough(landing: number, fps = 30) {
  let t = 10;
  let seeks = 0;
  const shown: number[] = [];
  for (let frame = 0; frame < 2000; frame++) {
    const s = step(tl, t);
    if (s.kind === "end") return { ended: true, seeks, shown };
    if (s.kind === "seek") {
      seeks++;
      if (seeks > 10) return { ended: false, seeks, shown }; // stuck asking for the same jump
      t = s.to - landing;
      continue;
    }
    shown.push(s.out);
    t += 1 / fps;
  }
  return { ended: false, seeks, shown };
}

describe("reprodução da linha do tempo editada", () => {
  it("passa por todos os cortes secos até o fim, mesmo quando o navegador cai um quadro antes do alvo", () => {
    for (const landing of [0, 0.001, 0.02, 1 / 30, SEEK_SLACK - 0.001]) {
      const r = playThrough(landing);
      expect(r.ended, `pouso ${landing}`).toBe(true);
      expect(r.seeks).toBe(2);
      // the output clock only moves forward and reaches the end of the edited clip
      expect(r.shown.every((v, i) => i === 0 || v >= r.shown[i - 1])).toBe(true);
      expect(r.shown.at(-1)!).toBeGreaterThan(tl.duration - 0.1);
    }
  });

  it("um pouso logo antes do trecho mantido conta como o início dele", () => {
    expect(outputAt(tl, 15.2 - 0.03)).toBe(4);
    expect(outputAt(tl, 15.2 - 0.5)).toBeNull();
    expect(step(tl, 14.5)).toEqual({ kind: "seek", to: 15.2 });
  });

  it("Play depois de pausar continua de onde parou, não do começo", () => {
    expect(resumeAt(tl, 16)).toBe(16);
    expect(resumeAt(tl, 14.6)).toBe(15.2); // pausado dentro de um corte: segue para o próximo trecho
    expect(resumeAt(tl, 15.2 - 0.02)).toBe(15.2 - 0.02);
  });

  it("só recomeça do início quando o corte chegou ao fim", () => {
    expect(resumeAt(tl, 22)).toBe(10);
    expect(resumeAt(tl, 30)).toBe(10);
    expect(step(tl, 21.9999)).toEqual({ kind: "end" });
  });
});
