import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));

import { db } from "@/lib/db";
import { CODE_TTL_MS, issueLoginCode, MAX_ATTEMPTS, MAX_SENDS_PER_HOUR, RESEND_GAP_MS, verifyLoginCode } from "@/lib/otp";

const mem = db as unknown as { reset(): void; dump(): Record<string, Record<string, unknown>> };

async function issue(email = "ana@x.com", now = 0) {
  const r = await issueLoginCode(email, now);
  if (!r.ok) throw new Error(r.reason);
  return r.code;
}

beforeEach(() => mem.reset());

describe("códigos de acesso por e-mail", () => {
  it("gera 6 dígitos e guarda só o hash", async () => {
    const code = await issue();
    expect(code).toMatch(/^\d{6}$/);
    expect(JSON.stringify(mem.dump())).not.toContain(code);
  });

  it("aceita o código certo uma única vez", async () => {
    const code = await issue();
    expect(await verifyLoginCode("ANA@x.com ", code, 1)).toEqual({ ok: true });
    expect((await verifyLoginCode("ana@x.com", code, 2)).ok).toBe(false);
  });

  it("não aceita o código de outro e-mail", async () => {
    const code = await issue("ana@x.com");
    await issue("bia@x.com");
    expect((await verifyLoginCode("bia@x.com", code, 1)).ok).toBe(false);
  });

  it("expira depois do prazo", async () => {
    const code = await issue();
    expect(await verifyLoginCode("ana@x.com", code, CODE_TTL_MS + 1)).toEqual({ ok: false, reason: "expired" });
  });

  it(`bloqueia depois de ${MAX_ATTEMPTS} tentativas erradas, mesmo que a próxima esteja certa`, async () => {
    const code = await issue();
    const wrong = code === "000000" ? "111111" : "000000";
    for (let i = 1; i < MAX_ATTEMPTS; i++) expect(await verifyLoginCode("ana@x.com", wrong, i)).toMatchObject({ ok: false, reason: "wrong" });
    expect(await verifyLoginCode("ana@x.com", wrong, 10)).toEqual({ ok: false, reason: "locked" });
    expect(await verifyLoginCode("ana@x.com", code, 11)).toEqual({ ok: false, reason: "locked" });
  });

  it("recusa verificar sem código emitido", async () => {
    expect(await verifyLoginCode("ana@x.com", "123456")).toEqual({ ok: false, reason: "missing" });
  });

  it("limita reenvios: intervalo mínimo e máximo por hora", async () => {
    await issue("ana@x.com", 0);
    expect(await issueLoginCode("ana@x.com", RESEND_GAP_MS - 1)).toMatchObject({ ok: false, reason: "too_soon" });
    let t = 0;
    for (let i = 1; i < MAX_SENDS_PER_HOUR; i++) {
      t += RESEND_GAP_MS;
      await issue("ana@x.com", t);
    }
    expect(await issueLoginCode("ana@x.com", t + RESEND_GAP_MS)).toMatchObject({ ok: false, reason: "too_many" });
    expect((await issueLoginCode("ana@x.com", 3_600_001)).ok).toBe(true);
  });

  it("um código novo invalida o anterior", async () => {
    const first = await issue("ana@x.com", 0);
    const second = await issue("ana@x.com", RESEND_GAP_MS);
    if (first !== second) expect((await verifyLoginCode("ana@x.com", first, RESEND_GAP_MS + 1)).ok).toBe(false);
    expect((await verifyLoginCode("ana@x.com", second, RESEND_GAP_MS + 2)).ok).toBe(true);
  });
});
