import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));

import { db } from "@/lib/db";
import { setMemberStatus } from "@/lib/members";
import { GB, idleTrialStorage } from "@/lib/storage";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-20T12:00:00Z");
const obj = (uid: string, key: string, size: number) => db.put("r2-objects", key, { key, uid, size, kind: "exports", type: "video/mp4", createdAt: "2026-12-01T00:00:00Z" });

async function member(email: string, status: "trial" | "active", accessUntil?: number) {
  const m = await setMemberStatus(email, status, "test", { plan: status === "trial" ? "Teste grátis" : "Criador" });
  if (accessUntil) await db.put("members", m.email, { ...m, accessUntil: new Date(accessUntil).toISOString() });
}

beforeEach(() => (db as unknown as { reset(): void }).reset());

describe("R2: espaço de testes grátis encerrados (só leitura)", () => {
  it("conta apenas testes encerrados há mais de 7 dias, sem assinatura; nada é apagado", async () => {
    await member("velho@x.com", "trial", NOW - 10 * DAY);
    await member("recente@x.com", "trial", NOW - 2 * DAY);
    await member("ativo@x.com", "trial", NOW + DAY);
    await member("assinante@x.com", "active");
    await obj("velho@x.com", "a", 2 * GB);
    await obj("velho@x.com", "b", 1 * GB);
    await obj("recente@x.com", "c", GB);
    await obj("ativo@x.com", "d", GB);
    await obj("assinante@x.com", "e", GB);
    expect(await idleTrialStorage(NOW)).toEqual({ members: 1, bytes: 3 * GB });
    expect(await db.list("r2-objects", 100)).toHaveLength(5);
  });
});
