import { afterEach, describe, expect, it, vi } from "vitest";
import { GPU_STALL_MS, transcribeLocally } from "@/engine/localTranscribe";

// a fake worker: the GPU run says "ready" on webgpu and then never answers
function fakeWorkers() {
  const sent: { device?: string }[] = [];
  const make = () => {
    const w = {
      onmessage: null as ((e: MessageEvent) => void) | null,
      onerror: null,
      terminated: false,
      terminate() {
        w.terminated = true;
      },
      postMessage(msg: { device?: string }) {
        sent.push(msg);
        const reply = (data: unknown) => setTimeout(() => !w.terminated && w.onmessage?.({ data } as MessageEvent), 10);
        if (msg.device === "wasm") {
          reply({ type: "ready", device: "wasm" });
          setTimeout(() => !w.terminated && w.onmessage?.({ data: { type: "done", words: [{ w: "oi", s: 0, e: 0.3 }], language: "pt" } } as MessageEvent), 20);
        } else reply({ type: "ready", device: "webgpu" });
      },
    };
    return w as unknown as Worker;
  };
  return { make, sent };
}

afterEach(() => vi.useRealTimers());

describe("transcrição no aparelho", () => {
  it("GPU travada: refaz no modo compatível em vez de ficar parada", async () => {
    vi.useFakeTimers();
    const { make, sent } = fakeWorkers();
    const p = transcribeLocally(new Float32Array(16000), "auto", () => {}, make);
    await vi.advanceTimersByTimeAsync(50);
    expect(sent).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(GPU_STALL_MS + 100);
    expect(sent[1].device).toBe("wasm");
    await expect(p).resolves.toEqual({ words: [{ w: "oi", s: 0, e: 0.1 }], language: "pt" });
  });
});

describe("transcrição no aparelho: GPU travada antes de ficar pronta", () => {
  it("se o modelo nunca termina de carregar na GPU, também refaz no modo compatível", async () => {
    vi.useFakeTimers();
    const sent: { device?: string }[] = [];
    const make = () => {
      const w = {
        onmessage: null as ((e: MessageEvent) => void) | null,
        onerror: null,
        terminate() {},
        postMessage(msg: { device?: string }) {
          sent.push(msg);
          if (msg.device === "wasm") setTimeout(() => w.onmessage?.({ data: { type: "done", words: [], language: "en" } } as MessageEvent), 10);
        },
      };
      return w as unknown as Worker;
    };
    const p = transcribeLocally(new Float32Array(16000), "auto", () => {}, make);
    await vi.advanceTimersByTimeAsync(GPU_STALL_MS + 100);
    expect(sent.map((m) => m.device)).toEqual([undefined, "wasm"]);
    await expect(p).resolves.toEqual({ words: [], language: "en" });
  });
});

describe("sincronia das palavras do transcritor no aparelho", () => {
  it("adianta 0,2 s (atraso medido: 0,15–0,45 s), sem tempo negativo e sem palavra de duração zero", async () => {
    const { alignLocalWords } = await import("@/engine/localTranscribe");
    expect(alignLocalWords([{ w: "a", s: 0.1, e: 0.2 }, { w: "b", s: 1.5, e: 1.9 }])).toEqual([
      { w: "a", s: 0, e: 0.05 },
      { w: "b", s: 1.3, e: 1.7 },
    ]);
  });
});
