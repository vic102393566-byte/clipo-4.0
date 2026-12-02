import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ getSession: vi.fn(), startSession: vi.fn(async () => {}) }));
vi.mock("@/lib/google-id", () => ({ verifyGoogleCredential: vi.fn() }));

import { POST as authGoogle } from "@/app/api/auth/google/route";
import { POST as trialGoogle } from "@/app/api/trial/google/route";
import { POST as trialStart } from "@/app/api/trial/start/route";
import { POST as trialVerify } from "@/app/api/trial/verify/route";
import { invalidateAccess } from "@/lib/access";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { verifyGoogleCredential } from "@/lib/google-id";
import { getMember, setMemberStatus } from "@/lib/members";
import { startSession } from "@/lib/session";

const mem = db as unknown as { reset(): void };
let ipSeq = 0;
const req = (body: unknown, ip = `200.0.0.${++ipSeq}`) =>
  new Request("http://localhost/api", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": ip } });
let lastCode = "";

const google = (email: string) => vi.mocked(verifyGoogleCredential).mockResolvedValue({ email, name: "N" });
const sessionRole = () => vi.mocked(startSession).mock.calls.at(-1)?.[0]?.role;

async function trialByCode(email: string, ip?: string) {
  const r1 = await trialStart(req({ email }, ip));
  if (r1.status !== 200) return r1;
  return trialVerify(req({ email, code: lastCode }, ip));
}

beforeEach(() => {
  mem.reset();
  invalidateAccess();
  ipSeq = 0;
  env.resendKey = "";
  env.adminEmails = [];
  env.googleClientId = "client.apps.googleusercontent.com";
  vi.mocked(startSession).mockClear();
  vi.spyOn(console, "info").mockImplementation((msg: string) => {
    lastCode = /(\d{6})/.exec(String(msg))?.[1] ?? lastCode;
  });
});

describe("rotas do teste grátis reconhecem quem já tem acesso", () => {
  it("admin que já usou o teste grátis entra pelo botão do teste com Google (antes: 'já usou o teste')", async () => {
    google("chefe@gmail.com");
    expect((await trialGoogle(req({ credential: "t" }))).status).toBe(200); // usou o teste no passado
    env.adminEmails = ["chefe@gmail.com"];
    vi.mocked(startSession).mockClear();
    const r = await trialGoogle(req({ credential: "t" }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, redirect: "/dashboard", existing: true });
    expect(sessionRole()).toBe("admin");
  });

  it("admin sem cadastro e com registro antigo de teste entra (o cenário da prévia)", async () => {
    google("chefe@gmail.com");
    await trialGoogle(req({ credential: "t" }));
    await db.del("members", "chefe@gmail.com"); // só sobrou o registro do teste
    env.adminEmails = ["Chefe@Gmail.com"];
    const r = await trialGoogle(req({ credential: "t" }));
    expect(r.status).toBe(200);
    expect(sessionRole()).toBe("admin");
  });

  it("admin com variação de Gmail (pontos) também é reconhecido", async () => {
    env.adminEmails = ["chefe.clipo@gmail.com"];
    google("chefeclipo@gmail.com");
    expect((await authGoogle(req({ credential: "t" }))).status).toBe(200);
    expect(sessionRole()).toBe("admin");
  });

  it("assinante ativo que clica em teste grátis (Google) entra normalmente, sem gastar teste", async () => {
    await setMemberStatus("cliente@x.com", "active", "purchase_approved");
    google("cliente@x.com");
    const r = await trialGoogle(req({ credential: "t" }));
    expect(await r.json()).toMatchObject({ ok: true, existing: true });
    expect(sessionRole()).toBe("member");
    expect((await getMember("cliente@x.com"))?.status).toBe("active");
    expect(await db.get("trials", "cliente@x.com")).toBeNull();
  });

  it("assinante ativo pelo código do teste grátis: recebe código e entra, sem gastar teste", async () => {
    await setMemberStatus("cliente@x.com", "active", "purchase_approved");
    const r = await trialByCode("cliente@x.com");
    expect(await r.json()).toMatchObject({ ok: true, redirect: "/dashboard", existing: true });
    expect((await getMember("cliente@x.com"))?.status).toBe("active");
    expect(await db.get("trials", "cliente@x.com")).toBeNull();
  });

  it("admin pelo código do teste grátis entra como admin", async () => {
    env.adminEmails = ["chefe@empresa.com"];
    const r = await trialByCode("chefe@empresa.com");
    expect(r.status).toBe(200);
    expect(sessionRole()).toBe("admin");
  });

  it("pagamento em atraso, dentro da carência, também é reconhecido", async () => {
    await setMemberStatus("cliente@x.com", "past_due", "subscription_renewal_refused");
    google("cliente@x.com");
    expect(await (await trialGoogle(req({ credential: "t" }))).json()).toMatchObject({ ok: true, existing: true });
  });
});

describe("a segurança do teste grátis continua igual", () => {
  it("usuário comum não ganha segundo teste pelo Google", async () => {
    google("ana@gmail.com");
    expect((await trialGoogle(req({ credential: "t" }))).status).toBe(200);
    vi.mocked(startSession).mockClear();
    const r = await trialGoogle(req({ credential: "t" }));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: "used" });
    expect(startSession).not.toHaveBeenCalled();
  });

  it("usuário comum não ganha segundo teste pelo código, nem com variação de Gmail", async () => {
    expect((await trialByCode("ana.lima@gmail.com")).status).toBe(200);
    for (const e of ["ana.lima@gmail.com", "analima@gmail.com", "ana.lima+2@googlemail.com"]) {
      const r = await trialStart(req({ email: e }));
      expect(r.status).toBe(403);
    }
  });

  it("quem já usou o teste NÃO é tratado como assinante nas rotas do teste", async () => {
    google("ana@gmail.com");
    await trialGoogle(req({ credential: "t" }));
    const r = await trialStart(req({ email: "ana@gmail.com" }));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: "used" });
  });

  it.each(["canceled", "refunded", "chargeback"] as const)("ex-assinante (%s) não entra e não ganha teste", async (status) => {
    await setMemberStatus("ex@x.com", status, status);
    google("ex@x.com");
    const r = await trialGoogle(req({ credential: "t" }));
    expect(r.status).toBe(403);
    expect(await r.json()).toMatchObject({ code: "member" });
    expect(startSession).not.toHaveBeenCalled();
  });

  it("e-mail fora de ADMIN_EMAILS e sem assinatura começa o teste normalmente", async () => {
    env.adminEmails = ["chefe@x.com"];
    google("nova@x.com");
    const r = await trialGoogle(req({ credential: "t" }));
    expect(r.status).toBe(200);
    expect((await getMember("nova@x.com"))?.status).toBe("trial");
  });

  it("código errado não abre sessão nem para admin", async () => {
    env.adminEmails = ["chefe@x.com"];
    await trialStart(req({ email: "chefe@x.com" }));
    const wrong = lastCode === "000000" ? "111111" : "000000";
    const r = await trialVerify(req({ email: "chefe@x.com", code: wrong }));
    expect(r.status).toBe(401);
    expect(startSession).not.toHaveBeenCalled();
  });
});
