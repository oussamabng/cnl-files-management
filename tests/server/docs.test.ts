// The documentation follows the code: every route is described, and every link leads somewhere.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { Router } from "../../server/http/router.ts";
import { registerRoutes } from "../../server/routes/index.ts";
import { type Any, start } from "./helpers.ts";

test("API.md décrit toutes les routes, et seulement elles", async () => {
  const real: string[] = [];
  class Recorder extends Router {
    override on(method: "GET" | "POST" | "PUT" | "DELETE", path: string) {
      real.push(`${method} ${path}`);
    }
  }
  const a = await start();
  registerRoutes(new Recorder(), a.app, {} as Any);
  await a.end();
  const written = [...readFileSync("docs/API.md", "utf8").matchAll(/^\| `((?:GET|POST|PUT|DELETE) [^`]+)`/gm)].map((m) => m[1]);
  assert.deepEqual(written.sort(), real.sort());
});

const slug = (title: string) =>
  title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s/g, "-");

test("les liens de la documentation mènent quelque part", () => {
  const pages = [
    "README.md",
    "SECURITY.md",
    "CHANGELOG.md",
    ...readdirSync("docs")
      .filter((f) => f.endsWith(".md"))
      .map((f) => `docs/${f}`),
  ];
  for (const page of pages)
    for (const [, link = ""] of readFileSync(page, "utf8").matchAll(/\]\(([^)]+)\)/g)) {
      if (/^https?:/.test(link)) continue;
      const [path = "", anchor] = link.split("#");
      const target = path ? join(dirname(page), path) : page;
      assert.ok(existsSync(target), `${page} → ${link}`);
      if (anchor) {
        const titles = [...readFileSync(target, "utf8").matchAll(/^#+ (.+)$/gm)].map((m) => slug(m[1] ?? ""));
        assert.ok(titles.includes(decodeURIComponent(anchor)), `${page} → ${link}`);
      }
    }
});
