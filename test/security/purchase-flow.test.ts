import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn() }));
vi.mock("@/lib/google-id", () => ({ verifyGoogleCredential: vi.fn() }));

import { POST as webhook } from "@/app/api/webhooks/cakto/route";
import { POST as googleLogin } from "@/app/api/auth/google/route";
import { POST as emailLogin } from "@/app/api/auth/email/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { verifyGoogleCredential } from "@/lib/google-id";
import { getMember } from "@/lib/members";
import { planFromName } from "@/lib/plans";
import { startSession } from "@/lib/session";
import { pendingPurchaseMessage } from "@/components/login/LoginForm";

// Commercial flow: approved payment (webhook) -> Clipo login (Google or code) -> subscription recognised.
const SECRET = "segredo-cakto-teste";
const approved = (email: string) => ({
  secret: SECRET,
  event: "purchase_approved",
  data: { id: "pedido-1", customer: { email, name: "Cliente" }, product: { name: "Clipo Criador" }, offer: { id: "eceuouf" } },
});
const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) });
const google = async (email: string) => {
  vi.mocked(verifyGoogleCredential).mockResolvedValueOnce({ email, name: "Cliente" });
  return googleLogin(post({ credential: "token-google" }));
};

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  vi.mocked(startSession).mockReset();
  env.caktoSecret = SECRET;
  env.googleClientId = "cliente.apps.googleusercontent.com";
});

describe("fluxo comercial: pagamento -> login do Clipo -> assinatura reconhecida", () => {
  it("compra do Criador com e-mail em maiúsculas e espaços: a conta Google do mesmo e-mail entra", async () => {
    expect((await webhook(post(approved("  Cliente.Teste@Gmail.com ")))).status).toBe(200);
    const m = await getMember("cliente.teste@gmail.com");
    expect(m?.status).toBe("active");
    expect(planFromName(m?.plan)).toBe("criador");

    const r = await google("cliente.teste@gmail.com");
    expect(r.status).toBe(200);
    expect((await r.json()).redirect).toBe("/dashboard");
    expect(vi.mocked(startSession).mock.calls[0][0]).toMatchObject({ email: "cliente.teste@gmail.com", role: "member" });
  });

  it("outra conta Google (sem compra) não entra e a resposta diz qual conta foi escolhida", async () => {
    await webhook(post(approved("comprador@gmail.com")));
    const r = await google("outra.conta@gmail.com");
    expect(r.status).toBe(403);
    const body = await r.json();
    expect(body.status).toBeNull();
    expect(body.email).toBe("outra.conta@gmail.com");
    expect(startSession).not.toHaveBeenCalled();
  });

  it("antes do webhook chegar, o login recusa sem criar nada; depois do webhook, entra", async () => {
    expect((await google("rapido@gmail.com")).status).toBe(403);
    expect(await getMember("rapido@gmail.com")).toBeNull();
    await webhook(post(approved("rapido@gmail.com")));
    expect((await google("rapido@gmail.com")).status).toBe(200);
  });

  it("o login por código reconhece a assinatura da compra", async () => {
    await webhook(post(approved("codigo@gmail.com")));
    const r = await emailLogin(post({ email: "Codigo@Gmail.com" }));
    expect(r.status).toBe(200);
    expect((await r.json()).step).toBe("code");
  });

  it("webhook com segredo errado não libera ninguém", async () => {
    expect((await webhook(post({ ...approved("intruso@gmail.com"), secret: "errado" }))).status).toBe(401);
    expect((await google("intruso@gmail.com")).status).toBe(403);
  });

  it("a mensagem pós-compra explica a espera em vez de dizer que não há assinatura", () => {
    expect(pendingPurchaseMessage("a@b.com")).toContain("Ainda não recebemos da Cakto");
    expect(pendingPurchaseMessage("a@b.com")).toContain("a@b.com");
  });
});
