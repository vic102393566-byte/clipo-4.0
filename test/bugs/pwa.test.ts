import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import manifest from "@/app/manifest";
import { installPlatform } from "@/components/pwa/InstallApp";

const root = process.cwd();
const png = (p: string) => {
  const b = fs.readFileSync(path.join(root, p));
  expect(b.subarray(1, 4).toString()).toBe("PNG");
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), colorType: b[25], bytes: b };
};

describe("PWA: manifesto", () => {
  const m = manifest();

  it("abre como aplicativo (standalone) no painel, em pt-BR, com a cor do Clipo", () => {
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/dashboard");
    expect(m.scope).toBe("/");
    expect(m.short_name).toBe("Clipo");
    expect(m.lang).toBe("pt-BR");
    expect(m.background_color).toBe("#0e0c0b");
    expect(m.theme_color).toBe("#0e0c0b");
  });

  it("tem ícones 192 e 512, comuns e maskable, e todos existem no tamanho declarado", () => {
    const icons = m.icons ?? [];
    for (const purpose of ["any", "maskable"]) {
      for (const size of [192, 512]) {
        const icon = icons.find((i) => i.purpose === purpose && i.sizes === `${size}x${size}`);
        expect(icon, `${purpose} ${size}`).toBeTruthy();
        const file = png(path.join("public", icon!.src));
        expect([file.w, file.h]).toEqual([size, size]);
      }
    }
  });

  it("atalhos apontam para telas que existem", () => {
    for (const s of m.shortcuts ?? []) expect(fs.existsSync(path.join(root, "src/app/(app)", s.url, "page.tsx")), s.url).toBe(true);
  });
});

describe("PWA: ícones com fundo preto (a claquete branca não some em fundo branco)", () => {
  // the corners of every icon are opaque near-black: decode the first pixel through sharp
  it.each(["public/pwa/icon-192.png", "public/pwa/icon-512.png", "public/pwa/maskable-192.png", "public/pwa/maskable-512.png", "src/app/apple-icon.png", "src/app/icon.png"])("%s", async (p) => {
    const sharp = (await import("sharp")).default;
    const { data, info } = await sharp(path.join(root, p)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const px = (x: number, y: number) => Array.from(data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 4));
    for (const [x, y] of [[0, 0], [info.width - 1, 0], [0, info.height - 1], [info.width - 1, info.height - 1]]) {
      const [r, g, b, a] = px(x, y);
      expect(a).toBe(255);
      expect(Math.max(r, g, b)).toBeLessThan(24);
    }
    // the orange mark is still there (maskable icons keep it smaller, inside the safe zone)
    let orange = 0;
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 2] < 90) orange++;
    expect(orange / (info.width * info.height)).toBeGreaterThan(0.05);
  });
});

describe("PWA: service worker não guarda nada privado", () => {
  const sw = fs.readFileSync(path.join(root, "public/sw.js"), "utf8");
  const code = sw.replace(/\/\/.*$/gm, "");

  it("só intercepta navegações GET e só guarda a página offline", () => {
    expect(code).toMatch(/req\.mode !== "navigate"/);
    expect(code).toMatch(/req\.method !== "GET"/);
    // the only thing ever written to the cache is the offline page
    expect(code.match(/\.put\(|\.add\(|\.addAll\(/g)).toEqual([".add("]);
    expect(code).toMatch(/c\.add\(new Request\(OFFLINE/);
  });

  it("navegação vai sempre para a rede; o cache só responde quando não há internet", () => {
    expect(code).toMatch(/fetch\(req\)\.catch\(\(\) => caches\.match\(OFFLINE\)\)/);
    expect(code).not.toMatch(/caches\.match\(req/);
  });

  it("a página offline não mostra dados do usuário", () => {
    const html = fs.readFileSync(path.join(root, "public/offline.html"), "utf8");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/fetch|cookie|token/i);
  });
});

describe("PWA: quando mostrar “Instalar Clipo”", () => {
  const base = { touchPoints: 0, prompt: false, standalone: false };
  const UA = {
    androidChrome: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36",
    iphoneSafari: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    ipadOS: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
    macSafari: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15",
    windowsFirefox: "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
    instagram: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 350.0",
  };

  it("Android/Chrome/Edge no computador: usa o convite do navegador", () => {
    expect(installPlatform(UA.androidChrome, { ...base, prompt: true })).toBe("prompt");
  });
  it("iPhone e iPad: mostra o passo a passo do Safari", () => {
    expect(installPlatform(UA.iphoneSafari, base)).toBe("ios");
    expect(installPlatform(UA.ipadOS, { ...base, touchPoints: 5 })).toBe("ios");
  });
  it("Safari no Mac: Adicionar ao Dock", () => {
    expect(installPlatform(UA.macSafari, base)).toBe("safari-mac");
  });
  it("não aparece quando já está instalado, dentro do Instagram ou onde não dá para instalar", () => {
    expect(installPlatform(UA.androidChrome, { ...base, prompt: true, standalone: true })).toBeNull();
    expect(installPlatform(UA.iphoneSafari, { ...base, standalone: true })).toBeNull();
    expect(installPlatform(UA.instagram, base)).toBeNull();
    expect(installPlatform(UA.windowsFirefox, base)).toBeNull();
    expect(installPlatform(UA.androidChrome, base)).toBeNull();
  });
});

describe("Safari: limites de memória e tela ligada na exportação", async () => {
  const { deviceMemoryGb, isAppleMobile, keepScreenOn } = await import("@/lib/device");
  const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
  const IPAD = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";

  it("iPhone e iPad (sem deviceMemory) contam como pouca memória: 4K fica para o computador", () => {
    expect(isAppleMobile(IPHONE)).toBe(true);
    expect(isAppleMobile(IPAD, 5)).toBe(true);
    expect(isAppleMobile(IPAD, 0)).toBe(false);
    expect(deviceMemoryGb({ userAgent: IPHONE })).toBeLessThan(4);
    expect(deviceMemoryGb({ userAgent: IPAD, maxTouchPoints: 5 })).toBeLessThan(4);
    expect(deviceMemoryGb({ userAgent: IPAD, maxTouchPoints: 0 })).toBe(8);
    expect(deviceMemoryGb({ userAgent: IPHONE, deviceMemory: 6 })).toBe(6);
  });

  it("sem a API de tela ligada, não quebra", () => {
    expect(() => keepScreenOn()()).not.toThrow();
  });
});
