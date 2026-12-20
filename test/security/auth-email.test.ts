import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ startSession: vi.fn(async () => {}), getSession: vi.fn(async () => null) }));

import { POST as requestCode } from "@/app/api/auth/email/route";
import { POST as verifyCode } from "@/app/api/auth/email/verify/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { setMemberStatus } from "@/lib/members";
import { startSession } from "@/lib/session";

const post = (body: unknown) => new Request("http://localhost/api/auth/email", { method: "POST", body: JSON.stringify(body) });

let sentMail: { to: string[]; subject: string; text: string } | null = null;

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  vi.mocked(startSession).mockClear();
  env.resendKey = "re_test";
  env.emailFrom = "Clipo <acesso@clipo.test>";
  env.adminEmails = [];
  sentMail = null;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    sentMail = JSON.parse(String(init?.body));
    return new Response(JSON.stringify({ id: "mail_1" }), { status: 200 });
  });
});

const codeFromMail = () => sentMail!.text.match(/\b(\d{6})\b/)![1];

describe("login por e-mail exige código de verificação", () => {
  it("só saber o e-mail de um assinante não abre a sessão", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    const r = await requestCode(post({ email: "ana@x.com" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, step: "code" });
    expect(startSession).not.toHaveBeenCalled();
    expect(sentMail?.to).toEqual(["ana@x.com"]);
  });

  it("com o código certo, entra; com o errado, não", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    await requestCode(post({ email: "ana@x.com" }));
    const code = codeFromMail();
    const wrong = code === "000000" ? "111111" : "000000";

    const bad = await verifyCode(post({ email: "ana@x.com", code: wrong }));
    expect(bad.status).toBe(401);
    expect(startSession).not.toHaveBeenCalled();

    const good = await verifyCode(post({ email: "ana@x.com", code }));
    expect(good.status).toBe(200);
    expect(await good.json()).toEqual({ ok: true, redirect: "/dashboard" });
    expect(startSession).toHaveBeenCalledWith(expect.objectContaining({ email: "ana@x.com", role: "member" }));
  });

  it("continua recusando quem não tem assinatura, sem enviar e-mail", async () => {
    const r = await requestCode(post({ email: "ninguem@x.com" }));
    expect(r.status).toBe(403);
    expect(sentMail).toBeNull();
  });

  it("não abre sessão se a assinatura caiu entre o envio e a confirmação", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    await requestCode(post({ email: "ana@x.com" }));
    await setMemberStatus("ana@x.com", "refunded", "refund");
    const r = await verifyCode(post({ email: "ana@x.com", code: codeFromMail() }));
    expect(r.status).toBe(403);
    expect(startSession).not.toHaveBeenCalled();
  });

  it("limita o reenvio de códigos", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    expect((await requestCode(post({ email: "ana@x.com" }))).status).toBe(200);
    expect((await requestCode(post({ email: "ana@x.com" }))).status).toBe(429);
  });

  it("em produção sem Resend configurado, recusa e manda entrar com o Google", async () => {
    vi.stubEnv("NODE_ENV", "production");
    try {
      env.resendKey = "";
      await setMemberStatus("ana@x.com", "active", "purchase_approved");
      const r = await requestCode(post({ email: "ana@x.com" }));
      expect(r.status).toBe(403);
      expect(await r.json()).toMatchObject({ method: "google" });
      expect(startSession).not.toHaveBeenCalled();
      expect(sentMail).toBeNull();
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("em desenvolvimento sem Resend, o código vai só para o log do servidor", async () => {
    env.resendKey = "";
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    const r = await requestCode(post({ email: "ana@x.com" }));
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(JSON.stringify(body)).not.toMatch(/\d{6}/);
    expect(log.mock.calls[0][0]).toMatch(/\d{6}/);
  });

  it("rejeita código mal formatado", async () => {
    expect((await verifyCode(post({ email: "ana@x.com", code: "12ab" }))).status).toBe(400);
  });
});

describe("limite de envio de códigos por rede", () => {
  it("após 20 pedidos de código na mesma rede em 1 h, recusa (sem enviar e-mail)", async () => {
    env.resendKey = "re_test";
    for (let i = 0; i < 20; i++) {
      await setMemberStatus(`m${i}@x.com`, "active", "purchase_approved");
      const r = await requestCode(new Request("http://localhost/api/auth/email", { method: "POST", body: JSON.stringify({ email: `m${i}@x.com` }), headers: { "x-forwarded-for": "5.5.5.5" } }));
      expect(r.status).toBe(200);
    }
    await setMemberStatus("m20@x.com", "active", "purchase_approved");
    sentMail = null;
    const r = await requestCode(new Request("http://localhost/api/auth/email", { method: "POST", body: JSON.stringify({ email: "m20@x.com" }), headers: { "x-forwarded-for": "5.5.5.5" } }));
    expect(r.status).toBe(429);
    expect(sentMail).toBeNull();
  });
});
