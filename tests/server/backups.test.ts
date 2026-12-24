import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import yazl from "yazl";
import { FORMAT, INFO } from "../../server/backup/format.ts";
import { run } from "../../server/db/query.ts";
import { ADMIN, type Any, PASSWORD, type Server, start, withServer } from "./helpers.ts";

/** Sends a backup from "the browser". */
const upload = (a: Pick<Server, "call">, zip: Buffer, headers = {}) =>
  a.call("POST", "/api/imports", zip, { raw: true, headers });
const download = async (a: Server, name: string): Promise<Buffer> =>
  (await a.call("GET", `/api/backups/${encodeURIComponent(name)}`)).data;

async function forged(content: object): Promise<Buffer> {
  const zip = new yazl.ZipFile();
  zip.addBuffer(
    Buffer.from(
      JSON.stringify({
        format: FORMAT,
        version: 1,
        users: [],
        roles: [],
        folders: [],
        themes: [],
        keywords: [],
        files: [],
        ...content,
      }),
    ),
    INFO,
  );
  zip.end();
  const chunks: Buffer[] = [];
  for await (const c of zip.outputStream) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

test("sauvegarder puis importer ailleurs : tout revient à l'identique", async () => {
  const [a, b, c] = [await start(), await start(), await start()];
  try {
    await a.setup();
    const f1 = await a.ok("POST", "/api/folders", { name: "Avis: 2025?" });
    const f2 = await a.ok("POST", "/api/folders", { name: "Sous-dossier", parentId: f1.id });
    const t = await a.ok("POST", "/api/themes", { name: "Foncier" });
    const k = await a.ok("POST", "/api/keywords", { name: "Hypothèque", themeIds: [t.id] });
    const role = await a.ok("POST", "/api/roles", { name: "Responsable", permissions: ["FILES_VIEW"] });
    await a.ok("POST", "/api/users", {
      email: "karim",
      firstName: "Karim",
      lastName: "B",
      password: PASSWORD,
      roleIds: [role.id],
    });
    const big = Buffer.alloc(3_000_000, "é");
    await a.add(
      {
        name: "Été à l'étranger.pdf",
        folderId: f2.id,
        objet: "Objet",
        commentaire: "c",
        date: "2025-01-31",
        keywordIds: [k.id],
        themeIds: [t.id],
      },
      big,
    );
    await a.add({ name: "vide.txt" }, "");
    const done = await a.job("/api/backups");
    assert.equal(done.state, "done", done.error);
    const { items, last } = await a.ok("GET", "/api/backups");
    assert.deepEqual([items.length, items[0].kind, items[0].name], [1, "manual", done.result.name]);
    assert.ok(last);
    const zip = await download(a, done.result.name);
    assert.equal(zip.length, items[0].size);

    // A new server, still without an administrator.
    const code = { "x-setup-code": b.setupCode ?? "" };
    const sent = await upload(b, zip, code);
    assert.deepEqual(
      [sent.data.info.files, sent.data.info.folders, sent.data.info.users, sent.data.info.hasAdmin],
      [2, 2, 2, true],
      JSON.stringify(sent.data),
    );
    const im = await b.job("/api/imports/start", { upload: sent.data.upload }, { headers: code });
    assert.equal(im.state, "done", im.error);
    assert.deepEqual([im.result.added, im.result.users], [2, 2]);
    assert.equal((await b.call("GET", "/api/files")).status, 401, "il faut se connecter avec un compte de la sauvegarde");
    assert.equal((await b.ok("GET", "/api/state")).needsSetup, false);
    await b.ok("POST", "/api/login", { email: ADMIN.email, password: ADMIN.password });
    const [doc] = (await b.ok("GET", "/api/files?q=etranger")).items;
    assert.deepEqual(
      [doc.folderPath, doc.objet, doc.date, doc.keywords[0].name, doc.themes[0].name],
      [["Avis: 2025?", "Sous-dossier"], "Objet", "2025-01-31", "Hypothèque", "Foncier"],
    );
    assert.ok((await b.call("GET", `/api/files/${doc.id}/content`)).data.equals(big));
    assert.equal((await b.ok("GET", "/api/state")).org, ADMIN.org);
    assert.equal(
      (await b.person().ok("POST", "/api/login", { email: "karim", password: PASSWORD })).user.mustChangePassword,
      true,
    );
    assert.deepEqual(readdirSync(join(b.dir, "imports")), [], "le fichier envoyé est effacé");

    const again = await b.job("/api/imports/start", { upload: (await upload(b, zip)).data.upload, mode: "add" });
    assert.deepEqual([again.result.added, again.result.already, again.result.users], [0, 2, 0], "rien en double");

    // Merge with a different content under the same name: both are kept.
    await c.setup();
    const cf = await c.ok("POST", "/api/folders", { name: "Avis: 2025?" });
    const cs = await c.ok("POST", "/api/folders", { name: "Sous-dossier", parentId: cf.id });
    await c.add({ name: "Été à l'étranger.pdf", folderId: cs.id }, "autre contenu");
    await c.add({ name: "local.pdf" });
    const merged = await c.job("/api/imports/start", { upload: (await upload(c, zip)).data.upload, mode: "add" });
    assert.deepEqual(merged.result.renamed, ["Été à l'étranger (2).pdf"]);
    assert.deepEqual([(await c.ok("GET", "/api/files")).total, (await c.ok("GET", "/api/folders")).length], [4, 2]);

    // Replace: keeps the current account, and a safety copy that can itself be imported.
    const rep = await c.job("/api/imports/start", { upload: (await upload(c, zip)).data.upload, mode: "replace" });
    assert.equal(rep.state, "done", rep.error);
    assert.equal((await c.ok("GET", "/api/files")).total, 2);
    assert.equal(readdirSync(join(c.dir, "documents")).length, 2);
    assert.ok((await c.ok("GET", "/api/state")).user.superAdmin, "toujours connecté");
    const back = await c.job("/api/imports/start", { backup: rep.result.safety, mode: "replace" });
    assert.equal(back.state, "done", back.error);
    assert.equal((await c.ok("GET", "/api/files")).total, 4);

    const [x, y] = [await c.job("/api/backups"), await c.job("/api/backups")];
    assert.notEqual(x.result.name, y.result.name, "deux sauvegardes dans la même seconde sont gardées toutes les deux");

    // A damaged document changes nothing.
    const broken = Buffer.from(zip);
    const middle = Math.floor(broken.length / 2);
    broken[middle] = (broken[middle] ?? 0) ^ 0xff;
    const bad = await c.job("/api/imports/start", { upload: (await upload(c, broken)).data.upload, mode: "replace" });
    assert.equal(bad.state, "error");
    assert.match(bad.error, /abîmé|modifiées/);
    assert.equal((await c.ok("GET", "/api/files")).total, 4);
    assert.equal(readdirSync(join(c.dir, "documents")).length, 4, "rien ne traîne");
  } finally {
    for (const x of [a, b, c]) await x.end();
  }
});

test(
  "import : seul un super administrateur, et seulement un contenu valable",
  withServer(async (a) => {
    const manager = await a.colleague("gestion", ["DATA_MANAGE"]);
    const hash = `$2b$10$${"a".repeat(53)}`;
    const user = {
      email: "pirate",
      firstName: "P",
      lastName: "P",
      password: hash,
      roles: ["SUPERADMIN"],
      createdAt: "2025-01-01",
    };
    const evil = await forged({ users: [user] });
    assert.equal((await upload(manager, evil)).status, 403, "sinon un fichier fabriqué donnerait un compte administrateur");
    assert.equal((await manager.call("POST", "/api/imports/start", {})).status, 403);
    assert.equal((await upload(a, evil)).data.info.hasAdmin, true, "et l'écran le dit au super administrateur");

    assert.match((await upload(a, Buffer.from("pas un zip"))).data.error, /n'est pas une sauvegarde/);
    assert.match((await upload(a, await forged({ format: "autre" }))).data.error, /n'est pas une sauvegarde/);
    assert.match((await upload(a, await forged({ version: 99 }))).data.error, /plus récente/);
    const file = {
      id: "1",
      name: "a.pdf",
      keywordIds: [],
      themeIds: [],
      size: 1,
      createdAt: "2025-01-01",
      updatedAt: "2025-01-01",
    };
    for (const content of [
      { users: [{ ...user, password: "en clair" }] },
      { users: {} },
      { files: [{ ...file, size: -1 }] },
      { files: [{ ...file, name: { a: 1 } }] },
      { files: [{ ...file, dateTexte: "'; DROP" }] },
      { files: [{ ...file, path: "../../etc/passwd" }] },
    ])
      assert.equal((await upload(a, await forged(content))).status, 400, JSON.stringify(content));
    assert.equal(readdirSync(join(a.dir, "imports")).length, 1, "les fichiers refusés sont effacés");
    for (const bad of [{ upload: "../../cnl-drive" }, { backup: "../cnl-drive.db" }, {}])
      assert.equal((await a.call("POST", "/api/imports/start", bad)).status, 404);
    for (const name of ["../cnl-drive.db", "cnl-drive.db", "/etc/passwd"])
      assert.equal((await a.call("GET", `/api/backups/${encodeURIComponent(name)}`)).status, 404, name);
  }),
);

test(
  "sauvegarde automatique : activée d'office, les plus récentes gardées",
  withServer(
    async (a) => {
      const dir = a.app.library.dir;
      const files = () => readdirSync(dir).sort();
      await a.maintenance.tick();
      assert.deepEqual(files(), [], "rien à sauvegarder");
      await a.add({ name: "a.pdf" });
      await a.maintenance.tick();
      assert.equal(files().length, 1);
      await a.maintenance.tick();
      assert.equal(files().length, 1, "pas deux fois le même jour");

      const content = readFileSync(join(dir, files()[0] ?? ""));
      writeFileSync(join(dir, "Sauvegarde 2020-01-01 10h00m00.zip"), content);
      writeFileSync(join(dir, "Photos.zip"), "à quelqu'un d'autre");
      const due = () => run(a.db, "UPDATE settings SET value = '2020-01-08T00:00:00.000Z' WHERE key = 'auto_last'");
      for (let i = 0; i < 3; i++) {
        due();
        await new Promise((r) => setTimeout(r, 1005)); // the name holds the second
        await a.maintenance.tick();
      }
      const auto = files().filter((f) => f.startsWith("Sauvegarde automatique"));
      assert.deepEqual([auto.length, files().length], [2, 4], "les siennes seulement, jamais celles des autres");
      assert.equal((await a.ok("GET", "/api/backups")).items.length, 3, "Photos.zip n'est pas montré");

      await a.ok("PUT", "/api/backups/settings", { every: "never" });
      due();
      await a.maintenance.tick();
      assert.equal(files().length, 4);
      assert.equal((await a.call("PUT", "/api/backups/settings", { every: "x" })).status, 400);

      await a.ok("PUT", "/api/backups/settings", { every: "day" });
      rmSync(dir, { recursive: true });
      await a.maintenance.tick();
      const { items } = await a.ok("GET", "/api/audit?kind=backup");
      assert.ok(
        items.some((x: Any) => x.action === "Sauvegarde échouée"),
        "un échec est noté",
      );
      assert.ok(!existsSync(dir));
    },
    { CNL_BACKUP_KEEP: "2" },
  ),
);

test("données des versions précédentes : tout est gardé", async () => {
  let a = await start();
  await a.setup();
  await a.add({ name: "a.pdf" });
  a.db.exec(`DROP TABLE trash; DROP TABLE views; DROP INDEX files_folder; DROP INDEX files_added; DROP INDEX files_sha;
    DROP TABLE audit_log; DROP INDEX files_by_name; DROP INDEX files_by_date;
    DROP INDEX files_missing; DROP INDEX folders_parent; DROP INDEX themes_parent; DROP INDEX sessions_user; ALTER TABLE users DROP COLUMN must_change_password; PRAGMA user_version = 1;`);
  const cookie = a.cookie();
  await a.close();
  a = await start(a.dir);
  a.cookie(cookie);
  assert.equal((await a.ok("GET", "/api/files")).total, 1);
  assert.deepEqual(await a.ok("GET", "/api/trash"), []);
  await a.end();
});
