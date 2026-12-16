import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));

import { POST } from "@/app/api/webhooks/cakto/route";
import type { WebhookLog } from "@/app/api/webhooks/cakto/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { normalizeSecret, secretFingerprint } from "@/lib/cakto";
import { getMember } from "@/lib/members";

// Shape of a real Cakto event: the webhook's "chave secreta" travels in the body, top-level "secret".
// fake value with the same shape (36 characters, UUID) as the key Cakto generates
const KEY = "00000000-test-4000-8000-0000c1a90000";
const event = (secret: string, email = "cliente@gmail.com") => ({
  secret,
  event: "purchase_approved",
  data: { id: "ord_1", customer: { email, name: "Cliente" }, product: { name: "Clipo Criador" }, offer: { id: "eceuouf" } },
});
const send = (body: unknown) => POST(new Request("https://clipo-4-0.vercel.app/api/webhooks/cakto", { method: "POST", body: JSON.stringify(body) }));
const lastLog = async () => (await db.list<WebhookLog>("webhooks", 5))[0];

beforeEach(() => (db as unknown as { reset(): void }).reset());

describe("chave secreta da Cakto", () => {
  it.each([
    ["quebra de linha no fim", `${KEY}\n`],
    ["espaços em volta", `  ${KEY}  `],
    ["aspas coladas junto", `"${KEY}"`],
    ["CRLF do Windows", `${KEY}\r\n`],
  ])("valor na Vercel com %s ainda confere com a chave da Cakto", async (_, configured) => {
    env.caktoSecret = configured;
    const r = await send(event(KEY));
    expect(r.status).toBe(200);
    expect((await getMember("cliente@gmail.com"))?.status).toBe("active");
  });

  it("chave diferente continua recusada (401) e nada é liberado", async () => {
    env.caktoSecret = KEY;
    const r = await send(event("outra-chave-qualquer-0000"));
    expect(r.status).toBe(401);
    expect(await getMember("cliente@gmail.com")).toBeNull();
  });

  it("a comparação não fica frouxa: diferença de maiúsculas ou de um caractere é recusada", async () => {
    env.caktoSecret = KEY;
    expect((await send(event(KEY.toUpperCase()))).status).toBe(401);
    expect((await send(event(KEY.slice(0, -1)))).status).toBe(401);
    expect((await send(event(""))).status).toBe(401);
  });

  it("o log da recusa mostra origem, tamanho e impressão das duas chaves, nunca as chaves", async () => {
    env.caktoSecret = KEY;
    const wrong = "chave-errada-copiada-do-lugar-errado";
    await send(event(wrong));
    const log = await lastLog();
    expect(log.result).toBe("invalid_secret");
    expect(log.detail).toContain("corpo");
    expect(log.detail).toContain(`${wrong.length} caracteres, impressão ${secretFingerprint(wrong)}`);
    expect(log.detail).toContain(`${KEY.length} caracteres, impressão ${secretFingerprint(KEY)}`);
    expect(log.detail).not.toContain(KEY);
    expect(log.detail).not.toContain(wrong);
  });

  it("evento sem chave nenhuma é identificado no log", async () => {
    env.caktoSecret = KEY;
    const { secret: _drop, ...noSecret } = event(KEY);
    void _drop;
    expect((await send(noSecret)).status).toBe(401);
    expect((await lastLog()).detail).toContain("nenhuma chave");
  });

  it("normalizeSecret só remove espaços e aspas das pontas", () => {
    expect(normalizeSecret(` '${KEY}' `)).toBe(KEY);
    expect(normalizeSecret(`a"b`)).toBe(`a"b`);
    expect(normalizeSecret(undefined)).toBe("");
  });
});

describe("eventos repetidos", () => {
  beforeEach(() => {
    env.caktoSecret = KEY;
  });

  it("o mesmo evento reenviado é aplicado uma vez só", async () => {
    expect((await (await send(event(KEY))).json()).result).toBe("member_active");
    expect((await (await send(event(KEY))).json()).result).toBe("duplicate");
    expect((await getMember("cliente@gmail.com"))!.history).toHaveLength(1);
  });

  it("reenvio antigo da compra não reativa quem foi reembolsado", async () => {
    await send(event(KEY));
    await send({ ...event(KEY), event: "refund" });
    expect((await (await send(event(KEY))).json()).result).toBe("duplicate");
    expect((await getMember("cliente@gmail.com"))?.status).toBe("refunded");
  });

  it("evento recusado (401) não conta como processado", async () => {
    expect((await send(event("errada"))).status).toBe(401);
    expect((await (await send(event(KEY))).json()).result).toBe("member_active");
  });
});

describe("sem chave configurada", () => {
  it.each(["", "   ", '""'])("valor %j num deploy da Vercel recusa tudo e registra o motivo", async (v) => {
    env.caktoSecret = v;
    vi.stubEnv("VERCEL", "1");
    expect((await send(event(KEY))).status).toBe(401);
    expect(await getMember("cliente@gmail.com")).toBeNull();
    expect((await lastLog()).detail).toContain("não está configurada");
    vi.unstubAllEnvs();
  });
});
