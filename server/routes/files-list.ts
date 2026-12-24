// Finding documents: search, filters, pages, and the lists of the home page.
import { parseCote, splitExt } from "../../shared/cote.ts";
import type { App } from "../app.ts";
import { all, count, type DB, daysAgo, marks, norm, now, run } from "../db/query.ts";
import type { FileRow } from "../db/rows.ts";
import { subtree } from "../db/tree.ts";
import { ApiError } from "../http/errors.ts";
import type { Router } from "../http/router.ts";
import { parseQuery, ranked } from "../search/query.ts";
import { bounded, isoDate } from "../validate.ts";
import { present, presentOne } from "./files-shared.ts";

/** The orders a person can choose. Only these texts ever reach the query. */
const ORDER: Record<string, string> = {
  recent: "f.date_texte IS NULL, f.date_texte DESC, f.name",
  old: "f.date_texte IS NULL, f.date_texte, f.name",
  name: "f.name COLLATE NOCASE",
  "name-desc": "f.name COLLATE NOCASE DESC",
  added: "f.created_at DESC, f.name",
  folder: "d.name IS NULL, d.name COLLATE NOCASE, f.name COLLATE NOCASE",
  "folder-desc": "d.name IS NULL, d.name COLLATE NOCASE DESC, f.name COLLATE NOCASE",
};

type Clause = { sql: string; args: string[] };
const chosen = (q: URLSearchParams, key: string) => {
  const list = (q.get(key) ?? "").split(",").filter(Boolean);
  if (list.length > 50) throw new ApiError(400, "Choisissez 50 éléments au maximum.");
  return list;
};

/** The filters of the address, turned into SQL conditions. */
function filters(db: DB, q: URLSearchParams): Clause[] {
  const out: Clause[] = [];
  const folder = q.get("folder");
  if (folder) {
    const args = q.get("exact") ? [folder] : subtree(db, "folders", folder);
    out.push({ sql: `f.folder_id IN (${marks(args)})`, args });
  }
  if (q.get("unfiled")) out.push({ sql: "f.folder_id IS NULL", args: [] });
  if (q.get("missing")) out.push({ sql: "f.stored_name IS NULL", args: [] });
  if (q.get("noKeyword")) out.push({ sql: "NOT EXISTS (SELECT 1 FROM file_keywords WHERE file_id = f.id)", args: [] });
  const from = isoDate(q.get("from"));
  const to = isoDate(q.get("to"));
  if (from) out.push({ sql: "f.date_texte >= ?", args: [from] });
  if (to) out.push({ sql: "f.date_texte <= ?", args: [to] });

  // "and": every chosen keyword and group. "or": at least one of them.
  const tags: Clause[] = [
    ...chosen(q, "keywords").map((k) => ({
      sql: "EXISTS (SELECT 1 FROM file_keywords WHERE file_id = f.id AND keyword_id = ?)",
      args: [k],
    })),
    ...chosen(q, "themes").map((t) => {
      const args = subtree(db, "themes", t);
      return { sql: `EXISTS (SELECT 1 FROM file_themes WHERE file_id = f.id AND theme_id IN (${marks(args)}))`, args };
    }),
  ];
  if (tags.length)
    out.push({
      sql: `(${tags.map((t) => t.sql).join(q.get("mode") === "or" ? " OR " : " AND ")})`,
      args: tags.flatMap((t) => t.args),
    });
  return out;
}

export function fileListRoutes(r: Router, app: App): void {
  const { db, search } = app;

  r.on("GET", "/api/files", "FILES_VIEW", (c) => {
    const q = c.url.searchParams;
    const words = parseQuery(q.get("q"));
    const found = words.length ? search.matching(words) : null;
    const clauses = filters(db, q);
    const limit = bounded(q.get("limit"), 20, 1, 500);
    const offset = bounded(q.get("offset"), 0, 0, 10_000_000);
    const sort = q.get("sort") ?? (found ? "best" : "recent");
    const query = (select: string, more: Clause[], end = "", ...last: number[]) => {
      const join = sort.startsWith("folder") ? "LEFT JOIN folders d ON d.id = f.folder_id" : "";
      const where = more.length ? `WHERE ${more.map((x) => x.sql).join(" AND ")}` : "";
      return all<FileRow & { n: number }>(
        db,
        `SELECT ${select} FROM files f ${join} ${where} ${end}`,
        ...more.flatMap((x) => x.args),
        ...last,
      );
    };

    let rows: FileRow[];
    let total: number;
    if (found && sort === "best") {
      let kept = found;
      if (clauses.length) {
        const allowed = new Set(query("f.id", clauses).map((x) => x.id));
        kept = found.filter((f) => allowed.has(f.id));
      }
      total = kept.length;
      const ids = ranked(kept, words)
        .slice(offset, offset + limit)
        .map((f) => f.id);
      const byId = new Map(all<FileRow>(db, `SELECT * FROM files WHERE id IN (${marks(ids)})`, ...ids).map((f) => [f.id, f]));
      rows = ids.flatMap((id) => byId.get(id) ?? []);
    } else {
      if (found)
        clauses.push({ sql: "f.id IN (SELECT value FROM json_each(?))", args: [JSON.stringify(found.map((f) => f.id))] });
      const order = Object.hasOwn(ORDER, sort) ? ORDER[sort] : ORDER.recent;
      total = query("count(*) n", clauses)[0]?.n ?? 0;
      rows = query("f.*", clauses, `ORDER BY ${order} LIMIT ? OFFSET ?`, limit, offset);
    }
    return {
      items: present(db, rows),
      total,
      offset,
      all: count(db, "SELECT count(*) n FROM files"),
      words,
      // Nothing found: is it a typing mistake, or are the other choices (folder, year…) in the way?
      ...(found && !total ? { suggestion: found.length ? null : search.suggestion(words), elsewhere: found.length } : {}),
    };
  });

  r.on("GET", "/api/files/years", "FILES_VIEW", () =>
    all<{ y: string }>(
      db,
      "SELECT DISTINCT substr(date_texte, 1, 4) y FROM files WHERE date_texte IS NOT NULL ORDER BY y DESC",
    ).map((x) => x.y),
  );

  /** The directions and ministries already used, the most frequent first. */
  r.on("GET", "/api/files/codes", "FILES_UPLOAD", () => {
    const dg = new Map<string, number>();
    const min = new Map<string, number>();
    const add = (map: Map<string, number>, key: string) => map.set(key, (map.get(key) ?? 0) + 1);
    for (const { name } of all<{ name: string }>(db, "SELECT name FROM files")) {
      const code = parseCote(name);
      if (!code) continue;
      add(dg, code.dg);
      add(min, code.min);
    }
    const top = (map: Map<string, number>) =>
      [...map]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 40)
        .map(([k]) => k);
    return { dg: top(dg), min: top(min) };
  });

  /** Before adding: is this document, or this number, already there? */
  r.on("GET", "/api/files/check", "FILES_UPLOAD", (c) => {
    const name = (c.url.searchParams.get("name") ?? "").slice(0, 250);
    const base = norm(splitExt(name)[0]);
    const code = parseCote(name);
    const start = code ? norm(`${code.num}.`) : base;
    const ids = search
      .documents()
      .filter((f) => f.name.startsWith(start))
      .slice(0, 5000)
      .map((f) => f.id);
    const like = all<FileRow>(db, "SELECT * FROM files WHERE id IN (SELECT value FROM json_each(?))", JSON.stringify(ids));
    // Without the extension: the same letter as .pdf and .docx is still the same letter.
    const same = like.find((f) => norm(splitExt(f.name)[0]) === base);
    const number =
      code && !same
        ? like.find((f) => {
            const other = parseCote(f.name);
            return other?.num === code.num && other.y === code.y;
          })
        : undefined;
    return { same: same ? presentOne(db, same) : null, number: number ? presentOne(db, number) : null };
  });

  /** What this person read last. */
  r.on("GET", "/api/files/seen", "FILES_VIEW", (c) =>
    present(
      db,
      all<FileRow>(
        db,
        "SELECT f.* FROM views v JOIN files f ON f.id = v.file_id WHERE v.user_id = ? ORDER BY v.seen_at DESC LIMIT 5",
        c.user?.id ?? "",
      ),
    ),
  );
  r.on("POST", "/api/files/:id/seen", "FILES_VIEW", (c) => {
    const [id, me] = [c.params.id ?? "", c.user?.id ?? ""];
    run(
      db,
      `INSERT INTO views SELECT ?, id, ? FROM files WHERE id = ? ON CONFLICT(user_id, file_id) DO UPDATE SET seen_at = excluded.seen_at`,
      me,
      now(),
      id,
    );
    run(
      db,
      "DELETE FROM views WHERE user_id = ? AND file_id NOT IN (SELECT file_id FROM views WHERE user_id = ? ORDER BY seen_at DESC LIMIT 30)",
      me,
      me,
    );
  });

  r.on("GET", "/api/stats", "DASHBOARD_VIEW", () => {
    const n = (sql: string, ...args: string[]) => count(db, `SELECT count(*) n FROM ${sql}`, ...args);
    return {
      files: n("files"),
      folders: n("folders"),
      keywords: n("keywords"),
      themes: n("themes"),
      users: n("users"),
      recent: n("files WHERE created_at >= ?", daysAgo(7)),
      noKeyword: n("files") - count(db, "SELECT count(DISTINCT file_id) n FROM file_keywords"),
      unfiled: n("files WHERE folder_id IS NULL"),
      missing: n("files WHERE stored_name IS NULL"),
      unusedKeywords: n("keywords k WHERE NOT EXISTS (SELECT 1 FROM file_keywords WHERE keyword_id = k.id)"),
      emptyFolders: n(
        `folders d WHERE NOT EXISTS (SELECT 1 FROM files WHERE folder_id = d.id)
          AND NOT EXISTS (SELECT 1 FROM folders WHERE parent_id = d.id)`,
      ),
      emptyThemes: n(
        `themes t WHERE NOT EXISTS (SELECT 1 FROM file_themes WHERE theme_id = t.id)
          AND NOT EXISTS (SELECT 1 FROM keyword_themes WHERE theme_id = t.id)
          AND NOT EXISTS (SELECT 1 FROM themes WHERE parent_id = t.id)`,
      ),
      topKeywords: all<{ id: string; name: string; files: number }>(
        db,
        `SELECT k.id, k.name, count(*) files FROM file_keywords fk JOIN keywords k ON k.id = fk.keyword_id
          GROUP BY k.id ORDER BY files DESC, k.name COLLATE NOCASE LIMIT 5`,
      ),
    };
  });
}
