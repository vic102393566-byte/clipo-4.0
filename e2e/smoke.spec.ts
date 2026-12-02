import { expect, test } from "@playwright/test";

test("login page loads with e-mail sign-in", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/login");
  await expect(page.locator('input[type="email"]').first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("plans keep prices and open each Cakto checkout", async ({ page }) => {
  await page.goto("/assinar");
  for (const [name, price, slug] of [
    ["Criador", "47", "e2e-criador"],
    ["Pro", "97", "e2e-pro"],
    ["Agência", "197", "e2e-agencia"],
  ]) {
    await expect(page.getByText(name, { exact: true }).first()).toBeVisible();
    await expect(page.getByText(price, { exact: true }).first()).toBeVisible();
    await expect(page.locator(`a[href="https://pay.cakto.com.br/${slug}"]`)).toHaveCount(1);
  }
});

test("private API requires a session", async ({ request }) => {
  expect((await request.get("/api/config")).status()).toBe(401);
});

test("Cakto webhook rejects a wrong secret", async ({ request }) => {
  const res = await request.post("/api/webhooks/cakto", {
    data: { secret: "wrong", event: "purchase_approved", data: { customer: { email: "e2e@example.com" } } },
  });
  expect(res.status()).toBe(401);
});
