import { SignJWT } from "jose";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));

import { invalidateAccess, revalidateSession } from "@/lib/access";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { SESSION_VERSION, sessionAudience, signSession, verifySession, type Session } from "@/lib/jwt";
import { getMember, revokeMemberSessions, setMemberStatus } from "@/lib/members";

const key = () => new TextEncoder().encode(process.env.AUTH_SECRET!);
const ana = { uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member", amr: "google" } satisfies Session;
const at = (iso: string) => Math.floor(Date.parse(iso) / 1000);

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  invalidateAccess();
  env.adminEmails = [];
  env.demoMode = false;
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("token de sessão", () => {
  it("assina e lê de volta, com iat", async () => {
    const s = await verifySession(await signSession(ana));
    expect(s).toMatchObject({ email: "ana@x.com", role: "member" });
    expect(typeof s?.iat).toBe("number");
  });

  it("sessão criada na Preview não vale na Produção, mesmo com o mesmo AUTH_SECRET", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    const token = await signSession(ana);
    expect(await verifySession(token)).not.toBeNull();
    vi.stubEnv("VERCEL_ENV", "production");
    expect(await verifySession(token)).toBeNull();
  });

  it("recusa algoritmo diferente de HS256 (inclusive alg=none)", async () => {
    const hs512 = await new SignJWT({ ...ana }).setProtectedHeader({ alg: "HS512" }).setIssuedAt().setExpirationTime("1h").sign(key());
    expect(await verifySession(hs512)).toBeNull();
    const none = `${Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url")}.${Buffer.from(JSON.stringify({ ...ana, role: "admin" })).toString("base64url")}.`;
    expect(await verifySession(none)).toBeNull();
  });

  it("recusa assinatura com outro segredo", async () => {
    const forged = await new SignJWT({ ...ana, role: "admin" }).setProtectedHeader({ alg: "HS256" }).setExpirationTime("1h").sign(new TextEncoder().encode("outro-segredo-qualquer-0123456789"));
    expect(await verifySession(forged)).toBeNull();
  });

  it("papel desconhecido no token vira membro comum (nunca admin)", async () => {
    const odd = await new SignJWT({ ...ana, role: "superuser", sv: SESSION_VERSION }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setAudience(sessionAudience()).setExpirationTime("1h").sign(key());
    expect((await verifySession(odd))?.role).toBe("member");
  });

  // the old login opened sessions with only an e-mail: none of its tokens may survive the release
  it("token no formato da versão antiga (só uid, e-mail, nome e papel) é recusado, inclusive de admin", async () => {
    const mainFormat = (role: string) => new SignJWT({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("30d").sign(key());
    expect(await verifySession(await mainFormat("member"))).toBeNull();
    expect(await verifySession(await mainFormat("admin"))).toBeNull();
  });

  it("recusa token sem versão, com versão antiga, sem audience ou sem método de login", async () => {
    const make = (claims: Record<string, unknown>, aud?: string) => {
      const j = new SignJWT({ uid: "ana@x.com", email: "ana@x.com", name: "Ana", role: "member", ...claims }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime("1h");
      return (aud ? j.setAudience(aud) : j).sign(key());
    };
    expect(await verifySession(await make({ amr: "google" }, sessionAudience()))).toBeNull();
    expect(await verifySession(await make({ amr: "google", sv: 1 }, sessionAudience()))).toBeNull();
    expect(await verifySession(await make({ amr: "google", sv: SESSION_VERSION }))).toBeNull();
    expect(await verifySession(await make({ sv: SESSION_VERSION }, sessionAudience()))).toBeNull();
    expect(await verifySession(await make({ amr: "senha", sv: SESSION_VERSION }, sessionAudience()))).toBeNull();
    expect(await verifySession(await make({ amr: "google", sv: SESSION_VERSION }, sessionAudience()))).toMatchObject({ email: "ana@x.com", amr: "google" });
  });

  it("não assina sessão sem método de login", async () => {
    await expect(signSession({ ...ana, amr: undefined } as never)).rejects.toThrow();
  });
});

describe("revogação de sessões", () => {
  it("reembolso seguido de nova compra: o cookie antigo continua morto", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    const old = { ...ana, iat: at("2026-01-01T10:00:00Z") };
    expect((await revalidateSession(old, 0)).ok).toBe(true);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-02T10:00:00Z"));
    await setMemberStatus("ana@x.com", "refunded", "refund");
    vi.setSystemTime(new Date("2026-01-03T10:00:00Z"));
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    invalidateAccess();

    expect(await revalidateSession(old, 1)).toEqual({ ok: false, reason: "revoked" });
    // um login novo, depois da revogação, entra normalmente
    expect((await revalidateSession({ ...ana, iat: at("2026-01-03T11:00:00Z") }, 2)).ok).toBe(true);
  });

  it("revogação manual pelo admin derruba as sessões abertas", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    await setMemberStatus("ana@x.com", "canceled", "manual_revoke");
    expect((await getMember("ana@x.com"))?.sessionsRevokedAt).toBeTypeOf("number");
  });

  it("atraso no pagamento NÃO revoga (há carência)", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    await setMemberStatus("ana@x.com", "past_due", "subscription_renewal_refused");
    expect((await getMember("ana@x.com"))?.sessionsRevokedAt).toBeUndefined();
  });

  it("sair de todos os aparelhos vale também para admins, mesmo com o cache quente", async () => {
    env.adminEmails = ["chefe@x.com"];
    await setMemberStatus("chefe@x.com", "active", "admin_bootstrap");
    const admin: Session = { uid: "chefe@x.com", email: "chefe@x.com", name: "C", role: "admin", iat: 1_000 };
    expect((await revalidateSession(admin, 0)).ok).toBe(true);

    await revokeMemberSessions("chefe@x.com", 2_000_000);
    invalidateAccess("chefe@x.com");
    expect(await revalidateSession(admin, 1)).toEqual({ ok: false, reason: "revoked" });
    expect((await revalidateSession({ ...admin, iat: 2_001 }, 2)).ok).toBe(true);
  });

  it("token sem iat não passa por cima de uma revogação", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    await revokeMemberSessions("ana@x.com");
    invalidateAccess();
    expect(await revalidateSession(ana, 0)).toEqual({ ok: false, reason: "revoked" });
  });

  it("sem revogação registrada, nada muda para quem já está logado", async () => {
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    expect((await revalidateSession(ana)).ok).toBe(true);
  });
});
