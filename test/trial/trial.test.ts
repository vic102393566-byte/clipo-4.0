import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn(async () => {}) }));

import { POST as importRoute } from "@/app/api/import/route";
import { POST as trialStart } from "@/app/api/trial/start/route";
import { POST as trialVerify } from "@/app/api/trial/verify/route";
import { POST as usageRoute } from "@/app/api/usage/route";
import { POST as caktoHook } from "@/app/api/webhooks/cakto/route";
import { invalidateAccess, revalidateSession } from "@/lib/access";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import type { Session } from "@/lib/jwt";
import { getMember, setMemberStatus } from "@/lib/members";
import { getSession, startSession } from "@/lib/session";
import { activateTrial, canonicalEmail, TRIAL_MS } from "@/lib/trial";
import { meterProject, usageSummary } from "@/lib/usage";

const mem = db as unknown as { reset(): void };
const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "200.1.2.3", ...headers } });
const sessionOf = (email: string): Session => ({ uid: email, email, name: "T", role: "member" });
let lastCode = "";

beforeEach(() => {
  mem.reset();
  invalidateAccess();
  env.resendKey = "";
  vi.mocked(startSession).mockClear();
  vi.spyOn(console, "info").mockImplementation((msg: string) => {
    lastCode = /(\d{6})/.exec(msg)?.[1] ?? lastCode;
  });
});

async function startTrial(email: string, headers: Record<string, string> = {}) {
  const r1 = await trialStart(req({ email }, headers));
  if (r1.status !== 200) return r1;
  return trialVerify(req({ email, code: lastCode }, headers));
}

describe("teste grátis: ativação", () => {
  it("ativa com código por e-mail, sem cartão, e abre a sessão", async () => {
    const r = await startTrial("nova@x.com");
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, redirect: "/criar" });
    expect(startSession).toHaveBeenCalledWith(expect.objectContaining({ email: "nova@x.com", role: "member" }));
    expect(r.headers.get("set-cookie")).toMatch(/clipo_td=/);
    const m = await getMember("nova@x.com");
    expect(m?.status).toBe("trial");
    expect(Date.parse(m!.accessUntil!) - Date.parse(m!.createdAt)).toBeGreaterThan(TRIAL_MS - 5000);
  });

  it("só um teste por e-mail, inclusive com pontos e +tag do Gmail", async () => {
    expect((await startTrial("joao.silva@gmail.com")).status).toBe(200);
    for (const e of ["joao.silva@gmail.com", "joaosilva@gmail.com", "joao.silva+2@gmail.com", "JoaoSilva@googlemail.com"]) {
      const r = await trialStart(req({ email: e }, { "x-forwarded-for": "9.9.9.9" }));
      expect(r.status).toBe(403);
    }
  });

  it("quem já é assinante (ou já foi) não ganha teste", async () => {
    await setMemberStatus("cliente@x.com", "canceled", "subscription_canceled");
    expect((await trialStart(req({ email: "cliente@x.com" }))).status).toBe(403);
  });

  it("recusa e-mail descartável", async () => {
    const r = await trialStart(req({ email: "abc@mailinator.com" }));
    expect(r.status).toBe(403);
    expect((await r.json()).code).toBe("disposable");
  });

  it("recusa segundo teste no mesmo aparelho, mesmo com outro e-mail", async () => {
    const r = await startTrial("a1@x.com");
    const cookie = r.headers.get("set-cookie")!.split(";")[0];
    const r2 = await trialStart(req({ email: "a2@x.com" }, { cookie, "x-forwarded-for": "8.8.4.4" }));
    expect(r2.status).toBe(403);
    expect((await r2.json()).code).toBe("device");
  });

  it("limita testes por rede (2 por semana)", async () => {
    expect((await startTrial("r1@x.com", { "x-forwarded-for": "177.0.0.9" })).status).toBe(200);
    expect((await startTrial("r2@x.com", { "x-forwarded-for": "177.0.0.9" })).status).toBe(200);
    const r = await trialStart(req({ email: "r3@x.com" }, { "x-forwarded-for": "177.0.0.9" }));
    expect((await r.json()).code).toBe("ip");
  });

  it("não ativa sem provar o e-mail (código errado)", async () => {
    await trialStart(req({ email: "nova@x.com" }));
    const wrong = lastCode === "000000" ? "111111" : "000000";
    expect((await trialVerify(req({ email: "nova@x.com", code: wrong }))).status).toBe(401);
    expect(await getMember("nova@x.com")).toBeNull();
  });

  it("normaliza e-mails de forma canônica", () => {
    expect(canonicalEmail("J.O.A.O+promo@GMail.com")).toBe("joao@gmail.com");
    expect(canonicalEmail("ana+x@empresa.com.br")).toBe("ana@empresa.com.br");
    expect(canonicalEmail("a.na@empresa.com.br")).toBe("a.na@empresa.com.br");
  });
});

describe("teste grátis: limites validados no servidor", () => {
  const T0 = Date.parse("2026-12-01T12:00:00Z");
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    await activateTrial("t@x.com", { ip: "1.1.1.1", via: "email" });
    vi.mocked(getSession).mockResolvedValue(sessionOf("t@x.com"));
  });
  afterEach(() => vi.useRealTimers());

  it("mostra tempo e horas restantes no resumo", async () => {
    vi.setSystemTime(T0 + 6 * 3_600_000);
    const s = await usageSummary(sessionOf("t@x.com"));
    expect(s.planName).toBe("Teste grátis");
    expect(s.limitSeconds).toBe(7200);
    expect(s.remainingSeconds).toBe(7200);
    expect(s.trial?.remainingMs).toBe(18 * 3_600_000);
  });

  it("acumula até 2 h de vídeo bruto e bloqueia o que passar", async () => {
    expect((await usageRoute(req({ projectId: "p_trial0001", seconds: 3600 }))).status).toBe(200);
    expect((await usageRoute(req({ projectId: "p_trial0002", seconds: 3000 }))).status).toBe(200);
    const r = await usageRoute(req({ projectId: "p_trial0003", seconds: 601 }));
    expect(r.status).toBe(402);
    expect((await r.json()).error).toMatch(/2 horas de vídeo do teste/);
    expect((await usageRoute(req({ projectId: "p_trial0003", seconds: 600 }))).status).toBe(200);
    expect((await usageSummary(sessionOf("t@x.com"))).remainingSeconds).toBe(0);
  });

  it("depois de 24 h bloqueia qualquer processamento novo e oferece assinatura", async () => {
    vi.setSystemTime(T0 + TRIAL_MS + 1000);
    const r = await usageRoute(req({ projectId: "p_trial0009", seconds: 30 }));
    expect(r.status).toBe(402);
    expect((await r.json()).error).toMatch(/teste grátis de 24 horas terminou/);
  });

  it("depois de 24 h a importação por link também é bloqueada", async () => {
    env.blobToken = "tok";
    vi.setSystemTime(T0 + TRIAL_MS + 1000);
    const r = await importRoute(new Request("http://localhost/api/import", { method: "POST", body: JSON.stringify({ url: "https://cdn.x.com/v.mp4" }) }));
    expect(r.status).toBe(402);
    expect(await r.json()).toMatchObject({ code: "trial_ended", upgrade: "/planos" });
  });

  it("depois de 24 h a pessoa ainda entra (para ver projetos e assinar)", async () => {
    vi.setSystemTime(T0 + TRIAL_MS + 1000);
    expect((await revalidateSession(sessionOf("t@x.com"))).ok).toBe(true);
  });

  it("ao assinar, vira plano pago e o consumo do teste não conta na franquia", async () => {
    await meterProject(sessionOf("t@x.com"), "p_trial0001", 3600, "processing");
    env.caktoSecret = "";
    vi.stubEnv("NODE_ENV", "development");
    await caktoHook(new Request("http://localhost/api/webhooks/cakto", { method: "POST", body: JSON.stringify({ event: "purchase_approved", data: { customer: { email: "t@x.com" }, product: { name: "Plano Criador" } } }) }));
    vi.unstubAllEnvs();
    const s = await usageSummary(sessionOf("t@x.com"));
    expect(s.trial).toBeNull();
    expect(s.usedSeconds).toBe(0);
    expect(s.limitSeconds).toBe(10 * 3600);
  });
});


