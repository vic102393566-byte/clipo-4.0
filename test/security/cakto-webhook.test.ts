import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));

import { POST } from "@/app/api/webhooks/cakto/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { getMember } from "@/lib/members";

const purchase = (extra: Record<string, unknown> = {}) => ({
  event: "purchase_approved",
  data: { customer: { email: "comprador@x.com", name: "C" } },
  ...extra,
});
const hook = (body: unknown, url = "http://localhost/api/webhooks/cakto", headers: Record<string, string> = {}) =>
  new Request(url, { method: "POST", body: JSON.stringify(body), headers });

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  env.caktoSecret = "";
});
afterEach(() => vi.unstubAllEnvs());

describe("webhook da Cakto", () => {
  it("em produção, sem segredo configurado, recusa o evento (antes liberava qualquer um)", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const r = await POST(hook(purchase()));
    expect(r.status).toBe(401);
    expect(await getMember("comprador@x.com")).toBeNull();
  });

  it("em desenvolvimento, sem segredo, continua aceitando para testes locais", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect((await POST(hook(purchase()))).status).toBe(200);
    expect((await getMember("comprador@x.com"))?.status).toBe("active");
  });

  it("em qualquer deploy da Vercel (Preview incluída), sem segredo, recusa mesmo fora de NODE_ENV=production", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("VERCEL", "1");
    const r = await POST(hook(purchase()));
    expect(r.status).toBe(401);
    expect(await getMember("comprador@x.com")).toBeNull();
  });

  it("com segredo configurado, recusa segredo errado ou ausente", async () => {
    vi.stubEnv("NODE_ENV", "production");
    env.caktoSecret = "s3cr3t";
    expect((await POST(hook(purchase({ secret: "errado" })))).status).toBe(401);
    expect((await POST(hook(purchase()))).status).toBe(401);
    expect(await getMember("comprador@x.com")).toBeNull();
  });

  it.each([
    ["no corpo", purchase({ secret: "s3cr3t" }), "http://localhost/api/webhooks/cakto", {}],
    ["no cabeçalho", purchase(), "http://localhost/api/webhooks/cakto", { "x-cakto-secret": "s3cr3t" }],
    ["na URL", purchase(), "http://localhost/api/webhooks/cakto?secret=s3cr3t", {}],
  ])("aceita o segredo certo %s", async (_where, body, url, headers) => {
    vi.stubEnv("NODE_ENV", "production");
    env.caktoSecret = "s3cr3t";
    expect((await POST(hook(body, url, headers as Record<string, string>))).status).toBe(200);
    expect((await getMember("comprador@x.com"))?.status).toBe("active");
  });
});
