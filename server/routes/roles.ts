import { PERMISSIONS, SUPER_ADMIN, withNeeded } from "../../shared/permissions.ts";
import type { App } from "../app.ts";
import { all, count, newId, norm, now, one, run, tx } from "../db/query.ts";
import type { RoleRow } from "../db/rows.ts";
import { ApiError } from "../http/errors.ts";
import type { Json, Router } from "../http/router.ts";
import { holdsAll, type SessionUser } from "../security/access.ts";
import { idList, optional, text } from "../validate.ts";

export function roleRoutes(r: Router, { db, audit }: App): void {
  const rightsOf = (id: string) =>
    all<{ p: string }>(db, "SELECT permission p FROM role_permissions WHERE role_id = ?", id).map((x) => x.p);

  /** The super administrator role never changes, and a role stronger than one's own is out of reach. */
  function editable(actor: SessionUser | null, id: string): RoleRow {
    const role = one<RoleRow>(db, "SELECT * FROM roles WHERE id = ?", id);
    if (!role || !actor) throw new ApiError(404, "Ce rôle n'existe plus.");
    if (role.name === SUPER_ADMIN) throw new ApiError(400, "Le super administrateur a toujours tous les droits.");
    if (!holdsAll(actor, rightsOf(id))) throw new ApiError(403, "Ce rôle a des droits que vous n'avez pas.");
    return role;
  }

  function save(actor: SessionUser | null, id: string, b: Json) {
    const name = text(b.name, "Le nom du rôle", 80);
    const description = optional(b.description, "La description", 300);
    const rights = withNeeded(idList(b.permissions));
    if ([norm(SUPER_ADMIN), "super administrateur"].includes(norm(name))) throw new ApiError(400, "Ce nom est réservé.");
    const others = all<{ name: string }>(db, "SELECT name FROM roles WHERE id <> ?", id);
    if (others.some((x) => norm(x.name) === norm(name))) throw new ApiError(409, "Un rôle porte déjà ce nom.");
    if (!actor || !holdsAll(actor, rights)) throw new ApiError(403, "Vous ne pouvez pas donner un droit que vous n'avez pas.");
    tx(db, () => {
      run(
        db,
        "INSERT INTO roles VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, description = excluded.description",
        id,
        name,
        description,
        now(),
      );
      run(db, "DELETE FROM role_permissions WHERE role_id = ?", id);
      for (const p of rights) run(db, "INSERT INTO role_permissions VALUES (?, ?)", id, p);
    });
    return { id, name, rights };
  }

  r.on("GET", "/api/roles", "user", (c) => {
    const mine = c.user?.permissions ?? [];
    if (!mine.includes("ROLES_VIEW") && !mine.includes("USERS_VIEW"))
      throw new ApiError(403, "Votre rôle ne permet pas de voir cette page.");
    return all<RoleRow & { users: number }>(
      db,
      `SELECT r.*, (SELECT count(*) FROM user_roles WHERE role_id = r.id) users FROM roles r
        ORDER BY r.name = ? DESC, r.name COLLATE NOCASE`,
      SUPER_ADMIN,
    ).map((x) => ({
      id: x.id,
      name: x.name,
      description: x.description,
      users: x.users,
      createdAt: x.created_at,
      locked: x.name === SUPER_ADMIN,
      permissions: x.name === SUPER_ADMIN ? [...PERMISSIONS] : withNeeded(rightsOf(x.id)),
    }));
  });
  r.on("POST", "/api/roles", "ROLES_CREATE", async (c) => {
    const saved = save(c.user, newId(), await c.json());
    audit.write(c, "role.create", saved.name, saved.rights.join(", "));
    return { id: saved.id };
  });
  r.on("PUT", "/api/roles/:id", "ROLES_UPDATE", async (c) => {
    const body = await c.json();
    const saved = save(c.user, editable(c.user, c.params.id ?? "").id, body);
    audit.write(c, "role.update", saved.name, saved.rights.join(", "));
    return { id: saved.id };
  });
  r.on("DELETE", "/api/roles/:id", "ROLES_DELETE", (c) => {
    const role = editable(c.user, c.params.id ?? "");
    const n = count(db, "SELECT count(*) n FROM user_roles WHERE role_id = ?", role.id);
    if (n) throw new ApiError(400, `${n} personne${n > 1 ? "s ont" : " a"} encore ce rôle. Donnez-leur d'abord un autre rôle.`);
    run(db, "DELETE FROM roles WHERE id = ?", role.id);
    audit.write(c, "role.delete", role.name);
  });
}
