// A backup is a normal .zip: "cnl-drive.json" (all the information) and "documents/…" (the files, in their folders).
// The documents can therefore be read with any program, even without this application.
import { createWriteStream } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { type Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import yazl from "yazl";
import { all, type DB, now } from "../db/query.ts";
import type { FileRow, NodeRow, RoleRow, UserRow } from "../db/rows.ts";
import { getSetting } from "../db/settings.ts";
import { treePaths } from "../db/tree.ts";
import { codeOf } from "../http/errors.ts";
import type { Progress } from "../jobs.ts";
import { UserError } from "../problems.ts";
import { ensureSpace, flush, renameSafely, safeName, uniquePaths } from "../storage/documents.ts";
import { FORMAT, FORMAT_VERSION, INFO } from "./format.ts";
import { type BackupKind, freeBackupName } from "./library.ts";
import { openBackup } from "./open.ts";
import type { SnapFile, SnapNode, Snapshot } from "./snapshot.ts";

/** Already compressed: doing it again only takes time. */
const COMPRESSED = /\.(pdf|docx|xlsx|pptx|jpe?g|png|webp|zip|rar|7z|mp[34]|webm)$/i;

export type BackupResult = { name: string; files: number; size: number; missing: string[] };

/** Many-to-many links, read at once: id → the ones it is linked to. */
function links(db: DB, sql: string): (id: string) => string[] {
  const map = new Map<string, string[]>();
  for (const { a, b } of all<{ a: string; b: string }>(db, sql)) {
    const list = map.get(a);
    if (list) list.push(b);
    else map.set(a, [b]);
  }
  return (id) => map.get(id) ?? [];
}

type Entry = { stored: string; path: string; size: number };

async function readSnapshot(db: DB, docsDir: string): Promise<{ snapshot: Snapshot; entries: Entry[] }> {
  const node = (r: NodeRow): SnapNode => ({ id: r.id, name: r.name, parentId: r.parent_id, createdAt: r.created_at });
  const folders = all<NodeRow>(db, "SELECT * FROM folders");
  const paths = treePaths(folders);
  const rolesOf = links(db, "SELECT ur.user_id a, r.name b FROM user_roles ur JOIN roles r ON r.id = ur.role_id");
  const rightsOf = links(db, "SELECT role_id a, permission b FROM role_permissions");
  const groupsOfKeyword = links(db, "SELECT keyword_id a, theme_id b FROM keyword_themes");
  const keywordsOf = links(db, "SELECT file_id a, keyword_id b FROM file_keywords");
  const groupsOf = links(db, "SELECT file_id a, theme_id b FROM file_themes");

  const snapshot: Snapshot = {
    org: getSetting(db, "org") || null,
    users: all<UserRow>(db, "SELECT * FROM users").map((u) => ({
      email: u.email,
      firstName: u.first_name,
      lastName: u.last_name,
      password: u.password,
      roles: rolesOf(u.id),
      createdAt: u.created_at,
      mustChangePassword: !!u.must_change_password,
    })),
    roles: all<RoleRow>(db, "SELECT * FROM roles").map((r) => ({
      name: r.name,
      description: r.description,
      permissions: rightsOf(r.id),
      createdAt: r.created_at,
    })),
    folders: folders.map(node),
    themes: all<NodeRow>(db, "SELECT * FROM themes").map(node),
    keywords: all<{ id: string; name: string }>(db, "SELECT id, name FROM keywords").map((k) => ({
      ...k,
      themeIds: groupsOfKeyword(k.id),
    })),
    files: [],
  };

  const place = uniquePaths([INFO]);
  const entries: Entry[] = [];
  for (const f of all<FileRow>(db, "SELECT * FROM files ORDER BY name")) {
    const stored = f.stored_name && join(docsDir, f.stored_name);
    // A document deleted from the disk by hand must not block the backup of all the others.
    const present = stored ? await stat(stored).catch(() => null) : null;
    const folder = paths.get(f.folder_id ?? "") ?? [];
    const path = present ? place(["documents", ...folder.map(safeName), ""].join("/"), f.name) : null;
    if (path && stored && present) entries.push({ stored, path, size: present.size });
    const file: SnapFile = {
      id: f.id,
      name: f.name,
      objet: f.objet,
      folderId: f.folder_id,
      dateTexte: f.date_texte,
      commentaire: f.commentaire,
      keywordIds: keywordsOf(f.id),
      themeIds: groupsOf(f.id),
      size: f.size,
      sha256: f.sha256,
      createdAt: f.created_at,
      updatedAt: f.updated_at,
      path,
    };
    snapshot.files.push(file);
  }
  return { snapshot, entries };
}

/** Writes the backup under a temporary name, reads it again to check it, and only then gives it its name. */
export async function exportBackup(
  db: DB,
  docsDir: string,
  dir: string,
  kind: BackupKind,
  progress: Progress,
): Promise<BackupResult> {
  const { snapshot, entries } = await readSnapshot(db, docsDir);
  const total = entries.reduce((n, e) => n + e.size, 0);
  await ensureSpace(dir, total);

  const zip = new yazl.ZipFile();
  const failed = new Promise<never>((_, reject) => zip.on("error", reject));
  zip.addBuffer(Buffer.from(JSON.stringify({ format: FORMAT, version: FORMAT_VERSION, createdAt: now(), ...snapshot })), INFO);
  for (const e of entries) zip.addFile(e.stored, e.path, { compress: !COMPRESSED.test(e.path) });
  zip.end();

  let written = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      written += chunk.length;
      progress("Copie des documents", Math.min(written, total), total);
      done(null, chunk);
    },
  });
  const name = freeBackupName(dir, kind);
  const target = join(dir, name);
  const partial = `${target}.en-cours`;
  try {
    const output = createWriteStream(partial, { mode: 0o600 });
    await Promise.race([pipeline(zip.outputStream as Readable, meter, output), failed]);
    await flush(partial);
    progress("Vérification", total, total);
    const check = await openBackup(partial);
    await check.close();
    if (check.snapshot.files.length !== snapshot.files.length)
      throw new UserError("La vérification de la sauvegarde a échoué. Recommencez.");
    await renameSafely(partial, target);
  } catch (e) {
    await rm(partial, { force: true }).catch(() => {});
    // Disks formatted as FAT32 refuse files over 4 GB and Windows then says the disk is full.
    if (["ENOSPC", "EFBIG"].includes(codeOf(e) ?? "") && written > 4e9)
      throw new UserError("Ce disque n'accepte pas un fichier de plus de 4 Go. Utilisez un disque au format NTFS ou exFAT.");
    throw e;
  }
  return {
    name,
    files: entries.length,
    size: (await stat(target)).size,
    missing: snapshot.files.filter((f) => !f.path).map((f) => f.name),
  };
}
