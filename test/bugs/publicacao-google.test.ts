import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { supportEmail, supportPhrase, supportUrl } from "@/lib/support";
import { PRODUCTION_URL, siteUrl } from "@/lib/site-url";
import robots from "@/app/robots";
import sitemap from "@/app/sitemap";

// Production readiness for Google's OAuth verification: public pages, a real support
// channel, canonical links on the Clipo's own domain and the Search Console tag kept.

const root = path.resolve(__dirname, "../..");
const read = (p: string) => readFileSync(path.join(root, p), "utf8");

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = path.join(dir, name);
    return statSync(full).isDirectory() ? files(full) : /\.(ts|tsx)$/.test(name) ? [full] : [];
  });
}

describe("contato de suporte", () => {
  it("usa só o e-mail configurado e ignora valores inválidos", () => {
    expect(supportEmail({ NEXT_PUBLIC_SUPPORT_EMAIL: " Contato@Exemplo.com.br " })).toBe("contato@exemplo.com.br");
    expect(supportEmail({ NEXT_PUBLIC_SUPPORT_EMAIL: "não é e-mail" })).toBe("");
    expect(supportEmail({})).toBe("");
  });

  it("link do botão: WhatsApp primeiro, depois e-mail, e nada quando não há canal", () => {
    expect(supportUrl("Oi", { NEXT_PUBLIC_SUPPORT_WHATSAPP: "+55 (11) 99999-0000", NEXT_PUBLIC_SUPPORT_EMAIL: "a@b.com" })).toBe("https://wa.me/5511999990000?text=Oi");
    expect(supportUrl("Oi", { NEXT_PUBLIC_SUPPORT_EMAIL: "a@b.com" })).toBe("mailto:a@b.com");
    expect(supportUrl("Oi", {})).toBe("");
  });

  it("texto jurídico cita o canal real, sem inventar endereço", () => {
    expect(supportPhrase({ NEXT_PUBLIC_SUPPORT_EMAIL: "a@b.com" })).toBe("pelo e-mail a@b.com");
    expect(supportPhrase({ NEXT_PUBLIC_SUPPORT_WHATSAPP: "5511999990000" })).toBe("pelo WhatsApp +5511999990000");
    expect(supportPhrase({})).not.toMatch(/@/);
  });

  it("nenhuma página usa clipo.app (domínio de terceiros) nem outro domínio fixo", () => {
    const hits = files(path.join(root, "src"))
      .map((f) => [path.relative(root, f), readFileSync(f, "utf8")] as const)
      .filter(([, s]) => /suporte@clipo\.app|mailto:[^"'`]*clipo\.app|clipo-delta/.test(s))
      .map(([f]) => f);
    expect(hits).toEqual([]);
  });
});

describe("domínio canônico", () => {
  it("NEXT_PUBLIC_SITE_URL, depois o domínio de produção da Vercel, depois o endereço conhecido", () => {
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: "https://clipo-4-0.vercel.app/" })).toBe("https://clipo-4-0.vercel.app");
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: "clipo-4-0.vercel.app" })).toBe("https://clipo-4-0.vercel.app");
    expect(siteUrl({ NEXT_PUBLIC_SITE_URL: "lixo com espaço" })).toBe(PRODUCTION_URL);
    expect(siteUrl({})).toBe(PRODUCTION_URL);
  });

  it("o layout guarda a meta tag do Google Search Console e usa o domínio do Clipo", () => {
    const layout = read("src/app/layout.tsx");
    expect(layout).toContain(`verification: { google: "J7mN6n4hCaaelFXIN6ozAW0pWPOse7ILIuOCN08oFNE" }`);
    expect(layout).toContain("metadataBase: new URL(siteUrl())");
  });

  it("página inicial, privacidade e termos declaram o canônico", () => {
    expect(read("src/app/page.tsx")).toContain(`alternates: { canonical: "/" }`);
    expect(read("src/app/privacidade/page.tsx")).toContain(`canonical: "/privacidade"`);
    expect(read("src/app/termos/page.tsx")).toContain(`canonical: "/termos"`);
  });
});

describe("robots.txt e sitemap.xml", () => {
  const prev = { ...process.env };
  afterEach(() => {
    process.env = { ...prev };
  });

  it("produção: páginas públicas liberadas, app e API fora do índice", () => {
    process.env.VERCEL_ENV = "production";
    process.env.NEXT_PUBLIC_SITE_URL = "https://clipo-4-0.vercel.app";
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.allow).toEqual(expect.arrayContaining(["/", "/privacidade", "/termos"]));
    expect(rule.disallow).toEqual(expect.arrayContaining(["/api/", "/dashboard", "/admin"]));
    expect(r.sitemap).toBe("https://clipo-4-0.vercel.app/sitemap.xml");
  });

  it("prévia e local: nada é indexado (usam o mesmo banco da produção)", () => {
    process.env.VERCEL_ENV = "preview";
    const r = robots();
    const rule = Array.isArray(r.rules) ? r.rules[0] : r.rules;
    expect(rule.disallow).toBe("/");
    expect(r.sitemap).toBeUndefined();
  });

  it("sitemap só lista páginas públicas no domínio de produção", () => {
    process.env.NEXT_PUBLIC_SITE_URL = "https://clipo-4-0.vercel.app";
    const urls = sitemap().map((e) => e.url);
    expect(urls).toEqual(["https://clipo-4-0.vercel.app/", "https://clipo-4-0.vercel.app/privacidade", "https://clipo-4-0.vercel.app/termos", "https://clipo-4-0.vercel.app/assinar"]);
  });
});

describe("retorno da Cakto no login", () => {
  it("o e-mail da compra é reconhecido mesmo com a letra s (expressão regular corrigida)", () => {
    const page = read("src/app/login/page.tsx");
    const src = page.match(/\/\^\[\^@\\s\][^/]+\$\//)?.[0];
    expect(src).toBeTruthy();
    const re = new RegExp(src!.slice(1, -1));
    expect(re.test("joao.silva@gmail.com")).toBe(true);
    expect(re.test("sem-arroba")).toBe(false);
  });
});
