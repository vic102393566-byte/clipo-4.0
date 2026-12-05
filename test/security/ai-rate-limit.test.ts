import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));

import { aiRateLimit } from "@/lib/rate-limit";

describe("limite por hora nas rotas de IA", () => {
  it("a narração (créditos pagos) para depois de 30 pedidos na hora", async () => {
    const ana = { uid: "ana@x.com", role: "member" };
    for (let i = 0; i < 30; i++) expect(await aiRateLimit(ana, "voice")).toBeNull();
    const r = await aiRateLimit(ana, "voice");
    expect(r?.status).toBe(429);
    // outro usuário e outra rota não são afetados
    expect(await aiRateLimit({ uid: "bia@x.com", role: "member" }, "voice")).toBeNull();
    expect(await aiRateLimit(ana, "copy")).toBeNull();
  });
});
