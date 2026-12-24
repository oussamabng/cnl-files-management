// Bringing data in, whatever it comes from (a backup file or the database of the first CNL Drive).
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { splitExt } from "../../shared/cote.ts";
import { withNeeded } from "../../shared/permissions.ts";
import { all, type DB, exists, newId, now, one, run, tx } from "../db/query.ts";
import type { UserRow } from "../db/rows.ts";
import { setSetting } from "../db/settings.ts";
import { folderPaths, type TreeTable, treePaths } from "../db/tree.ts";
import type { Progress } from "../jobs.ts";
import { UserError } from "../problems.ts";
import { ensureSuperAdminRole } from "../security/access.ts";
import { extOf, store } from "../storage/documents.ts";
import type { SnapFile, SnapNode, Snapshot, Source } from "./snapshot.ts";

/** "add": nothing is erased. "replace": the content becomes exactly the one of the source. */
export type Mode = "add" | "replace";
export type ImportResult = { added: number; already: number; renamed: string[]; missing: string[]; users: number };
export type ImportOptions = {
  mode: Mode;
  /** In "replace" mode, the person who asks keeps their account. */
  keepUserId: string | null;
  progress: Progress;
  /** Documents of the old version already imported (id there → fingerprint): renamed or moved here since, they are not copied twice. */
  seen?: Map<string, string>;
};
type Copied = { file: SnapFile; stored: string | null; size: number; sha256: string | null };

const keyOf = (folder: string[] | undefined, name: string) => JSON.stringify([folder ?? [], name]);

/**
 * 1. copies the documents next to the existing ones, under new names;
 * 2. writes everything to the database in a single transaction;
 * 3. only then deletes the documents that were replaced.
 * If anything fails before the end of step 2, the current data has not changed.
 */
export async function importSnapshot(db: DB, docsDir: string, source: Source, options: ImportOptions): Promise<ImportResult> {
  const { mode, progress, seen } = options;
  const { snapshot } = source;
  const result: ImportResult = { added: 0, already: 0, renamed: [], missing: [], users: 0 };
  const theirs = treePaths(snapshot.folders.map((f) => ({ id: f.id, name: f.name, parent_id: f.parentId })));
  const place = (f: SnapFile) => keyOf(theirs.get(f.folderId ?? ""), f.name);

  // What is already here, by place and by content.
  const here = new Map<string, string | null>();
  const contents = new Set<string>();
  if (mode === "add") {
    const ours = folderPaths(db);
    type Known = { name: string; folder_id: string | null; sha256: string | null; size: number; stored_name: string | null };
    for (const f of all<Known>(db, "SELECT name, folder_id, sha256, size, stored_name FROM files")) {
      here.set(keyOf(ours.get(f.folder_id ?? ""), f.name), f.sha256);
      if (f.stored_name) contents.add(`${f.sha256} ${f.size}`);
    }
  }
  const isHere = (f: SnapFile) => {
    if (contents.has(`${seen?.get(f.id)} ${f.size}`)) return true;
    const known = here.get(place(f));
    return known !== undefined && (!f.path || (!!f.sha256 && known === f.sha256));
  };

  const copied: Copied[] = [];
  try {
    const todo = snapshot.files.filter((f) => !isHere(f));
    result.already = snapshot.files.length - todo.length;
    for (const [i, file] of todo.entries()) {
      progress("Copie des documents", i, todo.length);
      if (!file.path) {
        copied.push({ file, stored: null, size: 0, sha256: null });
        result.missing.push(file.name);
        continue;
      }
      const stored = newId() + extOf(file.name);
      const { size, sha256 } = await store(await source.read(file), docsDir, stored);
      copied.push({ file, stored, size, sha256 });
      seen?.set(file.id, sha256);
      if (file.sha256 && file.sha256 !== sha256)
        throw new UserError(`Le document « ${file.name} » est abîmé dans ce fichier. Rien n'a été importé.`);
      // The first version stored no fingerprint: compare now that we have it.
      if (!file.sha256 && here.get(place(file)) === sha256) {
        copied.pop();
        await rm(join(docsDir, stored), { force: true });
        result.already++;
      }
    }
    progress("Enregistrement", todo.length, todo.length);
    const replaced = tx(db, () => write(db, snapshot, copied, options, result));
    for (const name of replaced) await rm(join(docsDir, name), { force: true }).catch(() => {});
    return result;
  } catch (e) {
    for (const c of copied) if (c.stored) await rm(join(docsDir, c.stored), { force: true }).catch(() => {});
    throw e;
  }
}

/** Returns the documents on the disk that nothing uses any more. */
function write(db: DB, snapshot: Snapshot, copied: Copied[], options: ImportOptions, result: ImportResult): string[] {
  const replaced = options.mode === "replace" ? empty(db, options.keepUserId) : [];
  if (options.mode === "replace" && snapshot.org) setSetting(db, "org", snapshot.org);
  result.users = writePeople(db, snapshot);
  const folders = writeTree(db, "folders", snapshot.folders);
  const themes = writeTree(db, "themes", snapshot.themes);
  const keywords = writeKeywords(db, snapshot, themes);
  for (const c of copied) writeFile(db, c, { folders, themes, keywords }, result);
  return replaced;
}

function empty(db: DB, keepUserId: string | null): string[] {
  const keep = keepUserId ? one<UserRow>(db, "SELECT * FROM users WHERE id = ?", keepUserId) : undefined;
  const stored = all<{ s: string }>(db, "SELECT stored_name s FROM files WHERE stored_name IS NOT NULL").map((r) => r.s);
  db.exec("DELETE FROM files; DELETE FROM keywords; DELETE FROM folders; DELETE FROM themes; DELETE FROM roles;");
  run(db, "DELETE FROM users WHERE id <> ?", keep?.id ?? "");
  const superRole = ensureSuperAdminRole(db);
  if (keep) run(db, "INSERT OR IGNORE INTO user_roles VALUES (?, ?)", keep.id, superRole);
  return stored;
}

/** An existing role or account always wins over the imported one. Returns the number of accounts added. */
function writePeople(db: DB, { roles, users }: Snapshot): number {
  ensureSuperAdminRole(db);
  for (const r of roles) {
    if (exists(db, "SELECT 1 FROM roles WHERE name = ?", r.name)) continue;
    const id = newId();
    run(db, "INSERT INTO roles VALUES (?, ?, ?, ?)", id, r.name, r.description, r.createdAt);
    for (const p of withNeeded(r.permissions)) run(db, "INSERT INTO role_permissions VALUES (?, ?)", id, p);
  }
  let added = 0;
  for (const u of users) {
    if (exists(db, "SELECT 1 FROM users WHERE email = ?", u.email)) continue;
    const id = newId();
    insertUser(db, { ...u, id });
    for (const name of new Set(u.roles))
      run(db, "INSERT OR IGNORE INTO user_roles SELECT ?, id FROM roles WHERE name = ?", id, name);
    added++;
  }
  return added;
}

type NewUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  createdAt: string;
  mustChangePassword: boolean;
};
/** `password` is a fingerprint (see passwords.ts). */
export const insertUser = (db: DB, u: NewUser) =>
  run(
    db,
    "INSERT INTO users (id, email, first_name, last_name, password, created_at, must_change_password) VALUES (?, ?, ?, ?, ?, ?, ?)",
    u.id,
    u.email,
    u.firstName,
    u.lastName,
    u.password,
    u.createdAt,
    u.mustChangePassword ? 1 : 0,
  );

/** Same name in the same place = same folder. Parents are always written before their children. Returns old id → new id. */
function writeTree(db: DB, table: TreeTable, nodes: SnapNode[]): Map<string, string> {
  const ids = new Map<string, string>();
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const put = (n: SnapNode, trail: Set<string>): string => {
    const known = ids.get(n.id);
    if (known) return known;
    trail.add(n.id);
    const above = n.parentId ? byId.get(n.parentId) : undefined;
    const parent = above && !trail.has(above.id) ? put(above, trail) : null;
    const same = one<{ id: string }>(
      db,
      `SELECT id FROM ${table} WHERE name = ? AND ifnull(parent_id, '') = ?`,
      n.name,
      parent ?? "",
    )?.id;
    const id = same ?? newId();
    if (!same) run(db, `INSERT INTO ${table} VALUES (?, ?, ?, ?, ?)`, id, n.name, parent, n.createdAt, now());
    ids.set(n.id, id);
    return id;
  };
  for (const n of nodes) put(n, new Set());
  return ids;
}

function writeKeywords(db: DB, { keywords }: Snapshot, themes: Map<string, string>): Map<string, string> {
  const ids = new Map<string, string>();
  for (const k of keywords) {
    const same = one<{ id: string }>(db, "SELECT id FROM keywords WHERE name = ?", k.name)?.id;
    const id = same ?? newId();
    if (!same) run(db, "INSERT INTO keywords VALUES (?, ?)", id, k.name);
    ids.set(k.id, id);
    for (const theme of translated(k.themeIds, themes)) run(db, "INSERT OR IGNORE INTO keyword_themes VALUES (?, ?)", id, theme);
  }
  return ids;
}

const translated = (ids: string[], map: Map<string, string>) => ids.flatMap((id) => map.get(id) ?? []);

type Ids = Record<"folders" | "themes" | "keywords", Map<string, string>>;
function writeFile(db: DB, { file: f, stored, size, sha256 }: Copied, ids: Ids, result: ImportResult): void {
  const folder = ids.folders.get(f.folderId ?? "") ?? null;
  result.added++;
  // Known document whose file was lost: the import brings it back.
  const lost = stored
    ? one<{ id: string }>(
        db,
        "SELECT id FROM files WHERE name = ? AND ifnull(folder_id, '') = ? AND stored_name IS NULL",
        f.name,
        folder ?? "",
      )
    : undefined;
  if (lost) {
    run(db, "UPDATE files SET stored_name = ?, size = ?, sha256 = ? WHERE id = ?", stored, size, sha256, lost.id);
    return;
  }
  const name = freeName(db, f.name, folder);
  if (name !== f.name) result.renamed.push(name);
  const id = newId();
  run(
    db,
    "INSERT INTO files VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    ...[id, name, f.objet, folder, f.dateTexte, f.commentaire, stored, size, sha256, f.createdAt, f.updatedAt],
  );
  for (const k of translated(f.keywordIds, ids.keywords)) run(db, "INSERT OR IGNORE INTO file_keywords VALUES (?, ?)", id, k);
  for (const t of translated(f.themeIds, ids.themes)) run(db, "INSERT OR IGNORE INTO file_themes VALUES (?, ?)", id, t);
}

/** "note.pdf", or "note (2).pdf" when that name is taken in this folder. */
export function freeName(db: DB, name: string, folder: string | null): string {
  const [base, ext] = splitExt(name);
  let out = name;
  for (let i = 2; exists(db, "SELECT 1 FROM files WHERE name = ? AND ifnull(folder_id, '') = ?", out, folder ?? ""); i++)
    out = `${base} (${i})${ext}`;
  return out;
}
