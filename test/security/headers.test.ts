import { describe, expect, it } from "vitest";
import config from "../../next.config";

// Every page and API response carries the security headers (clickjacking, MIME sniffing, referrer).
describe("cabeçalhos de segurança", () => {
  it("todas as rotas: sem exibição em frame de outro site, sem sniffing de tipo e referrer restrito", async () => {
    const rules = await config.headers!();
    const all = rules.find((r) => r.source === "/:path*");
    const h = Object.fromEntries((all?.headers ?? []).map((x) => [x.key.toLowerCase(), x.value]));
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["x-content-type-options"]).toBe("nosniff");
    expect(h["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    // the Vercel Toolbar switch stays
    expect(h["x-vercel-skip-toolbar"]).toBe("1");
  });
});
