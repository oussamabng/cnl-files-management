import type { App } from "../app.ts";
import { all, byName, newId, norm, one, run, tx } from "../db/query.ts";
import { ApiError } from "../http/errors.ts";
import type { Json, Router } from "../http/router.ts";
import { idList, text } from "../validate.ts";
import { checkLinks } from "./files-shared.ts";

type Keyword = { id: string; name: string };

export function keywordRoutes(r: Router, { db, audit }: App): void {
  const find = (id: string) => {
    const keyword = one<Keyword>(db, "SELECT id, name FROM keywords WHERE id = ?", id);
    if (!keyword) throw new ApiError(404, "Ce mot-clé n'existe plus.");
    return keyword;
  };
  function save(id: string, b: Json) {
    const name = text(b.name, "Le mot-clé", 80);
    const themeIds = idList(b.themeIds, 200);
    const others = all<{ name: string }>(db, "SELECT name FROM keywords WHERE id <> ?", id);
    if (others.some((x) => norm(x.name) === norm(name))) throw new ApiError(409, "Ce mot-clé existe déjà.");
    checkLinks(db, null, [], themeIds);
    tx(db, () => {
      run(db, "INSERT INTO keywords VALUES (?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name", id, name);
      run(db, "DELETE FROM keyword_themes WHERE keyword_id = ?", id);
      for (const t of themeIds) run(db, "INSERT INTO keyword_themes VALUES (?, ?)", id, t);
    });
    return { id, name, themeIds };
  }

  r.on("GET", "/api/keywords", "FILTERS_VIEW", () => {
    const groups = new Map<string, string[]>();
    for (const { k, t } of all<{ k: string; t: string }>(db, "SELECT keyword_id k, theme_id t FROM keyword_themes"))
      groups.set(k, [...(groups.get(k) ?? []), t]);
    return all<Keyword & { files: number }>(
      db,
      "SELECT k.id, k.name, (SELECT count(*) FROM file_keywords WHERE keyword_id = k.id) files FROM keywords k",
    )
      .map((k) => ({ ...k, themeIds: groups.get(k.id) ?? [] }))
      .sort(byName);
  });
  r.on("POST", "/api/keywords", "FILTERS_CREATE", async (c) => {
    const saved = save(newId(), await c.json());
    audit.write(c, "keyword.create", saved.name);
    return saved;
  });
  r.on("PUT", "/api/keywords/:id", "FILTERS_UPDATE", async (c) => {
    const before = find(c.params.id ?? "");
    const saved = save(before.id, await c.json());
    audit.write(c, "keyword.update", saved.name, saved.name === before.name ? null : `Ancien nom : ${before.name}`);
    return saved;
  });
  r.on("DELETE", "/api/keywords/:id", "FILTERS_DELETE", (c) => {
    const keyword = find(c.params.id ?? "");
    run(db, "DELETE FROM keywords WHERE id = ?", keyword.id);
    audit.write(c, "keyword.delete", keyword.name);
  });
}
