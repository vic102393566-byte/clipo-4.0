import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db", async () => ({ db: (await import("../helpers/memory-db")).memoryDb() }));
vi.mock("@/lib/env", async () => ({ env: (await import("../helpers/env")).testEnv() }));
vi.mock("@/lib/session", () => ({ startSession: vi.fn(async () => {}), getSession: vi.fn(async () => null) }));

import { POST as authEmail } from "@/app/api/auth/email/route";
import { POST as authEmailVerify } from "@/app/api/auth/email/verify/route";
import { POST as trialStart } from "@/app/api/trial/start/route";
import { POST as trialVerify } from "@/app/api/trial/verify/route";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { emailCodeLoginEnabled } from "@/lib/login-methods";
import { setMemberStatus } from "@/lib/members";
import { startSession } from "@/lib/session";

// Option chosen for the launch: sign-in and free trial only with Google. On Vercel the e-mail
// code is closed unless AUTH_EMAIL_CODE=1 and a sender exist; the four e-mail routes refuse
// before reading the database, sending mail or opening a session.

const req = (body: unknown) => new Request("http://localhost/api/x", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": "203.0.113.9" } });
let fetched = 0;

beforeEach(() => {
  (db as unknown as { reset(): void }).reset();
  vi.mocked(startSession).mockClear();
  env.adminEmails = ["dono@x.com"];
  fetched = 0;
  vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    fetched++;
    return new Response("{}", { status: 200 });
  });
  vi.stubEnv("NODE_ENV", "production");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("login só com Google (produção e prévia)", () => {
  it("o código por e-mail fica desligado sem AUTH_EMAIL_CODE=1, mesmo com remetente configurado", () => {
    expect(emailCodeLoginEnabled({ NODE_ENV: "production" })).toBe(false);
    expect(emailCodeLoginEnabled({ NODE_ENV: "production", RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.com" })).toBe(false);
    expect(emailCodeLoginEnabled({ NODE_ENV: "production", AUTH_EMAIL_CODE: "1" })).toBe(false);
    expect(emailCodeLoginEnabled({ NODE_ENV: "production", AUTH_EMAIL_CODE: "1", RESEND_API_KEY: "re_x", EMAIL_FROM: "a@b.com" })).toBe(true);
    expect(emailCodeLoginEnabled({ NODE_ENV: "development" })).toBe(true);
  });

  it("as quatro rotas de e-mail recusam assinante, admin e visitante, sem e-mail nem sessão", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_x");
    vi.stubEnv("EMAIL_FROM", "Clipo <a@b.com>");
    env.resendKey = "re_x";
    env.emailFrom = "Clipo <a@b.com>";
    await setMemberStatus("ana@x.com", "active", "purchase_approved");
    for (const email of ["ana@x.com", "dono@x.com", "novo@gmail.com"]) {
      for (const [name, route, body] of [
        ["auth/email", authEmail, { email }],
        ["auth/email/verify", authEmailVerify, { email, code: "123456" }],
        ["trial/start", trialStart, { email }],
        ["trial/verify", trialVerify, { email, code: "123456" }],
      ] as const) {
        const r = await route(req(body));
        expect(r.status, `${name} ${email}`).toBe(403);
        expect(await r.json()).toMatchObject({ ok: false, method: "google" });
      }
    }
    expect(startSession).not.toHaveBeenCalled();
    expect(fetched).toBe(0);
    expect(await db.list("login_codes")).toEqual([]);
    expect(await db.list("trials")).toEqual([]);
  });
});
