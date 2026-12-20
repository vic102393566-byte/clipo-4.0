import { NextRequest } from "next/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));

import { invalidateAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { SESSION_COOKIE, signSession } from "@/lib/jwt";
import { setMemberStatus } from "@/lib/members";
import { proxy } from "@/proxy";

async function request(path: string, email?: string) {
  const headers: Record<string, string> = {};
  if (email) headers.cookie = `${SESSION_COOKIE}=${await signSession({ uid: email, email, name: "A", role: "member", amr: "google" })}`;
  return new NextRequest(new URL(path, "http://localhost"), { headers });
}

const deletesCookie = (res: Response) => /clipo_session=;.*(Max-Age=0|Expires=Thu, 01 Jan 1970)/i.test(res.headers.get("set-cookie") ?? "");

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  invalidateAccess();
});

describe("proxy: sessão revalidada a cada página", () => {
  it("assinante ativo entra normalmente", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    const res = await proxy(await request("/dashboard", "ana@x.com"));
    expect(res.headers.get("location")).toBeNull();
  });

  it("cookie válido de quem foi reembolsado: apaga o cookie e manda para o login", async () => {
    await setMemberStatus("ana@x.com", "refunded", "refund");
    const res = await proxy(await request("/projetos", "ana@x.com"));
    const loc = new URL(res.headers.get("location")!);
    expect(loc.pathname).toBe("/login");
    expect(loc.searchParams.get("motivo")).toBe("acesso");
    expect(loc.searchParams.get("next")).toBe("/projetos");
    expect(deletesCookie(res)).toBe(true);
  });

  it("não entra em loop entre /login e /dashboard com cookie revogado", async () => {
    await setMemberStatus("ana@x.com", "chargeback", "chargeback");
    const res = await proxy(await request("/login", "ana@x.com"));
    expect(res.headers.get("location")).toBeNull(); // mostra o login
    expect(deletesCookie(res)).toBe(true);
  });

  it("sem cookie continua indo para o login", async () => {
    const res = await proxy(await request("/dashboard"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/login");
  });

  it("logado e ativo em /login vai para o dashboard", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    const res = await proxy(await request("/login", "ana@x.com"));
    expect(new URL(res.headers.get("location")!).pathname).toBe("/dashboard");
  });
});

describe("proxy: sessões do login antigo (só e-mail) não sobrevivem à versão 2", () => {
  it("cookie no formato antigo, mesmo de assinante ativo ou admin, é apagado e leva ao login", async () => {
    const { SignJWT } = await import("jose");
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    for (const role of ["member", "admin"]) {
      const old = await new SignJWT({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("30d").sign(new TextEncoder().encode(process.env.AUTH_SECRET!));
      const res = await proxy(new NextRequest(new URL("/dashboard", "http://localhost"), { headers: { cookie: `${SESSION_COOKIE}=${old}` } }));
      expect(res.headers.get("location")).toMatch(/\/login\?next=%2Fdashboard/);
      expect(deletesCookie(res)).toBe(true);
    }
  });

  it("a mesma pessoa, entrando de novo com o Google, segue normalmente", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    const res = await proxy(await request("/dashboard", "ana@x.com"));
    expect(res.headers.get("location")).toBeNull();
  });
});
