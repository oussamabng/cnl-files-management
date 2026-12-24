// Taking over the first CNL Drive. The complete test needs PostgreSQL: LEGACY_PG="postgresql://user:pass@host:port/postgres"
import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import bcrypt from "bcryptjs";
import pg from "pg";
import { importLegacy } from "../../server/cli.ts";
import { findOldInstalls, folderInStartFile, searchOldInstalls } from "../../server/legacy/find.ts";
import { type Any, start, temp } from "./helpers.ts";

const admin = process.env.LEGACY_PG;

test("l'ancienne version est trouvée toute seule", async () => {
  const bat = (dir: string) =>
    `@echo off\r\n\r\ntimeout /t 20 /nobreak >nul\r\n\r\n${dir}\r\nset NODE_ENV=production\r\nnpm start`;
  assert.equal(
    folderInStartFile(bat('cd /d "C:\\Users\\pc\\Desktop\\cnl-files-management"')),
    "C:\\Users\\pc\\Desktop\\cnl-files-management",
  );
  assert.equal(folderInStartFile(bat("cd /d D:\\cnl drive")), "D:\\cnl drive");
  assert.equal(folderInStartFile("npm start"), null);
  const home = temp();
  const make = (path: string, env = 'DATABASE_URL="postgresql://a:b@localhost/c"') => {
    mkdirSync(join(home, path), { recursive: true });
    writeFileSync(join(home, path, ".env"), env);
    return join(home, path);
  };
  const desk = make("Desktop/cnl-files-management");
  const nested = make("Documents/cnl-main/cnl-main");
  make("Documents/cnl-autre", "PORT=80"); // not the old version
  const elsewhere = make("ailleurs/gestion");
  mkdirSync(join(home, "Desktop/CNL"));
  writeFileSync(join(home, "Desktop/CNL/start-cnl-drive.bat"), bat(`cd /d "${elsewhere}"`));
  const found = await findOldInstalls(home);
  for (const x of [desk, nested, elsewhere]) assert.ok(found.includes(x), x);
  assert.equal(found.filter((x) => x.startsWith(home)).length, 3);

  // Moved and renamed: found by its content, and nothing else is.
  const moved = make("Archives/2024/vieux serveur/drive");
  mkdirSync(join(moved, "data/uploads"), { recursive: true });
  make("projets/autre-logiciel");
  mkdirSync(join(make("projets/x/node_modules/y"), "data/uploads"), { recursive: true });
  assert.deepEqual(await searchOldInstalls(() => {}, [home]), [moved]);
});

test("reprise de l'ancienne version (PostgreSQL)", { skip: !admin }, async () => {
  const name = `cnl_test_${Date.now()}`;
  const root = new pg.Client(admin);
  await root.connect();
  await root.query(`CREATE DATABASE ${name}`);
  const url = new URL(admin ?? "");
  url.pathname = `/${name}`;
  const old = new pg.Client(url.href);
  await old.connect();
  await old.query(readFileSync("tests/fixtures/cnl-drive-schema.sql", "utf8"));
  const hash = await bcrypt.hash("perles7", 10);
  await old.query(`
    INSERT INTO "User" (id, email, "firstName", "lastName", password) VALUES ('u1', 'admin@exemple.dz', 'Admin', 'Root', '${hash}'), ('u2', 'sami@exemple.dz', 'Sami', 'H', '${hash}');
    INSERT INTO "Role" (id, name) VALUES (1, 'SUPERADMIN'), (2, 'Lecteur');
    INSERT INTO "Permission" (id, key, description) VALUES (1, 'FILES_VIEW', ''), (2, 'FILTERS_VIEW', '');
    INSERT INTO "RolePermission" VALUES (1, 1), (1, 2), (2, 1), (2, 2);
    INSERT INTO "UserRole" ("userId", "roleId") VALUES ('u1', 1), ('u2', 2);
    INSERT INTO "Folder" (id, name, "parentId", "updatedAt") VALUES ('b', '2025', 'a', now()), ('a', 'Avis juridiques', NULL, now());
    INSERT INTO "Group" (id, name, "parentId", "updatedAt") VALUES ('g', 'Juridique', NULL, now()), ('h', 'Contentieux', 'g', now());
    INSERT INTO "Keyword" (id, name) VALUES ('k1', 'Hypothèque'), ('k2', 'Saisie');
    INSERT INTO "File" (id, name, path, "folderId", "dateTexte", commentaire, "updatedAt") VALUES
      ('f1', '0142.12.03.2025.DGAJ.MF.pdf', '0142.12.03.2025.DGAJ.MF.pdf', 'b', '2025-03-11 23:00:00', 'Avis favorable', now()),
      ('f2', 'Note été.docx', '/api/files/serve/Note%20%C3%A9t%C3%A9.docx', NULL, NULL, NULL, now()),
      ('f3', '0099.01.01.2024.DGF.MHUV', '0099.01.01.2024.DGF.MHUV', 'a', '2024-01-01 00:00:00', NULL, now()),
      ('f4', 'Perdu.pdf', 'Perdu.pdf', NULL, NULL, NULL, now()),
      ('f6', 'Secret', '../../.env', NULL, NULL, NULL, now());
    INSERT INTO "_FileKeywords" ("A", "B") VALUES ('f1', 'k1'), ('f1', 'k2');
    INSERT INTO "_FileGroups" ("A", "B") VALUES ('f1', 'h');
    INSERT INTO "_KeywordGroups" ("A", "B") VALUES ('g', 'k1'), ('h', 'k2');`);

  const dir = join(temp(), "cnl-files-management");
  const uploads = join(dir, "data/uploads");
  mkdirSync(uploads, { recursive: true });
  writeFileSync(join(dir, ".env"), `# réglages\nDATABASE_URL="${url.href}?schema=public"\n\nADMIN_EMAIL="admin@exemple.dz"\n`);
  writeFileSync(join(uploads, "0142.12.03.2025.DGAJ.MF.pdf"), "%PDF-1.4 un");
  writeFileSync(join(uploads, "Note été.docx".normalize("NFKC")), "PK deux");
  writeFileSync(join(uploads, "0099.01.01.2024.DGF.MHUV"), "%PDF-1.4 trois");

  const a = await start();
  try {
    assert.equal(await importLegacy(a.app, { dir, yes: true }), true);
    const find = async (q: string) => (await a.ok("GET", `/api/files?q=${q}`)).items;
    const { user } = await a.ok("POST", "/api/login", { email: "admin@exemple.dz", password: "perles7" });
    assert.deepEqual([user.superAdmin, user.mustChangePassword], [true, true], "même mot de passe, à renforcer aussitôt");
    await a.ok("PUT", "/api/me/password", { current: "perles7", next: "Trois-mots-rares" });

    const [f] = await find("0142");
    assert.deepEqual(
      [f.date, f.folderPath, f.commentaire, f.keywords.map((k: Any) => k.name), f.themes[0].name],
      ["2025-03-12", ["Avis juridiques", "2025"], "Avis favorable", ["Hypothèque", "Saisie"], "Contentieux"],
    );
    assert.equal((await a.call("GET", `/api/files/${f.id}/content`)).data.toString(), "%PDF-1.4 un");
    assert.equal((await find("0099"))[0].name, "0099.01.01.2024.DGF.MHUV.pdf", "extension retrouvée");
    assert.equal((await find("perdu"))[0].missing, true);
    assert.equal((await find("secret"))[0].missing, true, "un chemin hors du dossier des documents n'est jamais lu");
    assert.equal((await a.ok("GET", "/api/keywords")).find((k: Any) => k.name === "Saisie").themeIds.length, 1);

    // Moved here since: not copied a second time. Deleted here, or new over there: copied.
    await a.ok("POST", "/api/files/move", { items: [{ id: f.id, folderId: null }] });
    await a.ok("DELETE", `/api/files/${(await find("0099"))[0].id}`);
    await old.query(`INSERT INTO "File" (id, name, path, "updatedAt") VALUES ('f5', 'Nouveau.pdf', 'Nouveau.pdf', now())`);
    writeFileSync(join(uploads, "Nouveau.pdf"), "%PDF-1.4 cinq");
    await importLegacy(a.app, { dir, yes: true });
    assert.deepEqual([(await find("0142")).length, (await find("0099")).length, (await find("nouveau")).length], [1, 1, 1]);
    assert.equal((await a.ok("GET", "/api/files")).total, 6);
    assert.equal((await old.query('SELECT count(*)::int n FROM "File"')).rows[0].n, 6, "l'ancienne base n'est pas modifiée");

    const sami = a.person();
    await sami.ok("POST", "/api/login", { email: "sami@exemple.dz", password: "perles7" });
    await sami.ok("PUT", "/api/me/password", { current: "perles7", next: "Fenetre-Orange-Vent" });
    assert.equal((await sami.call("GET", "/api/users")).status, 403);

    writeFileSync(join(dir, ".env"), 'DATABASE_URL="postgresql://x:y@127.0.0.1:1/z"');
    await assert.rejects(importLegacy(a.app, { dir, yes: true }), /ne peuvent pas être lues/);
  } finally {
    await old.end();
    await a.end();
    await root.query(`DROP DATABASE ${name}`);
    await root.end();
  }
});
