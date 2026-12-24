// A deleted document can be taken back for 30 days.
import { parseCote } from "../../shared/cote.ts";
import type { App } from "../app.ts";
import { freeName } from "../backup/import.ts";
import { all, DAY, exists, now, one, run, tx } from "../db/query.ts";
import type { TrashedFile, TrashRow } from "../db/rows.ts";
import { ApiError } from "../http/errors.ts";
import type { Router } from "../http/router.ts";
import { purge, TRASH_DAYS } from "../maintenance.ts";
import { getFile, presentOne, setLinks } from "./files-shared.ts";

const read = (t: TrashRow) => JSON.parse(t.data) as TrashedFile;

export function trashRoutes(r: Router, app: App): void {
  const { db, audit } = app;
  const find = (id: string) => {
    const t = one<TrashRow>(db, "SELECT * FROM trash WHERE id = ?", id);
    if (!t) throw new ApiError(404, "Ce document n'est plus dans la corbeille.");
    return t;
  };

  r.on("GET", "/api/trash", "FILES_DELETE", () =>
    all<TrashRow>(db, "SELECT * FROM trash ORDER BY deleted_at DESC").map((t) => {
      const d = read(t);
      const left = Date.parse(t.deleted_at) + TRASH_DAYS * DAY - Date.now();
      return {
        id: t.id,
        name: t.name,
        objet: d.objet,
        date: d.date_texte,
        cote: parseCote(t.name),
        folderPath: d.folderPath,
        size: t.size,
        deletedAt: t.deleted_at,
        deletedBy: t.deleted_by,
        daysLeft: Math.max(1, Math.ceil(left / DAY)),
      };
    }),
  );

  /** Its folder, its keywords or its name may have been taken away or taken since. */
  r.on("POST", "/api/trash/:id/restore", "FILES_DELETE", (c) => {
    const t = find(c.params.id ?? "");
    const d = read(t);
    const still = (table: "folders" | "keywords" | "themes", id: string) => exists(db, `SELECT 1 FROM ${table} WHERE id = ?`, id);
    const folder = d.folder_id && still("folders", d.folder_id) ? d.folder_id : null;
    tx(db, () => {
      const name = freeName(db, d.name, folder);
      run(
        db,
        "INSERT INTO files VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        ...[d.id, name, d.objet, folder, d.date_texte, d.commentaire, d.stored_name, d.size, d.sha256, d.created_at, now()],
      );
      setLinks(
        db,
        d.id,
        d.keywordIds.filter((id) => still("keywords", id)),
        d.themeIds.filter((id) => still("themes", id)),
      );
      run(db, "DELETE FROM trash WHERE id = ?", d.id);
      audit.write(c, "file.restore", name);
    });
    return presentOne(db, getFile(db, d.id));
  });

  r.on("DELETE", "/api/trash/:id", "FILES_DELETE", async (c) => {
    const t = find(c.params.id ?? "");
    await purge(app, [t]);
    audit.write(c, "file.purge", t.name);
  });
  r.on("DELETE", "/api/trash", "FILES_DELETE", async (c) => {
    const rows = all<TrashRow>(db, "SELECT * FROM trash");
    await purge(app, rows);
    for (const t of rows) audit.write(c, "file.purge", t.name);
  });
}
