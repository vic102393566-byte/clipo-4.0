import { describe, expect, it } from "vitest";
import { safeNextPath } from "@/lib/safe-redirect";

describe("redirecionamento depois do login (?next=)", () => {
  it.each(["/dashboard", "/projetos/abc?aba=cortes", "/studio/p1/c2#legenda", "/conexoes?conectado=tiktok"])("mantém caminho interno %s", (next) => {
    expect(safeNextPath(next, "/dashboard")).toBe(next);
  });

  it.each([
    "//evil.com",
    "//evil.com/dashboard",
    "/\\evil.com",
    "/\\/evil.com",
    "\\\\evil.com",
    "https://evil.com",
    "http:evil.com",
    "javascript:alert(1)",
    "evil.com",
    "/\t/evil.com",
    "/\n/evil.com",
    "",
    "x".repeat(3000),
  ])("recusa destino externo ou malformado %j", (next) => {
    expect(safeNextPath(next, "/dashboard")).toBe("/dashboard");
  });

  it("recusa valores que não são texto", () => {
    expect(safeNextPath(undefined, "/criar")).toBe("/criar");
    expect(safeNextPath(["/a"], "/criar")).toBe("/criar");
  });
});
