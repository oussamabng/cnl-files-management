// Adding, changing, moving, tagging and deleting documents.
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { splitExt } from "../../shared/cote.ts";
import type { App } from "../app.ts";
import { all, marks, newId, now, one, run, tx } from "../db/query.ts";
import type { FileRow, TrashedFile } from "../db/rows.ts";
import { parseObject } from "../http/body.ts";
import { ApiError } from "../http/errors.ts";
import { type Ctx, decode, type Json, type Router } from "../http/router.ts";
import { ensureSpace, extOf, isProgram, megabytes, store } from "../storage/documents.ts";
import { documentName, idList, isoDate, optional, optionalId, someIds } from "../validate.ts";
import { alreadyThere, checkLinks, getFile, isTaken, presentOne, setLinks } from "./files-shared.ts";

const COMMENT = 4000;
const readDetails = (b: Json) => ({
  objet: optional(b.objet, "L'objet", 300),
  commentaire: optional(b.commentaire, "Le commentaire", COMMENT),
  folderId: optionalId(b.folderId),
  date: isoDate(b.date),
  keywordIds: idList(b.keywordIds, 200),
  themeIds: idList(b.themeIds, 200),
});

export function fileRoutes(r: Router, app: App): void {
  const { db, audit, docsDir } = app;

  /** Refused before receiving the content, when the browser says how big it is. */
  async function checkSize(c: Ctx) {
    const { maxUploadBytes } = app.config;
    const announced = Number(c.req.headers["content-length"] ?? 0);
    if (announced > maxUploadBytes)
      throw new ApiError(413, `Ce fichier dépasse la taille permise (${megabytes(maxUploadBytes)}).`);
    await ensureSpace(docsDir, announced);
  }

  // One document per request: the file is the body, its description is in a header.
  r.on("POST", "/api/files", "FILES_UPLOAD", async (c) => {
    const b = parseObject(decode(String(c.req.headers["x-document"] ?? "")));
    const name = documentName(b.name);
    if (isProgram(name)) throw new ApiError(400, "Par sécurité, les programmes et les scripts ne sont pas acceptés.");
    const d = readDetails(b);
    checkLinks(db, d.folderId, d.keywordIds, d.themeIds);
    if (isTaken(db, name, d.folderId)) throw alreadyThere(name);
    await checkSize(c);
    const id = newId();
    const stored = id + extOf(name);
    const { size, sha256 } = await store(c.req, docsDir, stored, app.config.maxUploadBytes);
    try {
      tx(db, () => {
        // Checked again: someone else may have added it, or deleted the folder, during the upload.
        checkLinks(db, d.folderId, d.keywordIds, d.themeIds);
        if (isTaken(db, name, d.folderId)) throw alreadyThere(name);
        run(
          db,
          "INSERT INTO files VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          ...[id, name, d.objet, d.folderId, d.date, d.commentaire, stored, size, sha256, now(), now()],
        );
        setLinks(db, id, d.keywordIds, d.themeIds);
        audit.write(c, "file.create", name);
      });
    } catch (e) {
      await rm(join(docsDir, stored), { force: true });
      throw e;
    }
    // The very same content under another name: worth saying, not worth refusing.
    const twin = one<FileRow>(db, "SELECT * FROM files WHERE sha256 = ? AND size > 0 AND id <> ? LIMIT 1", sha256, id);
    return { ...presentOne(db, getFile(db, id)), twin: twin ? presentOne(db, twin) : null };
  });

  r.on("PUT", "/api/files/:id", "FILES_UPDATE", async (c) => {
    const b = await c.json();
    const file = getFile(db, c.params.id ?? "");
    let name = documentName(b.name);
    const ext = splitExt(file.name)[1];
    if (ext && splitExt(name)[1].toLowerCase() !== ext.toLowerCase()) name += ext;
    if (isProgram(name) && !isProgram(file.name))
      throw new ApiError(400, "Ce nom est celui d'un programme. Choisissez-en un autre.");
    const d = readDetails(b);
    tx(db, () => {
      checkLinks(db, d.folderId, d.keywordIds, d.themeIds);
      if (isTaken(db, name, d.folderId, file.id)) throw alreadyThere(name);
      run(
        db,
        "UPDATE files SET name = ?, objet = ?, folder_id = ?, date_texte = ?, commentaire = ?, updated_at = ? WHERE id = ?",
        ...[name, d.objet, d.folderId, d.date, d.commentaire, now(), file.id],
      );
      setLinks(db, file.id, d.keywordIds, d.themeIds);
      audit.write(c, "file.update", name, name === file.name ? null : `Ancien nom : ${file.name}`);
    });
    return presentOne(db, getFile(db, file.id));
  });

  /** Answers where they were, to be able to put them back, and those whose name is already taken there. */
  r.on("POST", "/api/files/move", "FILES_UPDATE", async (c) => {
    const { items } = await c.json();
    const wanted = new Map<string, string | null>();
    for (const x of Array.isArray(items) ? (items as Json[]) : [])
      if (typeof x?.id === "string") wanted.set(x.id, optionalId(x.folderId));
    someIds([...wanted.keys()]);
    const before: { id: string; folderId: string | null }[] = [];
    const refused: string[] = [];
    const moved: string[] = [];
    tx(db, () => {
      for (const folder of new Set(wanted.values())) checkLinks(db, folder, [], []);
      for (const [id, folder] of wanted) {
        const f = one<FileRow>(db, "SELECT * FROM files WHERE id = ?", id);
        if (!f || f.folder_id === folder) continue;
        if (isTaken(db, f.name, folder, id)) {
          refused.push(f.name);
          continue;
        }
        run(db, "UPDATE files SET folder_id = ?, updated_at = ? WHERE id = ?", folder, now(), id);
        before.push({ id, folderId: f.folder_id });
        moved.push(f.name);
      }
      if (moved.length) audit.write(c, "file.move", names(moved), `${moved.length} fichier(s)`);
    });
    return { before, refused };
  });

  /** Adds keywords, with their groups, and groups. Nothing is removed. */
  r.on("POST", "/api/files/tag", "FILES_UPDATE", async (c) => {
    const b = await c.json();
    const wanted = someIds(b.ids);
    const keywordIds = idList(b.keywordIds, 200);
    const themeIds = idList(b.themeIds, 200);
    const done: string[] = [];
    tx(db, () => {
      checkLinks(db, null, keywordIds, themeIds);
      const theirs = all<{ t: string }>(
        db,
        `SELECT theme_id t FROM keyword_themes WHERE keyword_id IN (${marks(keywordIds)})`,
        ...keywordIds,
      );
      const groups = new Set([...themeIds, ...theirs.map((x) => x.t)]);
      for (const id of wanted) {
        const f = one<FileRow>(db, "SELECT * FROM files WHERE id = ?", id);
        if (!f) continue;
        for (const k of keywordIds) run(db, "INSERT OR IGNORE INTO file_keywords VALUES (?, ?)", id, k);
        for (const t of groups) run(db, "INSERT OR IGNORE INTO file_themes VALUES (?, ?)", id, t);
        run(db, "UPDATE files SET updated_at = ? WHERE id = ?", now(), id);
        done.push(f.name);
      }
      if (done.length) audit.write(c, "file.tag", names(done), `${done.length} fichier(s)`);
    });
    return { n: done.length };
  });

  /** Goes to the trash, with everything needed to put it back. */
  r.on("DELETE", "/api/files/:id", "FILES_DELETE", (c) => {
    const file = getFile(db, c.params.id ?? "");
    const doc = presentOne(db, file);
    const kept: TrashedFile = {
      ...file,
      folderPath: doc?.folderPath ?? [],
      keywordIds: doc?.keywords.map((k) => k.id) ?? [],
      themeIds: doc?.themes.map((t) => t.id) ?? [],
    };
    tx(db, () => {
      run(
        db,
        "INSERT OR REPLACE INTO trash VALUES (?, ?, ?, ?, ?, ?, ?)",
        ...[
          file.id,
          file.name,
          file.stored_name,
          file.size,
          JSON.stringify(kept),
          now(),
          `${c.user?.firstName} ${c.user?.lastName}`,
        ],
      );
      run(db, "DELETE FROM files WHERE id = ?", file.id);
      audit.write(c, "file.delete", file.name);
    });
    return { id: file.id };
  });
}

/** The first names of a long list, for the journal. */
const names = (list: string[]) => list.slice(0, 5).join(", ") + (list.length > 5 ? "…" : "");
