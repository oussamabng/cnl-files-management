// The web pages. The list of files is made once at the start: an address can only match a file of that list,
// so no path coming from the network is ever opened.
import { readdirSync, readFileSync } from "node:fs";
import type { ServerResponse } from "node:http";
import { extname, join, relative, sep } from "node:path";
import { decode } from "./router.ts";

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
};

/** Scripts only from this server. Inline styles are needed by the interface components (positions of menus). */
const PAGE_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

export function staticFiles(dir: string): (path: string, res: ServerResponse) => void {
  const files = new Map<string, string>();
  try {
    for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
      if (!entry.isFile()) continue;
      const file = join(entry.parentPath, entry.name);
      files.set(`/${relative(dir, file).split(sep).join("/")}`, file);
    }
  } catch {
    // Not built yet (tests, development): only the API answers.
  }
  const cache = new Map<string, Buffer>();
  return (path, res) => {
    const wanted = decode(path);
    const isFile = files.has(wanted);
    const name = isFile ? wanted : "/index.html"; // the application finds its own pages
    const file = files.get(name);
    if (!file || (!isFile && extname(wanted))) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Page introuvable.");
      return;
    }
    const content = cache.get(name) ?? readFileSync(file);
    cache.set(name, content);
    res.writeHead(200, {
      "Content-Type": TYPES[extname(name)] ?? "application/octet-stream",
      "Content-Length": content.length,
      "Content-Security-Policy": PAGE_CSP,
      "Cache-Control": name.startsWith("/assets/") ? "public, max-age=31536000, immutable" : "no-cache",
    });
    res.end(content);
  };
}
