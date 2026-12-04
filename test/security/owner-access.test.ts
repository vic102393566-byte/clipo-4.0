import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn(async () => {}) }));

import { POST as importRoute } from "@/app/api/import/route";
import { GET as meRoute } from "@/app/api/me/route";
import { POST as usageRoute } from "@/app/api/usage/route";
import { invalidateAccess, revalidateSession } from "@/lib/access";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { getSession } from "@/lib/session";
import { trialGate } from "@/lib/plan-guard";
import { activateTrial, TRIAL_MS } from "@/lib/trial";
import { meterProject, usageSummary } from "@/lib/usage";

// The owner keeps testing everything after their own 24 h trial ended, as long
// as their e-mail is in ADMIN_EMAILS. Ordinary customers keep every restriction.

const mem = db as unknown as { reset(): void };
const T0 = Date.parse("2026-12-01T12:00:00Z");
const OWNER = "dono@gmail.com";
const CLIENT = "cliente@x.com";
const asMember = (email: string): Session => ({ uid: email, email, name: "N", role: "member", iat: Math.floor(T0 / 1000) });
const req = (body: unknown) => new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "200.9.9.9" } });

/** What getSession() returns in production: the cookie's session, re-checked on the server. */
async function serverSession(email: string) {
  const v = await revalidateSession(asMember(email));
  return v.ok ? v.session : null;
}

beforeEach(async () => {
  mem.reset();
  invalidateAccess();
  env.adminEmails = [];
  env.blobToken = "tok";
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(T0);
  // both used the free trial, and it ended
  await activateTrial(OWNER, { ip: "1.1.1.1", via: "email" });
  await activateTrial(CLIENT, { ip: "2.2.2.2", via: "email" });
  vi.setSystemTime(T0 + TRIAL_MS + 60_000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

describe("acesso administrativo do proprietário", () => {
  it("sem ADMIN_EMAILS, o dono é tratado como cliente comum (teste expirado bloqueia)", async () => {
    const s = (await serverSession(OWNER))!;
    expect(s.role).toBe("member");
    expect(await trialGate(s)).not.toBeNull();
  });

  it("com o e-mail em ADMIN_EMAILS, o teste expirado deixa de valer: plano máximo, sem limite", async () => {
    env.adminEmails = ["Dono@Gmail.com"]; // maiúsculas e pontos do Gmail não importam
    invalidateAccess();
    const s = (await serverSession("d.o.n.o@gmail.com"))!;
    expect(s.role).toBe("admin");
    expect(await trialGate(s)).toBeNull();
    const u = await usageSummary(s);
    expect(u).toMatchObject({ plan: "agencia", unlimited: true, trial: null, limitSeconds: null });
    await expect(meterProject(s, "p_owner0001", 4 * 3600, "processing")).resolves.toBeTruthy();
  });

  it("rotas reais: importação e consumo liberados para o dono, bloqueados para o cliente", async () => {
    env.adminEmails = [OWNER];
    invalidateAccess();
    vi.mocked(getSession).mockResolvedValue(await serverSession(OWNER));
    expect((await usageRoute(req({ projectId: "p_owner0002", seconds: 9000 }))).status).toBe(200);
    const imp = await importRoute(req({ url: "https://cdn.x.com/v.mp4" }));
    expect(imp.status).not.toBe(402);

    vi.mocked(getSession).mockResolvedValue(await serverSession(CLIENT));
    expect((await usageRoute(req({ projectId: "p_client001", seconds: 30 }))).status).toBe(402);
    const blocked = await importRoute(req({ url: "https://cdn.x.com/v.mp4" }));
    expect(blocked.status).toBe(402);
    expect(await blocked.json()).toMatchObject({ code: "trial_ended" });
  });

  it("o papel vem só do servidor: um cookie que diga 'admin' não vira admin", async () => {
    const forged: Session = { ...asMember(CLIENT), role: "admin" };
    const v = await revalidateSession(forged);
    expect(v.ok && v.session.role).toBe("member");
  });

  it("tirar o e-mail de ADMIN_EMAILS devolve o dono às regras de cliente", async () => {
    env.adminEmails = [OWNER];
    invalidateAccess();
    expect((await serverSession(OWNER))!.role).toBe("admin");
    env.adminEmails = [];
    invalidateAccess();
    expect((await serverSession(OWNER))!.role).toBe("member");
  });
});

describe("/api/me: autodiagnóstico do proprietário", () => {
  it("diz se a conta é administradora neste ambiente", async () => {
    env.adminEmails = [OWNER];
    invalidateAccess();
    vi.mocked(getSession).mockResolvedValue(await serverSession(OWNER));
    const j = await (await meRoute()).json();
    expect(j.access).toMatchObject({ role: "admin", admin: true });
    expect(j.access.preview).toBeUndefined();
  });

  it("na prévia, um não-admin vê só o formato de ADMIN_EMAILS — nunca os endereços", async () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("ADMIN_EMAILS", "segredo@empresa.com");
    vi.mocked(getSession).mockResolvedValue(await serverSession(CLIENT));
    const raw = await (await meRoute()).text();
    expect(raw).not.toContain("segredo");
    const j = JSON.parse(raw);
    expect(j.access).toMatchObject({ admin: false, preview: { adminEmailsDefined: true, adminEmailsEntries: 1 } });
  });

  it("em produção, nenhum detalhe de configuração aparece", async () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.mocked(getSession).mockResolvedValue(await serverSession(CLIENT));
    const j = await (await meRoute()).json();
    expect(j.access.admin).toBe(false);
    expect(j.access.preview).toBeUndefined();
  });
});
