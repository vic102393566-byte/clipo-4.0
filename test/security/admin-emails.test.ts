import { describe, expect, it } from "vitest";
import { adminKey, isAdminEmail, parseAdminEmails } from "@/lib/admin-emails";

describe("ADMIN_EMAILS: leitura do valor", () => {
  it.each([
    ["a@x.com,b@y.com", ["a@x.com", "b@y.com"]],
    [" A@X.com , b@y.com ", ["a@x.com", "b@y.com"]],
    ["a@x.com;b@y.com", ["a@x.com", "b@y.com"]],
    ["a@x.com b@y.com", ["a@x.com", "b@y.com"]],
    ["a@x.com\nb@y.com\r\n", ["a@x.com", "b@y.com"]],
    ['"a@x.com"', ["a@x.com"]],
    ["'a@x.com', \"b@y.com\"", ["a@x.com", "b@y.com"]],
    ["Ana <a@x.com>", ["a@x.com"]],
    ["mailto:a@x.com", ["a@x.com"]],
    ["a@x.com,a@x.com", ["a@x.com"]],
    ["", []],
    [undefined, []],
    ["nao-e-email, @x.com, a@, a@x", []],
  ])("%j → %j", (raw, expected) => {
    expect(parseAdminEmails(raw)).toEqual(expected);
  });
});

describe("ADMIN_EMAILS: comparação", () => {
  const admins = parseAdminEmails("chefe.clipo@gmail.com, dono@empresa.com.br");

  it("reconhece o mesmo e-mail com maiúsculas e espaços", () => {
    expect(isAdminEmail("  Chefe.Clipo@Gmail.com ", admins)).toBe(true);
    expect(isAdminEmail("DONO@empresa.com.br", admins)).toBe(true);
  });

  it("Gmail: pontos, +tag e googlemail.com são a mesma caixa de entrada", () => {
    expect(isAdminEmail("chefeclipo@gmail.com", admins)).toBe(true);
    expect(isAdminEmail("c.h.e.f.e.clipo+app@googlemail.com", admins)).toBe(true);
  });

  it("outros domínios exigem o endereço exato (+tag pode ser outra caixa)", () => {
    expect(isAdminEmail("dono+x@empresa.com.br", admins)).toBe(false);
    expect(isAdminEmail("d.ono@empresa.com.br", admins)).toBe(false);
  });

  it("não confunde endereços parecidos", () => {
    for (const e of ["chefe.clipo@gmail.com.evil.com", "chefe.clipo@gmail.co", "xchefeclipo@gmail.com", "dono@empresa.com", "", "chefe.clipo"]) {
      expect(isAdminEmail(e, admins)).toBe(false);
    }
  });

  it("lista vazia não reconhece ninguém", () => {
    expect(isAdminEmail("chefe.clipo@gmail.com", [])).toBe(false);
  });

  it("chave canônica só normaliza o Gmail", () => {
    expect(adminKey("A.B+c@GoogleMail.com")).toBe("ab@gmail.com");
    expect(adminKey("a.b+c@outlook.com")).toBe("a.b+c@outlook.com");
  });
});
