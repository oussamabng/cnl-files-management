// Who someone is, what they may do, and over whom.
import { PERMISSIONS, type Permission, SUPER_ADMIN } from "../../shared/permissions.ts";
import { all, type DB, exists, newId, now, one, run } from "../db/query.ts";
import type { UserRow } from "../db/rows.ts";
import { ApiError } from "../http/errors.ts";

export type SessionUser = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: { id: string; name: string }[];
  permissions: Permission[];
  superAdmin: boolean;
  /** Their password was given by someone else or no longer meets the rules: nothing is possible before changing it. */
  mustChangePassword: boolean;
};

export function ensureSuperAdminRole(db: DB): string {
  const known = one<{ id: string }>(db, "SELECT id FROM roles WHERE name = ?", SUPER_ADMIN)?.id;
  const id = known ?? newId();
  if (!known) run(db, "INSERT INTO roles VALUES (?, ?, ?, ?)", id, SUPER_ADMIN, "Tous les droits", now());
  for (const p of PERMISSIONS) run(db, "INSERT OR IGNORE INTO role_permissions VALUES (?, ?)", id, p);
  return id;
}

export const hasSuperAdmin = (db: DB) =>
  exists(db, "SELECT 1 FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE r.name = ? LIMIT 1", SUPER_ADMIN);

/** Read again at every request: a right taken away stops working at once. */
export function loadUser(db: DB, id: string): SessionUser | null {
  const u = one<UserRow>(db, "SELECT * FROM users WHERE id = ?", id);
  if (!u) return null;
  const roles = all<{ id: string; name: string }>(
    db,
    "SELECT r.id, r.name FROM user_roles ur JOIN roles r ON r.id = ur.role_id WHERE ur.user_id = ? ORDER BY r.name",
    id,
  );
  const superAdmin = roles.some((r) => r.name === SUPER_ADMIN);
  const owned = new Set(
    all<{ p: string }>(
      db,
      "SELECT DISTINCT permission p FROM role_permissions WHERE role_id IN (SELECT role_id FROM user_roles WHERE user_id = ?)",
      id,
    ).map((r) => r.p),
  );
  return {
    id: u.id,
    email: u.email,
    firstName: u.first_name,
    lastName: u.last_name,
    roles,
    superAdmin,
    permissions: superAdmin ? [...PERMISSIONS] : PERMISSIONS.filter((p) => owned.has(p)),
    mustChangePassword: !!u.must_change_password,
  };
}

export const holdsAll = (actor: SessionUser, permissions: readonly string[]) =>
  actor.superAdmin || permissions.every((p) => (actor.permissions as string[]).includes(p));

/**
 * Nobody may change, delete or give a new password to someone who can do more than they can:
 * otherwise managing accounts would be a way to take any right.
 */
export function mustOutrank(actor: SessionUser, target: SessionUser): void {
  if ((target.superAdmin && !actor.superAdmin) || !holdsAll(actor, target.permissions))
    throw new ApiError(403, "Cette personne a des droits que vous n'avez pas. Demandez à un super administrateur.");
}
