// Makes release/CNL-Drive-<version>-windows-x64.zip: everything the main computer needs, installed without internet.
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import { pipeline } from "node:stream/promises";
import yauzl from "yauzl";
import yazl from "yazl";

/** The official Node.js, checked against the fingerprint published on nodejs.org. Change both together. */
const NODE = { version: "26.15.1", sha256: "d2547f11d5f9b9d227c73ae32ce7c47ea9acfdf1fe77421268909c5e0c37de1e" };

const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const folder = `CNL-Drive-${version}`;
const target = `release/${folder}-windows-x64.zip`;
mkdirSync("release", { recursive: true });

async function officialNode() {
  const name = `node-v${NODE.version}-win-x64.zip`;
  const path = join("release", name);
  if (!existsSync(path)) {
    const res = await fetch(`https://nodejs.org/dist/v${NODE.version}/${name}`);
    if (!res.ok) throw new Error(`nodejs.org : ${res.status}`);
    writeFileSync(path, Buffer.from(await res.arrayBuffer()));
  }
  const found = createHash("sha256").update(readFileSync(path)).digest("hex");
  if (found !== NODE.sha256) throw new Error(`L'empreinte de ${name} n'est pas la bonne : ${found}`);
  return path;
}

/** Only the engine and its licence: npm is of no use there. */
async function extract(path, wanted) {
  const zip = await yauzl.openPromise(path);
  const out = {};
  for await (const entry of zip.eachEntry()) {
    const name = basename(entry.fileName);
    if (!wanted.includes(name) || entry.fileName.split("/").length !== 2) continue;
    const chunks = [];
    for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk);
    out[name] = Buffer.concat(chunks);
  }
  return out;
}

const zip = new yazl.ZipFile();
async function addFolder(from, to, keep = () => true) {
  for (const entry of await readdir(from, { withFileTypes: true, recursive: true })) {
    const path = join(entry.parentPath, entry.name);
    const name = relative(from, path).replaceAll("\\", "/");
    if (entry.isFile() && keep(name)) zip.addFile(path, `${folder}/${to}${name}`);
  }
}

const node = await extract(await officialNode(), ["node.exe", "LICENSE"]);
zip.addBuffer(node["node.exe"], `${folder}/node.exe`);
zip.addBuffer(node.LICENSE, `${folder}/LICENCE-NODEJS.txt`);
await addFolder("dist", "");
await addFolder("deploy/windows", "");
await addFolder(
  "node_modules/better-sqlite3",
  "node_modules/better-sqlite3/",
  (n) => /^(lib\/|package\.json|LICENSE)/.test(n) || n === "prebuilds/win32-x64.node",
);
await addFolder("docs", "docs/");
zip.addFile(".env.example", `${folder}/.env.example`);
zip.end();
await pipeline(zip.outputStream, createWriteStream(target));

const hash = createHash("sha256");
for await (const chunk of createReadStream(target)) hash.update(chunk);
const digest = hash.digest("hex");
writeFileSync(`${target}.sha256`, `${digest}  ${basename(target)}\n`);
console.log(`${target} (${Math.round((await readFile(target)).length / 1e6)} Mo)\nSHA-256 : ${digest}`);
