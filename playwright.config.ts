import { defineConfig } from "@playwright/test";

/** Each test starts its own server, with its own data. Needs "npm run build" first. */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  timeout: 15_000,
  use: { locale: "fr-FR", viewport: { width: 1366, height: 768 }, trace: "retain-on-failure" },
});
