import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { SignJWT } from "jose";
import { SEEDED, seedProjects } from "./fixtures";

// Same fake secret as playwright.config.ts: sessions are signed locally, no real login.
const SECRET = new TextEncoder().encode("e2e-secret-with-enough-entropy-0123456789");
const ADMIN = "e2e-admin@example.com";

async function signIn(ctx: BrowserContext, email: string, role: "member" | "admin") {
  const token = await new SignJWT({ uid: email, email, name: "E2E", role, amr: "google", sv: 2 }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setAudience("clipo:local").setExpirationTime("1h").sign(SECRET);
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

// with real local projects (long names without spaces, every format): the bug reported on Samsung phones
const PAGES = ["/dashboard", "/criar", "/projetos", "/projetos/e2e-p1", "/studio/e2e-p1/c0", "/agenda", "/conexoes", "/laboratorio", "/configuracoes", "/planos", "/admin"];
// simulated in Chromium (size, touch, user agent): not a replacement for testing on the real devices
const IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const ANDROID_UA = "Mozilla/5.0 (Linux; Android 14; SM-A155M) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const IPAD_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15";
const VIEWPORTS = [
  { name: "computador", width: 1366, height: 860 },
  // Android with a larger system font: Chrome applies it as page zoom (360 px at 130 % ≈ 277 px)
  { name: "android-fonte-grande-280", width: 280, height: 620, mobile: true, ua: ANDROID_UA },
  { name: "320", width: 320, height: 640, mobile: true, ua: ANDROID_UA },
  { name: "samsung-360", width: 360, height: 780, mobile: true, ua: ANDROID_UA },
  { name: "iphone-se-375", width: 375, height: 667, mobile: true, ua: IPHONE_UA },
  { name: "iphone-390", width: 390, height: 844, mobile: true, ua: IPHONE_UA },
  { name: "android-412", width: 412, height: 915, mobile: true, ua: ANDROID_UA },
  { name: "iphone-max-430", width: 430, height: 932, mobile: true, ua: IPHONE_UA },
  { name: "tablet-768", width: 768, height: 1024, mobile: true, ua: ANDROID_UA.replace(" Mobile", "") },
  { name: "ipad", width: 820, height: 1180, mobile: true, ua: IPAD_UA },
  { name: "celular-deitado", width: 844, height: 390, mobile: true, ua: IPHONE_UA },
];

/** The widest thing laid out on the page (catches a grid stretched by a long word even when nothing scrolls yet). */
const widest = () => {
  let max = 0;
  for (const el of Array.from(document.querySelectorAll<HTMLElement>("main *, body > div *"))) {
    const r = el.getBoundingClientRect();
    if (!r.width) continue;
    let inScroller = false;
    for (let p = el.parentElement; p; p = p.parentElement) {
      const o = getComputedStyle(p).overflowX;
      if (o !== "visible") {
        inScroller = true;
        break;
      }
    }
    if (!inScroller && getComputedStyle(el).position !== "fixed") max = Math.max(max, r.right);
  }
  return Math.round(max - window.innerWidth);
};

/** Touch targets on the cut cards that shrank below a finger (they used to be squeezed to ~19 px). */
const tinyActions = () =>
  Array.from(document.querySelectorAll<HTMLElement>("li.group\\/card button, li.group\\/card a[href]"))
    .filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && el.closest(".absolute") && (r.width < 32 || r.height < 32);
    })
    .map((el) => `${el.getAttribute("aria-label")} ${Math.round(el.getBoundingClientRect().width)}px`);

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
      await page.goto("/dashboard", { waitUntil: "networkidle" });
      await seedProjects(page);
      for (const path of PAGES) {
        await page.goto(path, { waitUntil: "networkidle" });
        // wait for the real content (projects come from IndexedDB after the first paint)
        if (path === "/projetos") await expect(page.getByText(SEEDED[0].name)).toBeVisible();
        if (path === "/projetos/e2e-p1") await expect(page.locator("li.group\\/card").first()).toBeVisible();
        await page.waitForTimeout(600);
        // compare with the device width, not innerWidth: on phones Chrome widens the layout viewport to
        // fit content that is too wide (innerWidth 697 on a 320 px screen), which is exactly the bug
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth) - vp.width;
        const laid = await page.evaluate(() => window.innerWidth);
        // name the outermost element that widened the page, to fix it from the failure message
        const culprit = laid === vp.width ? "" : await page.evaluate((w) => {
          const out: string[] = [];
          for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
            const r = el.getBoundingClientRect();
            if (r.right <= w + 1 || (el.parentElement && el.parentElement.getBoundingClientRect().right > w + 1)) continue;
            out.push(`<${el.tagName.toLowerCase()} class="${String(el.className).slice(0, 90)}"> ${Math.round(r.width)}px "${(el.textContent ?? "").trim().slice(0, 40)}"`);
          }
          return out.slice(0, 4).join(" | ");
        }, vp.width);
        expect(laid, `${path}: a página ficou mais larga que a tela e foi reduzida no ${vp.name}: ${culprit}`).toBe(vp.width);
        await page.screenshot({ path: info.outputPath(`${vp.name}${path.replace(/\//g, "-")}.png`), fullPage: true });
        expect(overflow, `${path} rola para o lado no ${vp.name}`).toBeLessThanOrEqual(1);
        expect(await page.evaluate(widest), `${path}: conteúdo mais largo que a tela no ${vp.name}`).toBeLessThanOrEqual(1);
        expect(await page.evaluate(cutOff), `${path}: botões cortados no ${vp.name}`).toEqual([]);
        if (path === "/projetos/e2e-p1") {
          expect(await page.evaluate(tinyActions), `botões dos cortes pequenos demais no ${vp.name}`).toEqual([]);
          // on touch screens the actions are visible without hover
          if (vp.mobile) await expect(page.locator("li.group\\/card").first().getByRole("button", { name: "Aprovar" })).toBeVisible();
          // the dialogs of a cut fit the screen (publish/schedule and watch)
          if (vp.width < 768) {
            for (const open of ["Publicar ou agendar", /^Assistir/]) {
              await page.locator("li.group\\/card").first().getByRole("button", { name: open }).click();
              const dialog = page.getByRole("dialog").last();
              await expect(dialog).toBeVisible();
              await page.waitForTimeout(500);
              const box = await dialog.boundingBox();
              expect(box && box.x >= -1 && box.x + box.width <= vp.width + 1, `${String(open)}: janela maior que a tela no ${vp.name}`).toBe(true);
              expect(await page.evaluate(() => window.innerWidth), `${String(open)}: página alargada no ${vp.name}`).toBe(vp.width);
              await page.screenshot({ path: info.outputPath(`${vp.name}-janela-${String(open).replace(/\W/g, "")}.png`) });
              await page.keyboard.press("Escape");
              await expect(dialog).toBeHidden();
            }
          }
        }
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

// Public pages (what visitors and Google's OAuth review see): no login, every screen size.
const PUBLIC = ["/", "/privacidade", "/termos", "/assinar", "/login", "/login?teste=1"];

test.describe("páginas públicas (verificação do Google)", () => {
  for (const vp of VIEWPORTS) {
    test(`abrem sem login e cabem na tela no ${vp.name}`, async ({ browser }, info) => {
      test.setTimeout(120_000);
      const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: vp.mobile ?? false, hasTouch: vp.mobile ?? false, ...(vp.ua ? { userAgent: vp.ua } : {}) });
      const page = await ctx.newPage();
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      for (const path of PUBLIC) {
        const res = await page.goto(path, { waitUntil: "networkidle" });
        expect(res?.status(), `${path} responde`).toBe(200);
        expect(new URL(page.url()).pathname, `${path} não redireciona para o login`).toBe(path.split("?")[0]);
        await page.waitForTimeout(300);
        expect(await page.evaluate(() => window.innerWidth), `${path}: página mais larga que a tela no ${vp.name}`).toBe(vp.width);
        expect((await page.evaluate(() => document.documentElement.scrollWidth)) - vp.width, `${path} rola para o lado no ${vp.name}`).toBeLessThanOrEqual(1);
        expect(await page.evaluate(widest), `${path}: conteúdo mais largo que a tela no ${vp.name}`).toBeLessThanOrEqual(1);
        await page.screenshot({ path: info.outputPath(`publica-${vp.name}${path.replace(/[/?=]/g, "-")}.png`), fullPage: true });
      }
      expect(errors).toEqual([]);
      await ctx.close();
    });
  }

  test("a página inicial explica o uso do Google e tem todos os links exigidos", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toContainText("Um vídeo bruto");
    for (const href of ["/login", "/login?teste=1", "/termos", "/privacidade", "/assinar"]) await expect(page.locator(`a[href="${href}"]`).first()).toBeAttached();
    await expect(page.locator('a[href="mailto:suporte-e2e@example.com"]').first()).toBeAttached();
    await expect(page.locator('a[href*="clipo.app"]')).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Como o Clipo usa sua Conta Google e o YouTube" })).toBeVisible();
    await expect(page.getByText("youtube.upload", { exact: true })).toBeVisible();
    await expect(page.getByText("youtube.readonly", { exact: true })).toBeVisible();
    await expect(page.getByText(/requisitos de Uso Limitado/).first()).toBeVisible();
    await page.goto("/privacidade");
    await expect(page.locator('a[href="https://developers.google.com/terms/api-services-user-data-policy"]').first()).toBeVisible();
    await expect(page.locator('a[href="https://security.google.com/settings/security/permissions"]')).toBeVisible();
    await expect(page.locator('a[href="https://www.youtube.com/t/terms"]')).toBeVisible();
    await expect(page.getByText(/including the Limited Use requirements/)).toBeVisible();
    // the privacy channel is the configured one (LGPD and Google's review need a real inbox)
    await expect(page.getByText(/exclusão dos seus dados pelo e-mail suporte-e2e@example\.com/)).toBeVisible();
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute("href", /\/privacidade$/);
    await page.goto("/termos");
    await expect(page.locator('a[href="https://www.youtube.com/t/terms"]')).toBeVisible();
  });

  test("Criar conta abre o teste grátis; quem já entrou vai direto para o painel", async ({ page, context }) => {
    await page.goto("/login?teste=1");
    await expect(page.getByRole("button", { name: "Começar teste grátis" })).toBeVisible();
    await page.goto("/login?compra=1&teste=1");
    await expect(page.getByRole("button", { name: "Começar teste grátis" })).toHaveCount(0);
    await signIn(context, ADMIN, "admin");
    await page.goto("/");
    await expect(page).toHaveURL(/\/dashboard$/);
  });
});

// The real publish screen (PublishDialog → PublishPanel) with a connected YouTube channel. The clip is marked as
// already saved in the cloud with the same signature the app computes, so the dialog goes straight to "ready";
// the accounts and the publish call are answered by the test (nothing reaches YouTube).
test.describe("publicação no YouTube: escolhas do criador", () => {
  test("pede visibilidade e conteúdo para crianças, sem resposta pré-marcada, e envia o que foi escolhido", async ({ browser }) => {
    test.setTimeout(120_000);
    const { renderSignature } = await import("../src/engine/renderCache");
    // the same migration the app applies when it reads a project (engine/store.ts migrateProject)
    const { migrateEdits } = await import("../src/engine/presets");
    const migrateProject = (p: { settings: Record<string, unknown>; clips: { edits: unknown }[] }) => ({ ...p, settings: { ...p.settings, editPreset: p.settings.editPreset ?? "viral" }, clips: p.clips.map((c) => ({ ...c, edits: migrateEdits(c.edits as never) })) });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await signIn(ctx, ADMIN, "admin");
    await ctx.addInitScript((k) => localStorage.setItem(k, "1"), `clipo-tour-v1:${ADMIN}`);
    const page = await ctx.newPage();
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await seedProjects(page);
    // every clip of the first project counts as already rendered at 720p
    const base = migrateProject(SEEDED[0] as never) as unknown as { clips: { id: string }[] };
    const marked = { ...SEEDED[0], clips: await Promise.all((SEEDED[0] as unknown as { clips: Record<string, unknown>[] }).clips.map(async (c, i) => ({ ...c, exportUrl: `r2://e2e/${c.id}.mp4`, exportQuality: "720", exportSig: await renderSignature(base as never, (base.clips[i] as never), "720") }))) };
    await page.evaluate(async (p) => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("clipo", 1);
        req.onsuccess = () => {
          const t = req.result.transaction("projects", "readwrite");
          t.objectStore("projects").put(p);
          t.oncomplete = () => (req.result.close(), resolve());
          t.onerror = () => reject(t.error);
        };
        req.onerror = () => reject(req.error);
      });
    }, marked);
    await page.route("**/api/social/accounts", (r) =>
      r.fulfill({ json: { configured: true, demo: false, accounts: [{ id: "yt_UCe2e", platform: "youtube", username: "canal", name: "Canal E2E", avatar: null, healthy: true }], plan: "Administrador", limit: null, used: 1, remaining: null, overLimit: [], networks: {} } }),
    );
    const sent: Record<string, unknown>[] = [];
    await page.route("**/api/social/publish", async (r) => {
      sent.push(JSON.parse(r.request().postData() ?? "{}"));
      await r.fulfill({ json: { post: { _id: "np_e2e", status: "publishing" }, record: {} } });
    });

    await page.goto("/projetos/e2e-p1", { waitUntil: "networkidle" });
    await page.locator("li.group\\/card").first().getByRole("button", { name: "Publicar ou agendar" }).click();
    const yt = page.getByTestId("youtube-options");
    await expect(yt).toBeVisible({ timeout: 30_000 });
    // nothing pre-selected: neither the visibility nor the "made for kids" answer
    for (const name of ["Público", "Não listado", "Privado"]) await expect(yt.getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "false");
    await expect(yt.getByRole("radio", { checked: true })).toHaveCount(0);
    const publishBtn = page.getByRole("button", { name: "Publicar agora" });
    await publishBtn.click();
    await expect(page.getByText("Escolha a visibilidade do vídeo no YouTube")).toBeVisible();
    await yt.getByRole("button", { name: "Não listado", exact: true }).click();
    await publishBtn.click();
    await expect(page.getByText("Responda se o vídeo é para crianças")).toBeVisible();
    expect(sent).toHaveLength(0);
    await yt.getByRole("radio", { name: "Sim, é para crianças" }).click();
    await expect(page.getByText("Responda se o vídeo é para crianças")).toHaveCount(0);
    await page.screenshot({ path: test.info().outputPath("publicar-youtube-escolhas.png"), fullPage: false });
    await publishBtn.click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ youtubePrivacy: "unlisted", youtubeMadeForKids: true, targets: [{ platform: "youtube", accountId: "yt_UCe2e" }] });
    await ctx.close();
  });
});

// TikTok Content Sharing Guidelines on the real publish screen. The account, its creator info and the publish
// call are answered by the test (nothing reaches TikTok).
test.describe("publicação no TikTok: diretrizes de compartilhamento", () => {
  test("apelido, privacidade da conta sem padrão, interações manuais, divulgação comercial e consentimento", async ({ browser }) => {
    test.setTimeout(120_000);
    const { renderSignature } = await import("../src/engine/renderCache");
    const { migrateEdits } = await import("../src/engine/presets");
    const migrateProject = (p: { settings: Record<string, unknown>; clips: { edits: unknown }[] }) => ({ ...p, settings: { ...p.settings, editPreset: p.settings.editPreset ?? "viral" }, clips: p.clips.map((c) => ({ ...c, edits: migrateEdits(c.edits as never) })) });
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    await signIn(ctx, ADMIN, "admin");
    await ctx.addInitScript((k) => localStorage.setItem(k, "1"), `clipo-tour-v1:${ADMIN}`);
    const page = await ctx.newPage();
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await seedProjects(page);
    const base = migrateProject(SEEDED[0] as never) as unknown as { clips: { id: string }[] };
    const marked = { ...SEEDED[0], clips: await Promise.all((SEEDED[0] as unknown as { clips: Record<string, unknown>[] }).clips.map(async (c, i) => ({ ...c, exportUrl: `r2://e2e/${c.id}.mp4`, exportQuality: "720", exportSig: await renderSignature(base as never, (base.clips[i] as never), "720") }))) };
    await page.evaluate(async (p) => {
      await new Promise<void>((resolve, reject) => {
        const req = indexedDB.open("clipo", 1);
        req.onsuccess = () => {
          const t = req.result.transaction("projects", "readwrite");
          t.objectStore("projects").put(p);
          t.oncomplete = () => (req.result.close(), resolve());
          t.onerror = () => reject(t.error);
        };
        req.onerror = () => reject(req.error);
      });
    }, marked);
    await page.route("**/api/social/accounts", (r) =>
      r.fulfill({ json: { configured: true, demo: false, accounts: [{ id: "tt_e2e", platform: "tiktok", username: "anatt", name: "Ana", avatar: null, healthy: true }], plan: "Administrador", limit: null, used: 1, remaining: null, overLimit: [], networks: {} } }),
    );
    let creatorCalls = 0;
    await page.route("**/api/social/tiktok/creator**", (r) => {
      creatorCalls++;
      return r.fulfill({ json: { creators: [{ accountId: "tt_e2e", nickname: "Ana no TikTok", avatar: null, privacyOptions: ["PUBLIC_TO_EVERYONE", "FOLLOWER_OF_CREATOR", "SELF_ONLY"], comment: true, duet: false, stitch: true, maxDurationSec: 600, canPost: true }] } });
    });
    const sent: Record<string, unknown>[] = [];
    await page.route("**/api/social/publish", async (r) => {
      sent.push(JSON.parse(r.request().postData() ?? "{}"));
      await r.fulfill({ json: { post: { _id: "np_tt", status: "publishing" }, record: {} } });
    });

    await page.goto("/projetos/e2e-p1", { waitUntil: "networkidle" });
    await page.locator("li.group\\/card").first().getByRole("button", { name: "Publicar ou agendar" }).click();
    const tt = page.getByTestId("tiktok-options");
    await expect(tt.getByTestId("tiktok-nickname")).toContainText("Ana no TikTok", { timeout: 30_000 });
    expect(creatorCalls).toBeGreaterThan(0);

    // privacy: only the account's options, nothing chosen
    const privacy = tt.getByLabel("Quem pode ver no TikTok");
    await expect(privacy).toHaveValue("");
    await expect(privacy.locator("option:not([disabled])")).toHaveText(["Todo mundo", "Seguidores", "Só eu"]);
    // interactions: none on; Duet greyed out (disabled in the account)
    await expect(tt.getByLabel("Permitir comentários")).not.toBeChecked();
    await expect(tt.getByLabel("Permitir Costura")).not.toBeChecked();
    await expect(tt.getByLabel(/Permitir Dueto/)).toBeDisabled();
    // commercial disclosure: off by default
    const disclose = tt.getByRole("switch", { name: "Divulgar conteúdo comercial" });
    await expect(disclose).toHaveAttribute("aria-checked", "false");
    const publishBtn = page.getByRole("button", { name: "Publicar agora" });
    await expect(publishBtn).toBeDisabled();
    await expect(page.getByTestId("tiktok-blocker")).toContainText("Escolha quem pode ver");

    await privacy.selectOption("SELF_ONLY");
    await tt.getByLabel("Permitir comentários").check();
    await expect(publishBtn).toBeEnabled();
    // disclosure on with nothing chosen: the button turns off and says why
    await disclose.click();
    await expect(publishBtn).toBeDisabled();
    await expect(tt.getByText("Você precisa indicar se o conteúdo promove você, um terceiro ou ambos.")).toBeVisible();
    // branded content cannot be private: with "Só eu" the option is off
    await expect(tt.getByLabel(/Conteúdo de marca/)).toBeDisabled();
    await privacy.selectOption("PUBLIC_TO_EVERYONE");
    await tt.getByLabel(/Conteúdo de marca/).check();
    await expect(tt.getByText("Seu vídeo será rotulado como “Parceria paga”.")).toBeVisible();
    await expect(privacy.locator('option[value="SELF_ONLY"]')).toBeDisabled();
    await expect(tt.getByTestId("tiktok-consent")).toContainText("Política de Conteúdo de Marca");
    await expect(tt.getByTestId("tiktok-consent")).toContainText("Confirmação de Uso de Música");
    await expect(tt.getByTestId("tiktok-consent")).toContainText("alguns minutos");
    await page.screenshot({ path: test.info().outputPath("publicar-tiktok-diretrizes.png"), fullPage: true });
    expect(sent).toHaveLength(0);

    await publishBtn.click();
    await expect.poll(() => sent.length).toBe(1);
    expect(sent[0]).toMatchObject({ tiktokPrivacy: "PUBLIC_TO_EVERYONE", tiktok: { comment: true, duet: false, stitch: false, yourBrand: false, branded: true }, targets: [{ platform: "tiktok", accountId: "tt_e2e" }] });
    await expect(page.getByTestId("published-note")).toContainText("No TikTok, pode levar alguns minutos");
    await ctx.close();
  });
});

// Content-Security-Policy in report-only mode: the browser would report anything the policy blocks. Every
// page of the app (public, login, payments, editor, publishing) must load with zero reports before the
// policy can ever be enforced.
test.describe("Content-Security-Policy (relatório)", () => {
  test("nenhuma violação nas páginas públicas, no login, nos planos, no editor e na publicação", async ({ browser }) => {
    test.setTimeout(240_000);
    const ctx = await browser.newContext();
    const violations: string[] = [];
    const watch = (page: Page) => {
      page.on("console", (m) => {
        const t = m.text();
        if (/Content Security Policy|\[Report Only\]/i.test(t)) violations.push(`${page.url()} → ${t.slice(0, 300)}`);
      });
      page.on("request", (r) => {
        if (r.url().includes("/api/csp-report")) violations.push(`relatório enviado: ${(r.postData() ?? "").slice(0, 300)}`);
      });
    };
    const anon = await ctx.newPage();
    watch(anon);
    const head = await anon.goto("/", { waitUntil: "networkidle" });
    expect(head?.headers()["content-security-policy-report-only"]).toContain("default-src 'self'");
    for (const path of ["/privacidade", "/termos", "/login", "/login?teste=1", "/planos"]) {
      await anon.goto(path, { waitUntil: "networkidle" });
      await anon.waitForTimeout(500);
    }
    await anon.close();

    await signIn(ctx, ADMIN, "admin");
    await ctx.addInitScript((k) => localStorage.setItem(k, "1"), `clipo-tour-v1:${ADMIN}`);
    const page = await ctx.newPage();
    watch(page);
    await page.goto("/dashboard", { waitUntil: "networkidle" });
    await seedProjects(page);
    for (const path of PAGES) {
      await page.goto(path, { waitUntil: "networkidle" });
      await page.waitForTimeout(800);
    }
    // the publish screen with a YouTube and a TikTok account (answered by the test)
    await page.route("**/api/social/accounts", (r) =>
      r.fulfill({ json: { configured: true, demo: false, accounts: [{ id: "yt_UCe2e", platform: "youtube", username: "canal", name: "Canal", avatar: null, healthy: true }, { id: "tt_e2e", platform: "tiktok", username: "anatt", name: "Ana", avatar: null, healthy: true }], plan: "Administrador", limit: null, used: 2, remaining: null, overLimit: [], networks: {} } }),
    );
    await page.route("**/api/social/tiktok/creator**", (r) => r.fulfill({ json: { creators: [{ accountId: "tt_e2e", nickname: "Ana", avatar: null, privacyOptions: ["SELF_ONLY"], comment: true, duet: true, stitch: true, maxDurationSec: 600, canPost: true }] } }));
    await page.goto("/projetos/e2e-p1", { waitUntil: "networkidle" });
    await page.locator("li.group\\/card").first().getByRole("button", { name: "Publicar ou agendar" }).click();
    await page.waitForTimeout(2500);
    await page.keyboard.press("Escape");
    // the editor plays and edits the clip
    await page.goto("/studio/e2e-p1/c0", { waitUntil: "networkidle" });
    await page.waitForTimeout(1500);
    expect(violations, violations.join("\n")).toEqual([]);
    await ctx.close();
  });
});
