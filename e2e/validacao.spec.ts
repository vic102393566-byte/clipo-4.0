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

const PAGES = ["/dashboard", "/criar", "/projetos", "/agenda", "/conexoes", "/configuracoes", "/planos", "/admin"];
const VIEWPORTS = [
  { name: "computador", width: 1366, height: 860 },
  { name: "celular", width: 390, height: 844 },
];

test.describe("responsividade", () => {
  for (const vp of VIEWPORTS) {
    test(`sem rolagem lateral nem erros de página no ${vp.name}`, async ({ browser }, info) => {
      test.setTimeout(240_000);
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.width < 500, hasTouch: vp.width < 500 });
      await signIn(ctx, ADMIN, "admin");
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      for (const path of PAGES) {
        await page.goto(path, { waitUntil: "networkidle" });
        await page.waitForTimeout(600);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        await page.screenshot({ path: info.outputPath(`${vp.name}${path.replace(/\//g, "-")}.png`) });
        expect(overflow, `${path} rola para o lado no ${vp.name}`).toBeLessThanOrEqual(1);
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
