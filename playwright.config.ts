import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  fullyParallel: false,
  // CI starts cold (each route compiles on first use): one retry there, reported as "flaky", never hidden
  retries: process.env.CI ? 1 : 0,
  reporter: "list",
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 180_000,
    reuseExistingServer: !process.env.CI,
    // fake values only: the tests check wiring, never real services
    env: {
      AUTH_SECRET: "e2e-secret-with-enough-entropy-0123456789",
      CAKTO_WEBHOOK_SECRET: "e2e-webhook-secret",
      ADMIN_EMAILS: "e2e-admin@example.com",
      NEXT_PUBLIC_CAKTO_CHECKOUT_URL: "https://pay.cakto.com.br/e2e-criador",
      NEXT_PUBLIC_CAKTO_CHECKOUT_PRO: "https://pay.cakto.com.br/e2e-pro",
      NEXT_PUBLIC_CAKTO_CHECKOUT_AGENCIA: "https://pay.cakto.com.br/e2e-agencia",
      NEXT_PUBLIC_SUPPORT_EMAIL: "suporte-e2e@example.com",
    },
  },
});
