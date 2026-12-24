import { networkInterfaces } from "node:os";
import type { App } from "../app.ts";
import { getSetting, setSetting } from "../db/settings.ts";
import type { Router } from "../http/router.ts";
import { optional } from "../validate.ts";

export function settingsRoutes(r: Router, app: App): void {
  r.on("GET", "/api/settings", "DATA_MANAGE", () => ({
    org: getSetting(app.db, "org"),
    dataDir: app.config.dataDir,
    addresses: addresses(app.config.port, !!app.config.tls),
    secure: !!app.config.tls,
  }));
  r.on("PUT", "/api/settings", "DATA_MANAGE", async (c) => {
    const org = optional((await c.json()).org, "Le nom de la structure", 120) ?? "";
    setSetting(app.db, "org", org);
    app.audit.write(c, "settings.update", null, `Nom de la structure : ${org || "aucun"}`);
  });
}

/** What the other computers of the office must type in their browser. */
export function addresses(port: number, secure: boolean): string[] {
  const usual = port === (secure ? 443 : 80) ? "" : `:${port}`;
  return Object.values(networkInterfaces())
    .flatMap((list) => list ?? [])
    .filter((n) => n.family === "IPv4" && !n.internal && !n.address.startsWith("169.254."))
    .map((n) => `${secure ? "https" : "http"}://${n.address}${usual}`);
}
