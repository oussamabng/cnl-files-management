// Accounts. Two rules everywhere: nobody gives a right they do not have, nobody touches someone who has more rights than them.
import { roleLabel, SUPER_ADMIN } from "../../shared/permissions.ts";
import type { App } from "../app.ts";
import { insertUser } from "../backup/import.ts";
import { all, byName, count, exists, marks, newId, now, run, tx } from "../db/query.ts";
import { ApiError } from "../http/errors.ts";
import type { Router } from "../http/router.ts";
import { holdsAll, loadUser, mustOutrank, type SessionUser } from "../security/access.ts";
import { hashPassword } from "../security/passwords.ts";
import { idList, newPassword } from "../validate.ts";
import { readAccount } from "./session.ts";

export function userRoutes(r: Router, { db, audit, sessions }: App): void {
  const find = (id: string) => {
    const user = loadUser(db, id);
    if (!user) throw new ApiError(404, "Cette personne n'existe plus.");
    return user;
  };
  const superAdmins = () =>
    count(db, "SELECT count(*) n FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = ?", SUPER_ADMIN);

  /** Returns the names of the roles. */
  function checkRoles(actor: SessionUser, roleIds: string[], target?: SessionUser): string[] {
    if (!roleIds.length) throw new ApiError(400, "Choisissez un rôle pour cette personne.");
    const roles = all<{ id: string; name: string }>(db, `SELECT id, name FROM roles WHERE id IN (${marks(roleIds)})`, ...roleIds);
    if (roles.length !== roleIds.length) throw new ApiError(404, "Le rôle choisi n'existe plus.");
    const makesSuper = roles.some((x) => x.name === SUPER_ADMIN);
    if (makesSuper && !actor.superAdmin)
      throw new ApiError(403, "Seul un super administrateur peut nommer un super administrateur.");
    const rights = all<{ p: string }>(
      db,
      `SELECT DISTINCT permission p FROM role_permissions WHERE role_id IN (${marks(roleIds)})`,
      ...roleIds,
    );
    if (
      !holdsAll(
        actor,
        rights.map((x) => x.p),
      )
    )
      throw new ApiError(403, "Vous ne pouvez pas donner un rôle qui a plus de droits que vous.");
    if (target?.superAdmin && !makesSuper && superAdmins() <= 1)
      throw new ApiError(400, "Il doit rester au moins un super administrateur.");
    return roles.map((x) => roleLabel(x.name));
  }
  const setRoles = (userId: string, roleIds: string[]) => {
    run(db, "DELETE FROM user_roles WHERE user_id = ?", userId);
    for (const id of roleIds) run(db, "INSERT INTO user_roles VALUES (?, ?)", userId, id);
  };
  const free = (email: string, except = "") => {
    if (exists(db, "SELECT 1 FROM users WHERE email = ? AND id <> ?", email, except))
      throw new ApiError(409, "Cet identifiant est déjà utilisé.");
  };

  r.on("GET", "/api/users", "USERS_VIEW", () =>
    all<{ id: string; name: string; created_at: string }>(
      db,
      "SELECT id, last_name || ' ' || first_name name, created_at FROM users",
    )
      .sort(byName)
      .map((u) => {
        const { permissions, ...rest } = find(u.id);
        return { ...rest, createdAt: u.created_at };
      }),
  );

  r.on("POST", "/api/users", "USERS_CREATE", async (c) => {
    if (!c.user) return;
    const b = await c.json();
    const who = readAccount(b);
    const roleIds = idList(b.roleIds, 50);
    const password = await hashPassword(newPassword(b.password, [who.email, who.firstName, who.lastName]));
    const roles = checkRoles(c.user, roleIds);
    const id = newId();
    tx(db, () => {
      free(who.email);
      // The person who created the account knows this password: its owner must choose their own.
      insertUser(db, { ...who, id, password, createdAt: now(), mustChangePassword: true });
      setRoles(id, roleIds);
      audit.write(c, "user.create", who.email, `Rôles : ${roles.join(", ")}`);
    });
    return { id };
  });

  r.on("PUT", "/api/users/:id", "USERS_UPDATE", async (c) => {
    if (!c.user) return;
    const b = await c.json();
    const who = readAccount(b);
    const roleIds = idList(b.roleIds, 50);
    if (b.password && c.params.id === c.user.id)
      throw new ApiError(400, "Pour votre propre mot de passe, utilisez « Changer mon mot de passe », en bas du menu.");
    const password = b.password ? await hashPassword(newPassword(b.password, [who.email, who.firstName, who.lastName])) : null;
    // The rights are checked after the slow part, with no pause before writing: nothing can change in between.
    const target = find(c.params.id ?? "");
    mustOutrank(c.user, target);
    const roles = checkRoles(c.user, roleIds, target);
    tx(db, () => {
      free(who.email, target.id);
      run(
        db,
        "UPDATE users SET email = ?, first_name = ?, last_name = ? WHERE id = ?",
        who.email,
        who.firstName,
        who.lastName,
        target.id,
      );
      if (password) run(db, "UPDATE users SET password = ?, must_change_password = 1 WHERE id = ?", password, target.id);
      setRoles(target.id, roleIds);
      const changes = [
        `Rôles : ${roles.join(", ")}`,
        password && "Nouveau mot de passe",
        who.email !== target.email && `Ancien identifiant : ${target.email}`,
      ];
      audit.write(c, "user.update", who.email, changes.filter(Boolean).join(". "));
    });
    if (password) sessions.closeOthers(target.id);
  });

  r.on("DELETE", "/api/users/:id", "USERS_DELETE", (c) => {
    if (!c.user) return;
    const target = find(c.params.id ?? "");
    if (target.id === c.user.id) throw new ApiError(400, "Vous ne pouvez pas supprimer votre propre compte.");
    mustOutrank(c.user, target);
    run(db, "DELETE FROM users WHERE id = ?", target.id);
    audit.write(c, "user.delete", target.email);
  });
}
