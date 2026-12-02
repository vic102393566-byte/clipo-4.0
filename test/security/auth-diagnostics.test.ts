import { afterEach, describe, expect, it, vi } from "vitest";
import { adminEmailsShape, logLoginDiagnostic } from "@/lib/auth-diagnostics";

afterEach(() => vi.unstubAllEnvs());

describe("diagnóstico de login (só Preview, sem dados pessoais)", () => {
  it("não escreve nada fora da Preview", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("VERCEL_ENV", "production");
    logLoginDiagnostic("access_denied");
    vi.stubEnv("VERCEL_ENV", "");
    logLoginDiagnostic("access_denied");
    expect(warn).not.toHaveBeenCalled();
  });

  it("na Preview, registra formato e flags — nunca e-mails nem segredos", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("ADMIN_EMAILS", '"chefe@empresa.com"; outra@empresa.com');
    vi.stubEnv("AUTH_SECRET", "segredo-super-secreto-123");
    vi.stubEnv("DATABASE_URL", "postgres://usuario:senha@host/db");
    logLoginDiagnostic("access_denied", { memberFound: false });
    const line = warn.mock.calls.map((c) => c.join(" ")).join("\n");
    expect(line).toContain("auth-diagnostic");
    expect(line).toContain('"hasQuotes":true');
    expect(line).toContain('"hasSemicolon":true');
    for (const secret of ["chefe@empresa.com", "outra@empresa.com", "empresa.com", "segredo-super-secreto", "senha", "usuario"]) {
      expect(line).not.toContain(secret);
    }
  });

  it("explica os erros comuns de ADMIN_EMAILS", () => {
    expect(adminEmailsShape(undefined, ["ADMIN_EMAIL"])).toMatchObject({ defined: false, entries: 0, similarNames: ["ADMIN_EMAIL"] });
    expect(adminEmailsShape("a@x.com,b@y.com", [])).toMatchObject({ entries: 2, invalidEntries: 0, hasQuotes: false });
    expect(adminEmailsShape("a@x.com b@y.com", [])).toMatchObject({ entries: 1, invalidEntries: 1, hasSpaceInsideEntry: true });
    expect(adminEmailsShape("'a@x.com'", [])).toMatchObject({ entries: 1, invalidEntries: 1, hasQuotes: true });
    expect(adminEmailsShape("a@x.com\nb@y.com", [])).toMatchObject({ hasNewline: true });
  });
});
