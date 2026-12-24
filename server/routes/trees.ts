// Folders and groups (called "themes" in the code): two trees with the same rules.

import type { AuditAction } from "../../shared/audit.ts";
import type { Permission } from "../../shared/permissions.ts";
import type { App } from "../app.ts";
import { all, byName, exists, newId, norm, now, one, run } from "../db/query.ts";
import type { NodeRow } from "../db/rows.ts";
import { subtree, type TreeTable } from "../db/tree.ts";
import { ApiError } from "../http/errors.ts";
import type { Router } from "../http/router.ts";
import { optionalId, text } from "../validate.ts";

type Tree = {
  table: TreeTable;
  /** One of these rights is enough to see the tree. */
  see: Permission[];
  create: Permission;
  update: Permission;
  remove: Permission;
  audit: "folder" | "theme";
  gone: string;
  taken: string;
  loop: string;
  hasChildren: string;
  /** What it still holds, and what to say about it. */
  content: { sql: string; message: string };
  /** Which documents are in which node. */
  links: { table: string; node: string; file: string };
};

const TREES: Tree[] = [
  {
    table: "folders",
    see: ["FOLDERS_VIEW", "FILES_VIEW"],
    create: "FOLDERS_CREATE",
    update: "FOLDERS_UPDATE",
    remove: "FOLDERS_DELETE",
    audit: "folder",
    gone: "Ce dossier n'existe plus.",
    taken: "Un dossier porte déjà ce nom à cet endroit.",
    loop: "Un dossier ne peut pas être rangé dans lui-même.",
    hasChildren: "Le dossier contient encore d'autres dossiers. Videz-le d'abord.",
    content: {
      sql: "SELECT 1 FROM files WHERE folder_id = ? LIMIT 1",
      message: "Ce dossier contient encore des documents. Déplacez-les d'abord.",
    },
    links: { table: "files", node: "folder_id", file: "id" },
  },
  {
    table: "themes",
    see: ["FILTERS_VIEW"],
    create: "FILTERS_CREATE",
    update: "FILTERS_UPDATE",
    remove: "FILTERS_DELETE",
    audit: "theme",
    gone: "Ce groupe n'existe plus.",
    taken: "Un groupe porte déjà ce nom à cet endroit.",
    loop: "Un groupe ne peut pas être rangé dans lui-même.",
    hasChildren: "Le groupe contient encore d'autres groupes. Videz-le d'abord.",
    content: {
      sql: "SELECT 1 FROM keyword_themes WHERE theme_id = ? LIMIT 1",
      message: "Ce groupe contient encore des mots-clés. Retirez-les d'abord.",
    },
    links: { table: "file_themes", node: "theme_id", file: "file_id" },
  },
];

export function treeRoutes(r: Router, app: App): void {
  for (const tree of TREES) treeRoute(r, app, tree);
}

function treeRoute(r: Router, { db, audit }: App, tree: Tree): void {
  const { table } = tree;
  const find = (id: string) => {
    const node = one<NodeRow>(db, `SELECT * FROM ${table} WHERE id = ?`, id);
    if (!node) throw new ApiError(404, tree.gone);
    return node;
  };
  const action = (what: "create" | "update" | "delete") => `${tree.audit}.${what}` as AuditAction;

  function check(name: string, parent: string | null, id = "") {
    if (parent) find(parent);
    if (id && parent && subtree(db, table, id).includes(parent)) throw new ApiError(400, tree.loop);
    const brothers = all<{ name: string }>(
      db,
      `SELECT name FROM ${table} WHERE ifnull(parent_id, '') = ? AND id <> ?`,
      parent ?? "",
      id,
    );
    if (brothers.some((x) => norm(x.name) === norm(name))) throw new ApiError(409, tree.taken);
  }

  /** Documents of each node and of everything below it. */
  function countFiles(rows: NodeRow[]): Map<string, number> {
    const { links } = tree;
    type Total = { id: string; n: number };
    const own = new Map(
      all<Total>(db, `SELECT ${links.node} id, count(*) n FROM ${links.table} WHERE ${links.node} IS NOT NULL GROUP BY 1`).map(
        (x) => [x.id, x.n],
      ),
    );
    if (table === "folders") {
      // A document has one folder: each folder adds what it holds to all those above it.
      const parentOf = new Map(rows.map((x) => [x.id, x.parent_id]));
      const total = new Map<string, number>();
      for (const [id, n] of own) {
        const seen = new Set<string>(); // damaged imported data could contain a loop
        for (let at: string | null | undefined = id; at && !seen.has(at); at = parentOf.get(at)) {
          seen.add(at);
          total.set(at, (total.get(at) ?? 0) + n);
        }
      }
      return total;
    }
    // A document can be in a group and in the one below it: counted once.
    const sql = `WITH RECURSIVE up(id, root) AS (
        SELECT id, id FROM ${table} WHERE id IN (SELECT parent_id FROM ${table})
        UNION SELECT c.id, up.root FROM ${table} c JOIN up ON c.parent_id = up.id)
      SELECT up.root id, count(DISTINCT l.${links.file}) n FROM up JOIN ${links.table} l ON l.${links.node} = up.id GROUP BY up.root`;
    for (const { id, n } of all<Total>(db, sql)) own.set(id, n);
    return own;
  }

  r.on("GET", `/api/${table}`, "user", (c) => {
    if (!tree.see.some((p) => c.user?.permissions.includes(p)))
      throw new ApiError(403, "Votre rôle ne permet pas de voir cette page.");
    const rows = all<NodeRow & { n: number }>(db, `SELECT rowid n, * FROM ${table}`).sort(byName);
    const files = countFiles(rows);
    const children = new Map<string, number>();
    for (const { parent_id } of rows) if (parent_id) children.set(parent_id, (children.get(parent_id) ?? 0) + 1);
    return rows.map((x) => ({
      id: x.id,
      n: x.n,
      name: x.name,
      parentId: x.parent_id,
      files: files.get(x.id) ?? 0,
      children: children.get(x.id) ?? 0,
    }));
  });

  r.on("POST", `/api/${table}`, tree.create, async (c) => {
    const b = await c.json();
    const name = text(b.name, "Le nom", 120);
    const parentId = optionalId(b.parentId);
    check(name, parentId);
    const id = newId();
    run(db, `INSERT INTO ${table} VALUES (?, ?, ?, ?, ?)`, id, name, parentId, now(), now());
    audit.write(c, action("create"), name);
    return { id, name, parentId };
  });

  r.on("PUT", `/api/${table}/:id`, tree.update, async (c) => {
    const b = await c.json();
    const name = text(b.name, "Le nom", 120);
    const parentId = optionalId(b.parentId);
    const node = find(c.params.id ?? "");
    check(name, parentId, node.id);
    run(db, `UPDATE ${table} SET name = ?, parent_id = ?, updated_at = ? WHERE id = ?`, name, parentId, now(), node.id);
    const changes = [name !== node.name && `Ancien nom : ${node.name}`, parentId !== node.parent_id && "Déplacé"].filter(Boolean);
    audit.write(c, action("update"), name, changes.join(". ") || null);
  });

  r.on("DELETE", `/api/${table}/:id`, tree.remove, (c) => {
    const node = find(c.params.id ?? "");
    if (exists(db, `SELECT 1 FROM ${table} WHERE parent_id = ? LIMIT 1`, node.id)) throw new ApiError(400, tree.hasChildren);
    if (exists(db, tree.content.sql, node.id)) throw new ApiError(400, tree.content.message);
    run(db, `DELETE FROM ${table} WHERE id = ?`, node.id);
    audit.write(c, action("delete"), node.name);
  });
}
