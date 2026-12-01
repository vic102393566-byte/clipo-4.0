import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));

import { invalidateAccess, revalidateSession } from "@/lib/access";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { setMemberStatus } from "@/lib/members";
import type { Session } from "@/lib/jwt";

const member = (email: string): Session => ({ uid: email, email, name: "X", role: "member" });

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  invalidateAccess();
  env.demoMode = false;
  env.adminEmails = [];
});

describe("revalidação de acesso a cada requisição", () => {
  it("mantém um assinante ativo", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    expect(await revalidateSession(member("ana@x.com"))).toMatchObject({ ok: true, session: { role: "member" } });
  });

  it.each(["refunded", "chargeback", "canceled"] as const)("derruba a sessão depois de %s, mesmo com o cookie válido", async (status) => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    expect((await revalidateSession(member("ana@x.com"), 0)).ok).toBe(true);
    await setMemberStatus("ana@x.com", status, status);
    invalidateAccess("ana@x.com");
    expect(await revalidateSession(member("ana@x.com"), 1)).toEqual({ ok: false, reason: "no_access" });
  });

  it("respeita a carência de pagamento em atraso", async () => {
    await setMemberStatus("ana@x.com", "past_due", "subscription_renewal_refused");
    expect((await revalidateSession(member("ana@x.com"))).ok).toBe(true);
  });

  it("recusa e-mail sem assinatura", async () => {
    expect(await revalidateSession(member("ninguem@x.com"))).toEqual({ ok: false, reason: "no_access" });
  });

  it("rebaixa um admin removido de ADMIN_EMAILS", async () => {
    env.adminEmails = ["chefe@x.com"];
    const admin: Session = { uid: "chefe@x.com", email: "chefe@x.com", name: "C", role: "admin" };
    expect(await revalidateSession(admin, 0)).toMatchObject({ ok: true, session: { role: "admin" } });

    env.adminEmails = [];
    invalidateAccess();
    expect(await revalidateSession(admin, 1)).toEqual({ ok: false, reason: "no_access" });

    await setMemberStatus("chefe@x.com", "active", "purchase_approved");
    invalidateAccess();
    expect(await revalidateSession(admin, 2)).toMatchObject({ ok: true, session: { role: "member" } });
  });

  it("encerra sessões demo quando o modo demonstração é desligado", async () => {
    const demo: Session = { uid: "demo@clipo.app", email: "demo@clipo.app", name: "Bia", role: "demo" };
    env.demoMode = true;
    expect((await revalidateSession(demo, 0)).ok).toBe(true);
    env.demoMode = false;
    invalidateAccess();
    expect(await revalidateSession(demo, 1)).toEqual({ ok: false, reason: "demo_disabled" });
  });

  it("usa cache curto e consulta de novo depois de 60 s", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    const spy = vi.spyOn(db, "get");
    await revalidateSession(member("ana@x.com"), 1_000);
    await revalidateSession(member("ana@x.com"), 30_000);
    expect(spy).toHaveBeenCalledTimes(1);
    await revalidateSession(member("ana@x.com"), 62_000);
    expect(spy).toHaveBeenCalledTimes(2);
  });

  it("não derruba ninguém se o banco estiver fora do ar", async () => {
    vi.spyOn(db, "get").mockRejectedValueOnce(new Error("db down"));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    expect((await revalidateSession(member("ana@x.com"))).ok).toBe(true);
  });
});
