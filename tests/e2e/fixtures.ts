import { join } from "node:path";
import { test as base, expect, type Page } from "@playwright/test";
import { ADMIN, type Server, start } from "../server/helpers.ts";

const WEB = join(import.meta.dirname, "../../dist/web");

/** `fresh`: a server nobody has used yet. `server`: with its administrator, already signed in the page. */
export const test = base.extend<{ fresh: Server; server: Server; problems: string[] }>({
  // biome-ignore lint/correctness/noEmptyPattern: the form Playwright expects
  fresh: async ({}, use) => {
    const server = await start(undefined, {}, WEB);
    await use(server);
    await server.end();
  },
  server: async ({ fresh, context }, use) => {
    await fresh.setup();
    const [name = "", value = ""] = fresh.cookie().split("=");
    await context.addCookies([{ name, value, url: fresh.url }]);
    await use(fresh);
  },
  // An error in the console, or anything the security policy refuses, makes the test fail.
  problems: [
    async ({ page }, use) => {
      const problems: string[] = [];
      page.on("pageerror", (e) => problems.push(e.message));
      page.on("console", (m) => {
        // The browser itself writes a line for every answer that is not 200, and those are tested elsewhere.
        if (m.type() === "error" && !/Failed to load resource/.test(m.text())) problems.push(m.text());
      });
      await use(problems);
      expect(problems).toEqual([]);
    },
    { auto: true },
  ],
});

export async function signIn(page: Page, server: Server, login = ADMIN.email, password = ADMIN.password) {
  await page.goto(server.url);
  await page.getByLabel("Identifiant ou adresse e-mail").fill(login);
  await page.getByLabel("Mot de passe", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Se connecter" }).click();
}

export { expect };
