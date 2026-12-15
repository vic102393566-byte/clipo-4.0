import { describe, expect, it } from "vitest";
import { isCronRequest } from "@/lib/cron-auth";

const req = (auth?: string) => new Request("http://localhost/api/cron/social", { headers: auth ? { authorization: auth } : {} });

describe("chave dos crons", () => {
  it("aceita só o Bearer exato", () => {
    expect(isCronRequest(req("Bearer s3cr3t-value"), "s3cr3t-value")).toBe(true);
    expect(isCronRequest(req("Bearer s3cr3t-valu"), "s3cr3t-value")).toBe(false);
    expect(isCronRequest(req("s3cr3t-value"), "s3cr3t-value")).toBe(false);
    expect(isCronRequest(req(), "s3cr3t-value")).toBe(false);
  });
  it("sem CRON_SECRET no deploy, recusa tudo (inclusive 'Bearer ' vazio)", () => {
    expect(isCronRequest(req("Bearer "), "")).toBe(false);
    expect(isCronRequest(req("Bearer undefined"), undefined)).toBe(false);
  });
});
