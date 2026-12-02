import { describe, expect, it } from "vitest";
import { identityFromPayload } from "@/lib/google-id";

const base = { iss: "https://accounts.google.com", aud: "client", email: "ana@gmail.com", name: "Ana", picture: "https://x/p.png" };

describe("login com Google: e-mail verificado", () => {
  it("aceita e-mail verificado (booleano)", () => {
    expect(identityFromPayload({ ...base, email_verified: true })).toEqual({ email: "ana@gmail.com", name: "Ana", picture: "https://x/p.png" });
  });

  it('aceita e-mail verificado serializado como "true"', () => {
    expect(identityFromPayload({ ...base, email_verified: "true" })).toMatchObject({ email: "ana@gmail.com" });
  });

  it("recusa quando email_verified está AUSENTE (antes passava)", () => {
    expect(identityFromPayload({ ...base })).toBe("unverified");
  });

  it.each([false, "false", 1, null, "yes"])("recusa email_verified = %j", (v) => {
    expect(identityFromPayload({ ...base, email_verified: v })).toBe("unverified");
  });

  it("recusa token sem e-mail", () => {
    expect(identityFromPayload({ ...base, email: undefined, email_verified: true })).toBe("unverified");
    expect(identityFromPayload({ ...base, email: "  ", email_verified: true })).toBe("unverified");
  });
});
