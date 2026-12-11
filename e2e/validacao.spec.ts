import { expect, test, type BrowserContext } from "@playwright/test";
import { SignJWT } from "jose";

// Same fake secret as playwright.config.ts: sessions are signed locally, no real login.
const SECRET = new TextEncoder().encode("e2e-secret-with-enough-entropy-0123456789");
const ADMIN = "e2e-admin@example.com";

async function signIn(ctx: BrowserContext, email: string, role: "member" | "admin") {
  const token = await new SignJWT({ uid: email, email, name: "E2E", role }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setAudience("clipo:local").setExpirationTime("1h").sign(SECRET);
  await ctx.addCookies([{ name: "clipo_session", value: token, domain: "localhost", path: "/" }]);
}
const cakto = (event: string, email: string) => ({ secret: "e2e-webhook-secret", event, data: { customer: { email }, offer: { id: "e2e" }, product: { name: "Clipo Pro" } } });

test.describe("pagamento (Cakto simulado) libera e bloqueia o acesso", () => {
  test("compra aprovada libera o plano; reembolso bloqueia", async ({ browser, request }) => {
    const email = `e2e-${Date.now()}@example.com`;
    const ctx = await browser.newContext();
    await signIn(ctx, email, "member");
    const page = await ctx.newPage();

    // sem assinatura: a sessão não vale
    expect((await page.request.get("/api/usage")).status()).toBe(401);

    expect((await request.post("/api/webhooks/cakto", { data: cakto("purchase_approved", email) })).status()).toBe(200);
    const usage = await (await page.request.get("/api/usage")).json();
    expect(usage.plan).toBe("pro");

    expect((await request.post("/api/webhooks/cakto", { data: cakto("refund", email) })).status()).toBe(200);
    // o acesso é revalidado (cache curto de 60 s no mesmo processo): a decisão sai do banco
    await expect.poll(async () => (await page.request.get("/api/usage")).status(), { timeout: 75_000, intervals: [5_000] }).toBe(401);
    await ctx.close();
  });
});

const PAGES = ["/dashboard", "/criar", "/projetos", "/agenda", "/conexoes", "/laboratorio", "/configuracoes", "/planos", "/admin"];
// simulated in Chromium (size, touch, user agent): not a replacement for testing on the real devices
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; SM-A155M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const IPAD_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const VIEWPORTS = [
  { name: "computador", width: 1366, height: 860 },
  { name: "celular", width: 390, height: 844, mobile: true, ua: IPHONE_UA },
  { name: "android-pequeno", width: 360, height: 740, mobile: true, ua: ANDROID_UA },
  { name: "iphone-se", width: 375, height: 667, mobile: true, ua: IPHONE_UA },
  { name: "ipad", width: 820, height: 1180, mobile: true, ua: IPAD_UA },
  { name: "tablet-android", width: 800, height: 1280, mobile: true, ua: ANDROID_UA.replace(" Mobile", "") },
  { name: "celular-deitado", width: 844, height: 390, mobile: true, ua: IPHONE_UA },
];

/** Buttons and links that fall outside the screen (cut off), ignoring horizontal carousels. */
const cutOff = () =>
  Array.from(document.querySelectorAll<HTMLElement>("button, a[href], [role=tab], input, select, textarea"))
    .filter((el) => {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === "hidden") return false;
      for (let p = el.parentElement; p; p = p.parentElement) {
        const o = getComputedStyle(p).overflowX;
        if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return false;
      }
      return r.left < -1 || r.right > window.innerWidth + 1;
    })
    .map((el) => (el.getAttribute("aria-label") || el.textContent || el.tagName).trim().slice(0, 40));

test.describe("responsividade", () => {
  for (const vp of VIEWPORTS) {
    test(`sem rolagem lateral nem erros de página no ${vp.name}`, async ({ browser }, info) => {
      test.setTimeout(240_000);
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile ?? false, hasTouch: vp.mobile ?? false, ...(vp.ua ? { userAgent: vp.ua } : {}) });
      await signIn(ctx, ADMIN, "admin");
      // the welcome tour is tested on its own below: here it would cover the pages
      await ctx.addInitScript((k) => localStorage.setItem(k, "1"), `clipo-tour-v1:${ADMIN}`);
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      for (const path of PAGES) {
        await page.goto(path, { waitUntil: "networkidle" });
        await page.waitForTimeout(600);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        await page.screenshot({ path: info.outputPath(`${vp.name}${path.replace(/\//g, "-")}.png`) });
        expect(overflow, `${path} rola para o lado no ${vp.name}`).toBeLessThanOrEqual(1);
        expect(await page.evaluate(cutOff), `${path}: botões cortados no ${vp.name}`).toEqual([]);
      }
      // tablets and phones held sideways use the icon rail: its last buttons stay reachable
      if (vp.width >= 768 && vp.width < 1024) {
        const rail = page.getByRole("complementary", { name: "Menu" });
        for (const name of ["Como usar o Clipo", "Alternar tema", "Sair"]) {
          const el = rail.getByRole("button", { name });
          await el.scrollIntoViewIfNeeded();
          await expect(el, `${name} no menu lateral (${vp.name})`).toBeInViewport();
        }
      }
      // phones: every destination of the "Mais" sheet is reachable on screen
      if (vp.width < 768) {
        await page.goto("/dashboard", { waitUntil: "networkidle" });
        await page.getByRole("button", { name: "Mais" }).click();
        await page.waitForTimeout(500);
        await page.screenshot({ path: info.outputPath(`${vp.name}-mais.png`) });
        for (const name of ["Como usar o Clipo", "Configurações"]) {
          const el = page.getByRole("dialog").getByText(name, { exact: false }).first();
          await el.scrollIntoViewIfNeeded();
          await expect(el, `${name} no menu Mais (${vp.name})`).toBeInViewport();
        }
      }
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }
});

test.describe("retorno da Cakto depois da compra", () => {
  test("/login?compra=1: sem oferta de teste, espera o webhook e então reconhece a assinatura", async ({ page, request }) => {
    const email = `e2e-compra-${Date.now()}@example.com`;
    await page.goto(`/login?compra=1&email=${encodeURIComponent(email)}`);
    await expect(page.getByRole("heading", { name: /Pagamento recebido/ })).toBeVisible();
    await expect(page.locator("#email")).toHaveValue(email);
    await expect(page.getByText("Teste grátis por 24 h")).toHaveCount(0);

    // o cliente chega antes do webhook: a mensagem explica a espera
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByText(/Ainda não recebemos da Cakto/)).toBeVisible();

    const criador = { secret: "e2e-webhook-secret", event: "purchase_approved", data: { customer: { email }, offer: { id: "e2e" }, product: { name: "Clipo Criador" } } };
    expect((await request.post("/api/webhooks/cakto", { data: criador })).status()).toBe(200);
    await page.getByRole("button", { name: "Entrar" }).click();
    await expect(page.getByText("Enviamos um código de 6 dígitos")).toBeVisible();
  });
});

test.describe("tutorial de boas-vindas", () => {
  test("aparece no primeiro acesso, avança, volta, pula, não reaparece e reabre pelo botão", async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 860 } });
    await signIn(ctx, ADMIN, "admin");
    const page = await ctx.newPage();
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    const tour = page.getByTestId("welcome-tour");
    await expect(tour).toBeVisible();
    await expect(tour.getByText("1 de 8")).toBeVisible();
    await expect(tour.getByRole("heading", { name: "Crie um projeto e envie seu vídeo" })).toBeVisible();
    await tour.getByRole("button", { name: "Avançar" }).click();
    await expect(tour.getByRole("heading", { name: "Gere cortes inteligentes" })).toBeVisible();
    await tour.getByRole("button", { name: "Voltar" }).click();
    await expect(tour.getByText("1 de 8")).toBeVisible();
    await tour.getByRole("button", { name: "Pular" }).click();
    await expect(tour).toBeHidden();

    await page.reload({ waitUntil: "networkidle" });
    await page.waitForTimeout(500);
    await expect(page.getByTestId("welcome-tour")).toHaveCount(0);

    await page.getByTestId("open-tour").click();
    await expect(tour).toBeVisible();
    for (let i = 0; i < 7; i++) await tour.getByRole("button", { name: "Avançar" }).click();
    await expect(tour.getByRole("heading", { name: "Teste grátis de 24 horas" })).toBeVisible();
    await expect(tour.getByText(/2 horas de vídeo/)).toBeVisible();
    await tour.getByRole("button", { name: "Começar a usar" }).click();
    await expect(tour).toBeHidden();
    await ctx.close();
  });
});

test.describe("aplicativo instalável (PWA)", () => {
  test("manifesto, ícones e service worker são servidos sem login e sem cache", async ({ request }) => {
    const m = await (await request.get("/manifest.webmanifest")).json();
    expect(m.display).toBe("standalone");
    expect(m.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
    for (const i of m.icons as { src: string }[]) expect((await request.get(i.src)).headers()["content-type"]).toContain("image/png");
    const sw = await request.get("/sw.js");
    expect(sw.status()).toBe(200);
    expect(sw.headers()["cache-control"]).toContain("no-store");
    expect((await request.get("/offline.html")).status()).toBe(200);
  });

  test("no iPhone, “Instalar Clipo” abre o passo a passo", async ({ browser }) => {
    const ctx = await browser.newContext({
      viewport: { width: 390, height: 844 },
      isMobile: true,
      hasTouch: true,
      userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
    });
    await signIn(ctx, ADMIN, "admin");
    await ctx.addInitScript((k) => localStorage.setItem(k, "1"), `clipo-tour-v1:${ADMIN}`);
    const page = await ctx.newPage();
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await page.getByRole("button", { name: "Mais" }).click();
    await page.getByRole("dialog", { name: "Mais opções" }).getByTestId("install-app").click();
    const guide = page.getByTestId("install-guide");
    await expect(guide).toBeVisible();
    await expect(guide).toContainText("Adicionar à Tela de Início");
    await ctx.close();
  });
});
