import { describe, expect, it, vi } from "vitest";
import config from "../../next.config";
import { POST as cspReport } from "@/app/api/csp-report/route";
import { CSP_DIRECTIVES, cspHeader, directivesFor } from "@/lib/csp";
import { originOnly, readReports } from "@/lib/csp-report";

describe("Content-Security-Policy (modo de relatório)", () => {
  it("vai em todas as respostas como Report-Only, sem tirar o frame-ancestors que já bloqueia", async () => {
    const all = (await config.headers!()).find((r) => r.source === "/:path*")!;
    const h = Object.fromEntries(all.headers.map((x) => [x.key.toLowerCase(), x.value]));
    expect(h["content-security-policy-report-only"]).toBe(cspHeader());
    expect(h["content-security-policy"]).toBe("frame-ancestors 'none'");
    expect(h["reporting-endpoints"]).toBe('csp="/api/csp-report"');
    expect(h["content-security-policy-report-only"]).toContain("report-uri /api/csp-report");
  });

  it("cobre o que o Clipo carrega: login Google, Drive, detector de rosto, transcrição no aparelho, R2 e Blob", () => {
    const has = (d: string, v: string) => expect(CSP_DIRECTIVES[d]).toContain(v);
    has("script-src", "https://accounts.google.com/gsi/client");
    has("style-src", "https://accounts.google.com/gsi/style");
    has("frame-src", "https://accounts.google.com");
    has("script-src", "https://apis.google.com");
    has("frame-src", "https://docs.google.com");
    has("script-src", "https://cdn.jsdelivr.net");
    has("connect-src", "https://storage.googleapis.com");
    has("connect-src", "https://huggingface.co");
    has("script-src", "'wasm-unsafe-eval'");
    has("connect-src", "https://*.r2.cloudflarestorage.com");
    has("media-src", "https://*.r2.cloudflarestorage.com");
    has("connect-src", "https://vercel.com/api/blob/");
    has("worker-src", "blob:");
    has("object-src", "'none'");
    // never the broad escape hatch outside `next dev`
    expect(CSP_DIRECTIVES["script-src"]).not.toContain("'unsafe-eval'");
    expect(directivesFor("production")["script-src"]).not.toContain("'unsafe-eval'");
    expect(directivesFor("development")["script-src"]).toContain("'unsafe-eval'");
  });

  it("relatório guarda só a diretiva e a origem (links assinados e tokens nunca vão para o log)", async () => {
    expect(originOnly("https://acc.r2.cloudflarestorage.com/u/abc/exports/x.mp4?X-Amz-Signature=segredo")).toBe("https://acc.r2.cloudflarestorage.com");
    expect(originOnly("inline")).toBe("inline");
    expect(originOnly("blob:https://clipo/123")).toBe("blob:");
    const legacy = readReports({ "csp-report": { "effective-directive": "connect-src", "blocked-uri": "https://evil.example/a?token=x", "document-uri": "https://clipo/projetos/p1?x=1" } });
    expect(legacy).toEqual([{ directive: "connect-src", blocked: "https://evil.example", page: "/projetos/p1", disposition: "report" }]);
    const modern = readReports([{ type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "https://cdn.example/i.png?sig=1", documentURL: "https://clipo/", disposition: "report" } }, { type: "deprecation", body: {} }]);
    expect(modern).toEqual([{ directive: "img-src", blocked: "https://cdn.example", page: "/", disposition: "report" }]);

    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const r = await cspReport(new Request("http://localhost/api/csp-report", { method: "POST", body: JSON.stringify({ "csp-report": { "effective-directive": "script-src", "blocked-uri": "https://x.example/s.js?k=segredo", "document-uri": "https://clipo/login" } }) }));
    expect(r.status).toBe(204);
    const logged = warn.mock.calls.flat().join(" ");
    expect(logged).toContain("script-src");
    expect(logged).not.toContain("segredo");
    warn.mockRestore();
  });

  it("a telemetria do MediaPipe, bloqueada de propósito, não polui o log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await cspReport(new Request("http://localhost/api/csp-report", { method: "POST", body: JSON.stringify({ "csp-report": { "effective-directive": "connect-src", "blocked-uri": "https://odml.pa.googleapis.com/v1/log", "document-uri": "https://clipo/studio/p/c" } }) }));
    expect(warn).not.toHaveBeenCalled();
    expect(CSP_DIRECTIVES["connect-src"].some((s) => s.includes("odml"))).toBe(false);
    warn.mockRestore();
  });

  it("corpo grande demais ou inválido é ignorado sem erro", async () => {
    expect((await cspReport(new Request("http://localhost/api/csp-report", { method: "POST", body: "x".repeat(20_000) }))).status).toBe(204);
    expect((await cspReport(new Request("http://localhost/api/csp-report", { method: "POST", body: "{nao é json" }))).status).toBe(204);
  });
});
