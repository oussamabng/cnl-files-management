import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import { resetAdmin } from "../../server/cli.ts";
import { ConfigError, loadConfig } from "../../server/config.ts";
import { daysAgo, one, run } from "../../server/db/query.ts";
import { SETUP_FILE } from "../../server/security/setup-code.ts";
import { ADMIN, type Any, PASSWORD, send, start, withServer } from "./helpers.ts";

test("première installation : le code du serveur est nécessaire, une seule fois", async () => {
  const a = await start();
  try {
    const file = join(a.dir, SETUP_FILE);
    assert.equal(readFileSync(file, "utf8").trim(), a.setupCode);
    assert.equal((await a.ok("GET", "/api/state")).needsSetup, true);
    assert.equal((await a.call("POST", "/api/setup", { ...ADMIN })).status, 403, "sans code");
    assert.equal((await a.call("POST", "/api/setup", { ...ADMIN, code: "AAAA-AAAA-AAAA" })).status, 403);
    assert.equal((await a.call("POST", "/api/imports", "zip", { raw: true })).status, 403, "pas d'import sans code");
    assert.equal((await a.call("POST", "/api/setup", { ...ADMIN, password: "1234", code: a.setupCode })).status, 400);
    await a.ok("POST", "/api/setup/code", { code: a.setupCode?.toLowerCase().replace(/-/g, " ") });
    await a.setup();
    assert.ok(!existsSync(file), "le code est effacé");
    assert.equal((await a.call("POST", "/api/setup", { ...ADMIN, code: a.setupCode })).status, 403, "une seule fois");
    assert.equal((await a.ok("GET", "/api/state")).user.firstName, "Amina");
  } finally {
    await a.end();
  }
});

test(
  "connexion : essais limités, session vraiment terminée",
  withServer(async (a) => {
    const old = a.cookie();
    await a.ok("POST", "/api/logout");
    a.cookie(old);
    assert.equal((await a.call("GET", "/api/files")).status, 401, "l'ancien cookie ne marche plus");
    assert.equal((await a.ok("GET", "/api/state")).version, null, "la version n'est pas donnée à un inconnu");
    for (let i = 0; i < 5; i++)
      assert.equal((await a.call("POST", "/api/login", { email: ADMIN.email, password: "faux" })).status, 401);
    assert.equal((await a.call("POST", "/api/login", { email: ADMIN.email, password: ADMIN.password })).status, 429);
    // One password tried on many accounts, from the same computer.
    let last = 0;
    for (let i = 0; i < 30; i++) last = (await a.call("POST", "/api/login", { email: `inconnu${i}`, password: "x" })).status;
    assert.equal(last, 429);
  }),
);

test(
  "connexion : des essais envoyés tous en même temps sont comptés aussi",
  withServer(async (a) => {
    const tries = Array.from({ length: 40 }, () => a.call("POST", "/api/login", { email: ADMIN.email, password: "faux" }));
    const refused = (await Promise.all(tries)).filter((x) => x.status === 429);
    assert.equal(refused.length, 35, "cinq mots de passe seulement ont été vérifiés");
  }),
);

test(
  "le cookie est protégé, et une session expirée est refusée",
  withServer(async (a) => {
    const login = await a.call("POST", "/api/login", { email: "A.BENALI", password: ADMIN.password, remember: true });
    const cookie = login.headers["set-cookie"]?.[0] ?? "";
    assert.match(cookie, /^cnl_session=[\w-]{43}; Path=\/; HttpOnly; SameSite=Strict; Max-Age=2592000$/);
    const token = cookie.slice(12, 55);
    assert.ok(
      !JSON.stringify(a.db.prepare("SELECT * FROM sessions").all()).includes(token),
      "jamais écrit tel quel dans la base",
    );
    run(a.db, "UPDATE sessions SET expires_at = ?", daysAgo(0.001));
    assert.equal((await a.call("GET", "/api/files")).status, 401);
  }),
);

test(
  "changer son mot de passe ferme les autres sessions",
  withServer(async (a) => {
    const other = a.person();
    await other.ok("POST", "/api/login", { email: ADMIN.email, password: ADMIN.password });
    const next = "Quatre-lampes-bleues";
    assert.equal((await a.call("PUT", "/api/me/password", { current: "faux", next })).status, 400);
    assert.equal((await a.call("PUT", "/api/me/password", { current: ADMIN.password, next: "benali-benali-1" })).status, 400);
    await a.ok("PUT", "/api/me/password", { current: ADMIN.password, next });
    assert.equal((await a.call("GET", "/api/files")).status, 200, "la session actuelle continue");
    assert.equal((await other.call("GET", "/api/files")).status, 401);
  }),
);

test(
  "mot de passe donné par un autre : à changer avant toute chose",
  withServer(async (a) => {
    const role = await a.ok("POST", "/api/roles", { name: "Lecteur", permissions: ["FILES_VIEW"] });
    await a.ok("POST", "/api/users", {
      email: "karim",
      firstName: "Karim",
      lastName: "H",
      password: PASSWORD,
      roleIds: [role.id],
    });
    const karim = a.person();
    const { user } = await karim.ok("POST", "/api/login", { email: "karim", password: PASSWORD });
    assert.equal(user.mustChangePassword, true);
    const refused = await karim.call("GET", "/api/files");
    assert.deepEqual([refused.status, refused.data.code], [403, "PASSWORD_CHANGE_REQUIRED"]);
    assert.equal((await karim.call("PUT", "/api/me/password", { current: PASSWORD, next: PASSWORD })).status, 400, "pas le même");
    await karim.ok("PUT", "/api/me/password", { current: PASSWORD, next: "Fenetre-Orange-Vent" });
    assert.equal((await karim.call("GET", "/api/files")).status, 200);
  }),
);

test(
  "anciens comptes : bcrypt accepté puis converti, mot de passe faible à changer",
  withServer(async (a) => {
    const id = (await a.ok("GET", "/api/users"))[0].id;
    run(a.db, "UPDATE users SET password = ? WHERE id = ?", await bcrypt.hash("perles7", 10), id);
    const p = a.person();
    assert.equal((await p.ok("POST", "/api/login", { email: ADMIN.email, password: "perles7" })).user.mustChangePassword, true);
    assert.match(one<{ password: string }>(a.db, "SELECT password FROM users WHERE id = ?", id)?.password ?? "", /^scrypt\$/);
    assert.equal(
      (await p.call("POST", "/api/login", { email: ADMIN.email, password: "perles7" })).status,
      200,
      "toujours valable après conversion",
    );
  }),
);

test(
  "droits : chacun ne fait que ce que son rôle permet",
  withServer(async (a) => {
    const karim = await a.colleague("karim@x.dz", ["FILES_VIEW"]);
    assert.equal((await karim.call("GET", "/api/files")).status, 200);
    const refused = [
      ["GET", "/api/users"],
      ["GET", "/api/stats"],
      ["GET", "/api/audit"],
      ["GET", "/api/audit/export"],
      ["GET", "/api/settings"],
      ["PUT", "/api/settings"],
      ["GET", "/api/backups"],
      ["POST", "/api/backups"],
      ["PUT", "/api/backups/settings"],
      ["DELETE", "/api/backups/x"],
      ["POST", "/api/imports"],
      ["POST", "/api/imports/start"],
      ["DELETE", "/api/files/x"],
      ["PUT", "/api/files/x"],
      ["POST", "/api/files/move"],
      ["POST", "/api/folders"],
      ["POST", "/api/keywords"],
      ["POST", "/api/roles"],
      ["GET", "/api/roles"],
      ["GET", "/api/trash"],
      ["DELETE", "/api/trash"],
    ] as const;
    for (const [method, path] of refused)
      assert.equal((await karim.call(method, path, method === "GET" ? undefined : {})).status, 403, `${method} ${path}`);
    assert.equal((await karim.add({ name: "x.pdf" })).status, 403);
    const nobody = a.person();
    for (const [method, path] of refused)
      assert.equal(
        (await nobody.call(method, path, method === "GET" ? undefined : {})).status,
        401,
        `inconnu : ${method} ${path}`,
      );
  }),
);

test(
  "personne ne peut prendre plus de droits par la gestion des comptes",
  withServer(async (a) => {
    const chef = await a.colleague("chef", [
      "USERS_CREATE",
      "USERS_UPDATE",
      "USERS_DELETE",
      "ROLES_CREATE",
      "ROLES_UPDATE",
      "ROLES_DELETE",
    ]);
    const strong = await a.colleague("archiviste", ["DATA_MANAGE", "FILES_DELETE"]);
    const roles = await a.ok("GET", "/api/roles");
    const superRole = roles.find((r: Any) => r.locked).id;
    const amina = (await a.ok("GET", "/api/users")).find((u: Any) => u.email === ADMIN.email);
    const body = { firstName: "P", lastName: "Q", email: "archiviste", password: "Pirate-Pirate-99", roleIds: [strong.roleId] };

    assert.equal(
      (await chef.call("PUT", `/api/users/${strong.id}`, body)).status,
      403,
      "changer le mot de passe d'un compte plus fort",
    );
    assert.equal((await chef.call("DELETE", `/api/users/${strong.id}`)).status, 403);
    assert.equal((await chef.call("PUT", `/api/users/${amina.id}`, { ...body, roleIds: [chef.roleId] })).status, 403);
    assert.equal((await chef.call("DELETE", `/api/users/${amina.id}`)).status, 403);
    assert.equal(
      (await chef.call("POST", "/api/users", { ...body, email: "neuf" })).status,
      403,
      "créer un compte plus fort que soi",
    );
    assert.equal((await chef.call("POST", "/api/users", { ...body, email: "neuf", roleIds: [superRole] })).status, 403);
    const self = { ...body, email: "chef", password: undefined };
    assert.equal(
      (await chef.call("PUT", `/api/users/${chef.id}`, { ...self, roleIds: [chef.roleId, strong.roleId] })).status,
      403,
      "se donner un rôle",
    );
    assert.equal(
      (await chef.call("PUT", `/api/roles/${chef.roleId}`, { name: "Chef", permissions: ["DATA_MANAGE"] })).status,
      403,
      "se donner un droit",
    );
    assert.equal(
      (await chef.call("PUT", `/api/roles/${strong.roleId}`, { name: "Vide", permissions: [] })).status,
      403,
      "affaiblir un rôle plus fort",
    );
    assert.equal(
      (await chef.call("PUT", `/api/users/${chef.id}`, { ...self, password: PASSWORD, roleIds: [chef.roleId] })).status,
      400,
    );
    assert.equal((await strong.call("GET", "/api/backups")).status, 200, "son mot de passe n'a pas changé");

    assert.equal((await a.call("DELETE", `/api/users/${amina.id}`)).status, 400, "pas soi-même");
    assert.equal(
      (await a.call("PUT", `/api/users/${amina.id}`, { ...amina, roleIds: [chef.roleId] })).status,
      400,
      "dernier administrateur",
    );
    assert.equal((await a.call("PUT", `/api/roles/${superRole}`, { name: "X", permissions: [] })).status, 400);
    assert.equal((await a.call("DELETE", `/api/roles/${strong.roleId}`)).status, 400, "rôle utilisé");
  }),
);

test(
  "un droit retiré ou un compte supprimé s'arrête aussitôt",
  withServer(async (a) => {
    const karim = await a.colleague("karim", ["FILES_VIEW"]);
    await a.ok("PUT", `/api/roles/${karim.roleId}`, { name: "Rien", permissions: [] });
    assert.equal((await karim.call("GET", "/api/files")).status, 403);
    await a.ok("DELETE", `/api/users/${karim.id}`);
    assert.equal((await karim.call("GET", "/api/files")).status, 401);
  }),
);

test(
  "requêtes d'un autre site, faux nom, adresses piégées",
  withServer(async (a) => {
    const post = (headers: Record<string, string>) => a.call("POST", "/api/folders", { name: `D${Math.random()}` }, { headers });
    assert.equal((await post({ "x-cnl-drive": "" })).status, 403, "formulaire d'un autre site");
    assert.equal((await post({ origin: "http://pirate.example" })).status, 403);
    assert.equal((await post({ "sec-fetch-site": "cross-site" })).status, 403);
    assert.equal((await post({ origin: a.url })).status, 200);
    assert.equal((await send(`${a.url}/api/state`, "GET", { host: "pirate.example" })).status, 403, "DNS rebinding");
    for (const path of [
      "/%2e%2e/%2e%2e/package.json",
      "/..%5c..%5ccnl-drive.db",
      "/%00",
      "/assets/../../cnl-drive.db",
      "/%E0%A4%A",
      "/api/files/%E0%A4%A/content",
    ]) {
      const r = await a.call("GET", path);
      assert.ok([400, 404].includes(r.status), `${path} → ${r.status}`);
    }
    assert.equal((await a.call("DELETE", "/")).status, 405);
    assert.equal((await a.call("POST", "/api/folders", "[1,2]", { raw: true })).status, 400);
    assert.equal((await a.call("POST", "/api/folders", "{", { raw: true })).status, 400);
    assert.equal((await a.call("POST", "/api/folders", "x".repeat(2_100_000), { raw: true })).status, 413);
    assert.equal((await a.call("POST", "/api/folders", { name: { $ne: 1 }, parentId: ["x"] })).status, 400);
    assert.equal((await a.call("GET", `/api/files?keywords=${Array(60).fill("a").join(",")}`)).status, 400);
    const { headers } = await a.call("GET", "/api/state");
    assert.deepEqual(
      [headers["x-content-type-options"], headers["x-frame-options"], headers["cache-control"]],
      ["nosniff", "DENY", "no-store"],
    );
  }),
);

test(
  "documents piégés : programmes refusés, pages jamais exécutées, taille limitée",
  withServer(
    async (a) => {
      assert.equal((await a.add({ name: "facture.pdf.exe" })).status, 400);
      const html = await a.add({ name: "piege.html" }, "<script>alert(1)</script>");
      const got = await a.call("GET", `/api/files/${html.data.id}/content`);
      assert.match(got.headers["content-disposition"] ?? "", /^attachment/);
      assert.equal(got.headers["content-type"], "application/octet-stream");
      assert.match(String(got.headers["content-security-policy"]), /^sandbox/);
      assert.equal((await a.call("PUT", `/api/files/${html.data.id}`, { name: "x.exe" })).data.name, "x.exe.html");
      assert.equal((await a.add({ name: "gros.pdf" }, Buffer.alloc(1_100_000))).status, 413, "taille annoncée");
      assert.equal((await a.add({ name: "gros.pdf" }, Buffer.alloc(1_000_000))).status, 200);
      assert.equal(readdirSync(join(a.dir, "documents")).length, 2);
    },
    { CNL_MAX_UPLOAD_MB: "1" },
  ),
);

test(
  "journal : tout est noté, rien ne peut être changé",
  withServer(async (a) => {
    const doc = (await a.add({ name: "a.pdf" })).data;
    await a.call("GET", `/api/files/${doc.id}/content`);
    await a.call("GET", `/api/files/${doc.id}/content`, undefined, { headers: { range: "bytes=1-2" } });
    await a.call("POST", "/api/login", { email: "=cmd|calc", password: "x" });
    await a.ok("DELETE", `/api/files/${doc.id}`);
    const { items } = await a.ok("GET", "/api/audit");
    assert.deepEqual(items.map((x: Any) => x.action).reverse(), [
      "Création du premier administrateur",
      "Ajout d'un fichier",
      "Lecture d'un fichier",
      "Connexion refusée",
      "Mise à la corbeille",
    ]);
    assert.deepEqual([items[0].user, items[0].target, items[0].ip], ["Amina Benali", "a.pdf", "127.0.0.1"]);
    assert.ok(!JSON.stringify(items).includes(ADMIN.password));
    assert.equal((await a.ok("GET", "/api/audit?kind=file")).total, 3);
    assert.equal((await a.ok("GET", "/api/audit?q=AMÍNA")).total, 4, "sans regarder les accents");
    assert.equal((await a.ok("GET", "/api/audit?q=%25")).total, 0, "% n'est pas un joker");
    assert.equal((await a.ok("GET", "/api/audit?to=2020-01-01")).total, 0);
    const csv = (await a.call("GET", "/api/audit/export")).data.toString();
    assert.ok(csv.includes(`"'=cmd|calc"`), "une formule ne s'exécute pas dans Excel");
    assert.throws(() => run(a.db, "UPDATE audit_log SET user_name = 'x'"), /cannot be changed/);
    assert.throws(() => run(a.db, "DELETE FROM audit_log"), /at least one year/);
    run(a.db, "INSERT INTO audit_log (at, user_name, ip, action) VALUES (?, 'x', 'x', 'file.read')", daysAgo(800));
    await a.maintenance.tick();
    assert.equal(
      one<{ n: number }>(a.db, "SELECT count(*) n FROM audit_log WHERE user_name = 'x'")?.n,
      0,
      "effacé après deux ans",
    );
  }),
);

test(
  "mot de passe administrateur perdu : nouveau mot de passe depuis le serveur",
  withServer(async (a) => {
    const { email, password } = await resetAdmin(a.app);
    assert.equal(email, ADMIN.email);
    assert.equal((await a.call("GET", "/api/files")).status, 401, "les anciennes sessions sont fermées");
    assert.equal((await a.ok("POST", "/api/login", { email, password })).user.mustChangePassword, true);
    await assert.rejects(resetAdmin(a.app, "inconnu"), /Aucun super administrateur/);
  }),
);

test("réglages : une erreur est dite, jamais ignorée", () => {
  const load = (env: Record<string, string>) => () => loadConfig({ CNL_DATA_DIR: "/tmp/x", ...env }, "test", "");
  assert.throws(load({ CNL_PORT: "80a" }), ConfigError);
  assert.throws(load({ CNL_AUDIT_DAYS: "10" }), ConfigError, "un an de journal au moins");
  assert.throws(load({ CNL_TLS_CERT: "/x.pem" }), ConfigError, "jamais de retour silencieux à HTTP");
  assert.throws(load({ CNL_TLS_PFX: "/absent.pfx" }), ConfigError);
  assert.equal(load({})().port, 8080);
});
