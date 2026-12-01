import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: { ...(await import("../helpers/env")).testEnv(), caktoSecret: "s3" } }));

import { POST } from "@/app/api/webhooks/cakto/route";
import { checkoutCodes, planFromPayload } from "@/lib/cakto";
import { db } from "@/lib/db";
import { getMember } from "@/lib/members";
import { planFromName, PLANS } from "@/lib/plans";

const URLS = {
  criador: "https://pay.cakto.com.br/eceuouf_1399934",
  pro: "https://pay.cakto.com.br/7qfa6u5_1400022",
  agencia: "https://pay.cakto.com.br/fnttw3u_1400035",
};
const hook = (event: string, offer: Record<string, unknown>, product: Record<string, unknown> = { name: "Clipo assinatura" }) =>
  POST(new Request("http://localhost/api/webhooks/cakto", { method: "POST", body: JSON.stringify({ secret: "s3", event, data: { customer: { email: "c@x.com" }, offer, product } }) }));

beforeEach(() => (db as unknown as { reset(): void }).reset());

describe("Cakto: três produtos", () => {
  it("preços e planos preservados", () => {
    expect(PLANS.map((p) => [p.id, p.price, p.hours, p.accounts])).toEqual([
      ["criador", 47, 10, 2],
      ["pro", 97, 30, 5],
      ["agencia", 197, expect.any(Number), expect.any(Number)],
    ]);
  });

  it("identifica o plano pelo código do checkout, mesmo com nome de produto genérico", () => {
    expect(checkoutCodes(URLS.pro)).toEqual(["7qfa6u5_1400022", "7qfa6u5", "1400022"]);
    expect(planFromPayload({ data: { offer: { id: "7qfa6u5" } } }, URLS)).toBe("pro");
    expect(planFromPayload({ data: { offer: { id: "fnttw3u", product: 1400035 } } }, URLS)).toBe("agencia");
    expect(planFromPayload({ data: { checkoutUrl: "https://pay.cakto.com.br/eceuouf_1399934" } }, URLS)).toBe("criador");
    expect(planFromPayload({ data: { offer: { id: "outro" } } }, URLS)).toBeUndefined();
  });

  it("nome do plano guardado é sempre reconhecido", () => {
    expect(planFromName("Plano Agência")).toBe("agencia");
    expect(planFromName("Plano Pro")).toBe("pro");
    expect(planFromName("Plano Criador")).toBe("criador");
  });

  it("libera o acesso com o plano certo na compra aprovada (nome pelo produto quando ele diz o plano)", async () => {
    await hook("purchase_approved", { id: "x" }, { name: "Clipo Agência" });
    expect(await getMember("c@x.com")).toMatchObject({ status: "active", plan: "Plano Agência" });
  });

  it("upgrade: cancelar o plano antigo não derruba o novo", async () => {
    await hook("purchase_approved", { id: "x" }, { name: "Clipo Criador" });
    await hook("purchase_approved", { id: "y" }, { name: "Clipo Pro" });
    const r = await hook("subscription_canceled", { id: "z" }, { name: "Clipo Criador" });
    expect((await r.json()).result).toBe("ignored_other_plan");
    expect(await getMember("c@x.com")).toMatchObject({ status: "active", plan: "Plano Pro" });
  });

  it("cancelamento do plano atual (ou sem plano identificável) encerra o acesso", async () => {
    await hook("purchase_approved", { id: "x" }, { name: "Clipo Pro" });
    await hook("subscription_canceled", { id: "z" }, { name: "Assinatura mensal" });
    expect((await getMember("c@x.com"))?.status).toBe("canceled");
  });
});
