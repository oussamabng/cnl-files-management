// Folders and groups are two trees with the same shape.
import { all, type DB } from "./query.ts";
import type { NodeRow } from "./rows.ts";

export type TreeTable = "folders" | "themes";

/** The item itself plus everything below it. */
export const subtree = (db: DB, table: TreeTable, id: string): string[] =>
  all<{ id: string }>(
    db,
    `WITH RECURSIVE t(id) AS (SELECT ? UNION SELECT c.id FROM ${table} c JOIN t ON c.parent_id = t.id) SELECT id FROM t`,
    id,
  ).map((r) => r.id);

type Item = Pick<NodeRow, "id" | "name" | "parent_id">;

/** id → ["Avis juridiques", "2025"] */
export function treePaths(rows: Item[]): Map<string, string[]> {
  const byId = new Map(rows.map((r) => [r.id, r]));
  const paths = new Map<string, string[]>();
  for (const row of rows) {
    const path: string[] = [];
    const seen = new Set<string>(); // damaged imported data could contain a loop
    for (let n: Item | undefined = row; n && !seen.has(n.id); n = n.parent_id ? byId.get(n.parent_id) : undefined) {
      seen.add(n.id);
      path.unshift(n.name);
    }
    paths.set(row.id, path);
  }
  return paths;
}

export const folderPaths = (db: DB) => treePaths(all<Item>(db, "SELECT id, name, parent_id FROM folders"));
