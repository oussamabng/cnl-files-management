// What several routes about documents have in common.
import { join } from "node:path";
import { parseCote } from "../../shared/cote.ts";
import type { App } from "../app.ts";
import { all, count, type DB, exists, marks, one, run } from "../db/query.ts";
import type { FileRow } from "../db/rows.ts";
import { folderPaths } from "../db/tree.ts";
import { ApiError } from "../http/errors.ts";
import { isInline } from "../storage/documents.ts";

type Link = { file: string; id: string; name: string };

/** Documents as the screens want them. */
export function present(db: DB, rows: FileRow[]) {
  if (!rows.length) return [];
  const ids = rows.map((f) => f.id);
  const linked = (table: "keyword" | "theme") => {
    const map = new Map<string, { id: string; name: string }[]>();
    const sql = `SELECT l.file_id file, x.id, x.name FROM file_${table}s l JOIN ${table}s x ON x.id = l.${table}_id WHERE l.file_id IN (${marks(ids)}) ORDER BY x.name`;
    for (const { file, id, name } of all<Link>(db, sql, ...ids)) map.set(file, [...(map.get(file) ?? []), { id, name }]);
    return map;
  };
  const keywords = linked("keyword");
  const themes = linked("theme");
  const paths = folderPaths(db);
  return rows.map((f) => ({
    id: f.id,
    name: f.name,
    objet: f.objet,
    folderId: f.folder_id,
    folderPath: paths.get(f.folder_id ?? "") ?? [],
    date: f.date_texte,
    commentaire: f.commentaire,
    size: f.size,
    missing: !f.stored_name,
    inline: isInline(f.name),
    createdAt: f.created_at,
    cote: parseCote(f.name),
    keywords: keywords.get(f.id) ?? [],
    themes: themes.get(f.id) ?? [],
  }));
}
export const presentOne = (db: DB, row: FileRow) => present(db, [row])[0];

export function getFile(db: DB, id: string): FileRow {
  const file = one<FileRow>(db, "SELECT * FROM files WHERE id = ?", id);
  if (!file) throw new ApiError(404, "Ce document n'existe plus.");
  return file;
}

export const storedPath = (app: App, file: { stored_name: string | null }) =>
  file.stored_name ? join(app.docsDir, file.stored_name) : null;

export function checkLinks(db: DB, folderId: string | null, keywordIds: string[], themeIds: string[]): void {
  if (folderId && !exists(db, "SELECT 1 FROM folders WHERE id = ?", folderId))
    throw new ApiError(404, "Le dossier choisi n'existe plus.");
  if (count(db, `SELECT count(*) n FROM keywords WHERE id IN (${marks(keywordIds)})`, ...keywordIds) !== keywordIds.length)
    throw new ApiError(404, "Un des mots-clés choisis n'existe plus.");
  if (count(db, `SELECT count(*) n FROM themes WHERE id IN (${marks(themeIds)})`, ...themeIds) !== themeIds.length)
    throw new ApiError(404, "Un des groupes choisis n'existe plus.");
}

/** Replaces the keywords and groups of a document. */
export function setLinks(db: DB, fileId: string, keywordIds: string[], themeIds: string[]): void {
  run(db, "DELETE FROM file_keywords WHERE file_id = ?", fileId);
  run(db, "DELETE FROM file_themes WHERE file_id = ?", fileId);
  for (const k of keywordIds) run(db, "INSERT INTO file_keywords VALUES (?, ?)", fileId, k);
  for (const t of themeIds) run(db, "INSERT INTO file_themes VALUES (?, ?)", fileId, t);
}

export const isTaken = (db: DB, name: string, folderId: string | null, except = "") =>
  exists(db, "SELECT 1 FROM files WHERE name = ? AND ifnull(folder_id, '') = ? AND id <> ?", name, folderId ?? "", except);
export const alreadyThere = (name: string) => new ApiError(409, `Un document nommé « ${name} » existe déjà dans ce dossier.`);
