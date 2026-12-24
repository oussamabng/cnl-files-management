// One file for the whole server, with its libraries inside. Only better-sqlite3 stays beside it: it contains compiled code.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { build } from "esbuild";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const { metafile } = await build({
  entryPoints: ["server/main.ts"],
  outfile: "dist/server.mjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  external: ["better-sqlite3", "pg-native"],
  // Some libraries still use require().
  banner: { js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);' },
  legalComments: "none",
  metafile: true,
  logLevel: "warning",
});

// The licences of everything that is distributed.
const inServer = Object.keys(metafile.inputs).flatMap((f) => /node_modules\/((?:@[^/]+\/)?[^/]+)/.exec(f)?.[1] ?? []);
const inWeb = Object.keys(pkg.devDependencies).filter(
  (n) => !/^(@biomejs|@playwright|@types|@vitejs|@tailwindcss\/vite|esbuild|knip|typescript|vite)/.test(n),
);
const names = [...new Set([...inServer, ...inWeb, "better-sqlite3", "scheduler"])].sort();
const text = names
  .filter((n) => existsSync(`node_modules/${n}`))
  .map((n) => {
    const file = readdirSync(`node_modules/${n}`).find((f) => /^licen[cs]e/i.test(f));
    const { version, license } = JSON.parse(readFileSync(`node_modules/${n}/package.json`, "utf8"));
    return `==== ${n} ${version} (${license}) ====\n${file ? readFileSync(`node_modules/${n}/${file}`, "utf8") : ""}`;
  });
writeFileSync("dist/LICENCES-TIERCES.txt", text.join("\n"));
console.log(`dist/server.mjs : ${names.length} bibliothèques, licences dans dist/LICENCES-TIERCES.txt`);
