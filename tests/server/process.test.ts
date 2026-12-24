// The program as it really runs: its own process, its settings file, HTTPS.
import assert from "node:assert/strict";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { request } from "node:https";
import { join } from "node:path";
import { test } from "node:test";
import { temp } from "./helpers.ts";

const MAIN = "server/main.ts";
const run = (args: string[]) => spawnSync(process.execPath, [MAIN, ...args], { encoding: "utf8" });

test("commandes : code d'installation, sauvegarde, erreurs claires", () => {
  const dir = temp();
  const file = join(dir, "reglages.env");
  writeFileSync(file, `CNL_DATA_DIR=${join(dir, "données")}\n`);
  assert.match(run(["setup-code", "--config", file]).stdout, /^[A-Z0-9]{4}(-[A-Z0-9]{4}){2}\s*$/);
  assert.match(run(["backup", "--config", file]).stdout, /Sauvegarde terminée et vérifiée/);
  const admin = run(["reset-admin", "--config", file]);
  assert.equal(admin.status, 1);
  assert.match(admin.stdout, /Aucun super administrateur/);
  assert.equal(run(["n'importe quoi", "--config", file]).status, 1);
  writeFileSync(file, "CNL_PORT=beaucoup\n");
  const bad = run(["start", "--config", file]);
  assert.equal(bad.status, 1);
  assert.match(bad.stderr, /CNL_PORT doit être un nombre entier/);
});

const openssl = spawnSync("openssl", ["version"]).status === 0;
test("HTTPS : cookie réservé à HTTPS, et arrêt propre", { skip: !openssl }, async () => {
  const dir = temp();
  const [key, cert] = [join(dir, "cle.pem"), join(dir, "certificat.pem")];
  const subject = ["-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"];
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-keyout", key, "-out", cert, ...subject],
    { stdio: "ignore" },
  );
  const env = {
    ...process.env,
    CNL_DATA_DIR: join(dir, "data"),
    CNL_PORT: "0",
    CNL_HOST: "127.0.0.1",
    CNL_TLS_CERT: cert,
    CNL_TLS_KEY: key,
  };
  const server = spawn(process.execPath, [MAIN, "start"], { env });
  try {
    let output = "";
    for await (const chunk of server.stdout) {
      output += chunk;
      if (output.includes("Code à donner")) break;
    }
    const port = /https:\/\/localhost:(\d+)/.exec(output)?.[1];
    const code = /écran : (\S+)/.exec(output)?.[1];
    const body = JSON.stringify({ code, firstName: "A", lastName: "B", email: "admin.x", password: "Trois-mots-rares" });
    const headers = { "x-cnl-drive": "1", "content-length": Buffer.byteLength(body) };
    const answer = await new Promise<{ status?: number; cookie: string; hsts?: string }>((resolve, reject) => {
      const r = request(
        `https://localhost:${port}/api/setup`,
        { method: "POST", family: 4, ca: readFileSync(cert), headers },
        (res) => {
          res.resume();
          resolve({
            status: res.statusCode,
            cookie: res.headers["set-cookie"]?.[0] ?? "",
            hsts: res.headers["strict-transport-security"],
          });
        },
      );
      r.on("error", reject);
      r.end(body);
    });
    assert.equal(answer.status, 200);
    assert.match(answer.cookie, /^__Host-cnl_session=.*; Secure/);
    assert.equal(answer.hsts, "max-age=31536000");
  } finally {
    server.kill("SIGTERM");
  }
  if (process.platform !== "win32") assert.equal(await new Promise((r) => server.on("exit", r)), 0);
});
