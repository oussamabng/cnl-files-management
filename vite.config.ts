import { cpSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const out = resolve(import.meta.dirname, "dist/web");

/** What PDF.js needs to show documents that do not contain their own letters (Arabic, old fonts). */
const pdfData: Plugin = {
  name: "pdf-data",
  apply: "build",
  closeBundle() {
    for (const dir of ["cmaps", "standard_fonts"])
      cpSync(resolve(import.meta.dirname, "node_modules/pdfjs-dist", dir), resolve(out, "pdf", dir), { recursive: true });
  },
};

export default defineConfig({
  root: "web",
  plugins: [react(), tailwindcss(), pdfData],
  resolve: { alias: { "@": resolve(import.meta.dirname, "web/src") } },
  // Chrome 109 is the last one that works on Windows 7. No inlined file: the security policy of the pages refuses them.
  build: {
    target: "chrome108",
    cssTarget: "chrome108",
    outDir: out,
    emptyOutDir: true,
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 900,
  },
  server: {
    port: 5173,
    proxy: { "/api": { target: "http://127.0.0.1:8080", changeOrigin: true, headers: { origin: "http://127.0.0.1:8080" } } },
  },
});
