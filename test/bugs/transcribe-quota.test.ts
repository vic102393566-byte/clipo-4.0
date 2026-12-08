import { afterEach, describe, expect, it, vi } from "vitest";
import { transcribe, TranscriptionUnavailable } from "@/engine/transcribe";

afterEach(() => vi.restoreAllMocks());

describe("cota gratuita de transcrição esgotada", () => {
  it("depois das novas tentativas, passa para a transcrição no aparelho (não falha o projeto)", async () => {
    vi.useFakeTimers();
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify({ error: "rate" }), { status: 429 }));
    const p = transcribe(new Float32Array(16000 * 20), [], 20, "pt").catch((e) => e);
    await vi.runAllTimersAsync();
    const err = await p;
    vi.useRealTimers();
    expect(err).toBeInstanceOf(TranscriptionUnavailable);
    expect(vi.mocked(fetch).mock.calls.length).toBe(5); // 1 + 4 retries, then the device fallback
  });
});
