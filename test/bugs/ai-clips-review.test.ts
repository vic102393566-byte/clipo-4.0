import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/session", () => ({ getSession: vi.fn(async () => ({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member", amr: "google" })), startSession: vi.fn() }));
vi.mock("@/lib/plan-guard", () => ({ trialGate: vi.fn(async () => null) }));
vi.mock("@/lib/rate-limit", () => ({ aiRateLimit: vi.fn(async () => null) }));
const sent: string[] = [];
vi.mock("@/lib/llm", () => ({
  textProvider: () => "teste",
  LLMError: class extends Error {},
  chatJSON: vi.fn(async ({ user }: { user: string }) => {
    sent.push(user);
    const ids = [...user.matchAll(/^\[(k\d+)\]/gm)].map((m) => m[1]);
    return { clips: ids.map((id) => ({ id, hook: 7, clarity: 8, value: 7, emotion: 6, title: "t", hookLine: "h", hookType: "historia", why: ["a", "b"], keep: true })) };
  }),
}));

import { POST } from "@/app/api/ai/clips/route";
import { condense } from "@/lib/clip-review";

// Regression: with "IA avalia cada corte" on, a 2–3 min clip reached the AI cut at 900 characters
// (~1 min of speech): the AI never saw the ending, marked it as not closing the idea (score ≤ 40),
// and the automatic count kept only the best three. Long clips now keep the beginning and the end.

const long = (n: number) => Array.from({ length: n }, (_, i) => `Frase número ${i + 1} do trecho longo sobre vendas.`).join(" ");

describe("revisão da IA em cortes longos", () => {
  beforeEach(() => void sent.splice(0));

  it("trecho curto chega inteiro; trecho longo chega com início e fim", () => {
    expect(condense("Uma frase curta.")).toBe("Uma frase curta.");
    const text = `${long(60)} E esse é o desfecho que fecha a ideia.`;
    const c = condense(text);
    expect(c.length).toBeLessThanOrEqual(910);
    expect(c.startsWith("Frase número 1 ")).toBe(true);
    expect(c).toContain("[…]");
    expect(c.endsWith("E esse é o desfecho que fecha a ideia.")).toBe(true);
  });

  it("a IA recebe o fim do corte longo e a instrução de não penalizar a parte omitida", async () => {
    const text = `${long(60)} E esse é o desfecho que fecha a ideia.`;
    const r = await POST(new Request("http://localhost/api/ai/clips", { method: "POST", body: JSON.stringify({ language: "pt", candidates: [{ id: "k0", text, duration: 150 }] }) }));
    expect(r.status).toBe(200);
    expect(sent.join("\n")).toContain("E esse é o desfecho que fecha a ideia.");
    expect(sent.join("\n")).toContain("(150 s)");
  });
});
