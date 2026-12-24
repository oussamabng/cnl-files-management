// Signing in and out, one's own password, and the creation of the first administrator.

import { passwordProblem } from "../../shared/password-policy.ts";
import type { App } from "../app.ts";
import { insertUser } from "../backup/import.ts";
import { exists, newId, now, one, run, tx } from "../db/query.ts";
import type { UserRow } from "../db/rows.ts";
import { getSetting, setSetting } from "../db/settings.ts";
import { ApiError } from "../http/errors.ts";
import type { Ctx, Router } from "../http/router.ts";
import { ensureSuperAdminRole, hasSuperAdmin, loadUser } from "../security/access.ts";
import { LoginGuard } from "../security/login-guard.ts";
import { checkPassword, hashPassword, isOutdatedHash, NOBODY } from "../security/passwords.ts";
import { newPassword, optional, text } from "../validate.ts";

const account = (body: Record<string, unknown>) => ({
  email: text(body.email, "L'identifiant"),
  firstName: text(body.firstName, "Le prénom"),
  lastName: text(body.lastName, "Le nom"),
});

export { account as readAccount };

export function sessionRoutes(r: Router, app: App): void {
  const { db, sessions, audit } = app;
  const perAccount = new LoginGuard(5);
  const perComputer = new LoginGuard(30);

  /** To call before checking a password or a code, with nothing to wait for in between; then `rightTry` if it is correct. */
  function countTry(c: Ctx, login: string) {
    const wait = Math.max(perAccount.wait(login), perComputer.wait(c.ip));
    if (wait) throw new ApiError(429, `Trop d'essais. Attendez ${wait} secondes, puis recommencez.`);
    perAccount.count(login);
    perComputer.count(c.ip);
  }
  function rightTry(c: Ctx, login: string) {
    perAccount.forget(login);
    perComputer.takeBack(c.ip);
  }

  r.on("GET", "/api/state", "public", (c) => ({
    needsSetup: !hasSuperAdmin(db),
    user: c.user,
    org: getSetting(db, "org"),
    // The exact version helps an attacker choose a weakness: only for people who are signed in.
    version: c.user ? app.config.version : null,
    maxUploadBytes: app.config.maxUploadBytes,
  }));

  r.on("GET", "/api/health", "public", () => ({ ok: exists(db, "SELECT 1") }));

  r.on("POST", "/api/login", "public", async (c) => {
    const body = await c.json();
    const login = text(body.email, "L'identifiant");
    const password = typeof body.password === "string" ? body.password.slice(0, 1000) : "";
    countTry(c, login);
    const row = one<UserRow>(db, "SELECT * FROM users WHERE email = ?", login);
    const good = await checkPassword(password, row?.password ?? NOBODY);
    if (!row || !good) {
      audit.write({ user: null, ip: c.ip }, "session.failed", login);
      throw new ApiError(401, "L'identifiant ou le mot de passe n'est pas correct.");
    }
    rightTry(c, login);
    // Only now is the password known: a good moment to strengthen its fingerprint, and to have it changed if it is too weak.
    if (isOutdatedHash(row.password)) run(db, "UPDATE users SET password = ? WHERE id = ?", await hashPassword(password), row.id);
    if (passwordProblem(password, [row.email, row.first_name, row.last_name]))
      run(db, "UPDATE users SET must_change_password = 1 WHERE id = ?", row.id);
    const user = loadUser(db, row.id);
    audit.write({ user, ip: c.ip }, "session.login");
    c.res.setHeader("Set-Cookie", sessions.open(row.id, body.remember === true));
    return { user };
  });

  r.on("POST", "/api/logout", "public", (c) => {
    if (c.user) audit.write(c, "session.logout");
    c.res.setHeader("Set-Cookie", sessions.close(c.req.headers.cookie));
  });

  r.on("PUT", "/api/me/password", "user", async (c) => {
    const me = c.user;
    if (!me) return;
    const body = await c.json();
    const current = typeof body.current === "string" ? body.current.slice(0, 1000) : "";
    countTry(c, me.email);
    const row = one<UserRow>(db, "SELECT * FROM users WHERE id = ?", me.id);
    if (!row || !(await checkPassword(current, row.password)))
      throw new ApiError(400, "Le mot de passe actuel n'est pas correct.");
    rightTry(c, me.email);
    const next = newPassword(body.next, [me.email, me.firstName, me.lastName]);
    if (next === current) throw new ApiError(400, "Choisissez un mot de passe différent de l'actuel.");
    run(db, "UPDATE users SET password = ?, must_change_password = 0 WHERE id = ?", await hashPassword(next), me.id);
    sessions.closeOthers(me.id, c.req.headers.cookie); // whoever knew the old one is signed out
    audit.write(c, "session.password");
  });

  r.on("POST", "/api/setup", "public", async (c) => {
    const body = await c.json();
    checkSetupCode(c, body.code);
    const who = account(body);
    const password = await hashPassword(newPassword(body.password, [who.email, who.firstName, who.lastName]));
    const org = optional(body.org, "Le nom de la structure", 120) ?? "";
    const id = newId();
    tx(db, () => {
      if (hasSuperAdmin(db)) throw new ApiError(403, "L'application est déjà installée.");
      if (exists(db, "SELECT 1 FROM users WHERE email = ?", who.email))
        throw new ApiError(409, "Cet identifiant est déjà utilisé.");
      insertUser(db, { ...who, id, password, createdAt: now(), mustChangePassword: false });
      run(db, "INSERT INTO user_roles VALUES (?, ?)", id, ensureSuperAdminRole(db));
      if (org) setSetting(db, "org", org);
    });
    app.setupCode.prepare(); // no longer needed: removes the file
    const user = loadUser(db, id);
    audit.write({ user, ip: c.ip }, "setup.admin", who.email);
    c.res.setHeader("Set-Cookie", sessions.open(id, false));
    return { user };
  });

  /** Lets the first screen say at once that the code is wrong. */
  r.on("POST", "/api/setup/code", "public", async (c) => checkSetupCode(c, (await c.json()).code));

  function checkSetupCode(c: Ctx, code: unknown) {
    if (hasSuperAdmin(db)) throw new ApiError(403, "L'application est déjà installée.");
    countTry(c, "installation");
    if (!app.setupCode.matches(code)) throw new ApiError(403, "Ce code d'installation n'est pas correct.");
    rightTry(c, "installation");
  }
}
