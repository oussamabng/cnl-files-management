import { createHash, randomBytes } from "node:crypto";
import type { Config } from "../config.ts";
import { DAY, type DB, now, one, run } from "../db/query.ts";
import { loadUser, type SessionUser } from "./access.ts";

const fingerprint = (token: string) => createHash("sha256").update(token).digest("hex");

/** Sessions kept in the database, so that they can be ended at any time. Only the fingerprint of the key is stored. */
export function createSessions(db: DB, config: Pick<Config, "tls" | "sessionHours" | "rememberDays">) {
  // "__Host-": the browser itself refuses this cookie from any other server or over plain HTTP.
  const name = config.tls ? "__Host-cnl_session" : "cnl_session";
  const flags = `Path=/; HttpOnly; SameSite=Strict${config.tls ? "; Secure" : ""}`;
  const pattern = new RegExp(`(?:^|;\\s*)${name}=([\\w-]{43})(?:;|$)`);
  const tokenOf = (cookie: string | undefined) => pattern.exec(cookie ?? "")?.[1];

  return {
    /** Returns the cookie to send. */
    open(userId: string, remember: boolean): string {
      const token = randomBytes(32).toString("base64url");
      const life = remember ? config.rememberDays * DAY : config.sessionHours * 3_600_000;
      run(db, "INSERT INTO sessions VALUES (?, ?, ?)", fingerprint(token), userId, new Date(Date.now() + life).toISOString());
      return `${name}=${token}; ${flags}${remember ? `; Max-Age=${life / 1000}` : ""}`;
    },
    user(cookie: string | undefined): SessionUser | null {
      const token = tokenOf(cookie);
      if (!token) return null;
      const s = one<{ user_id: string }>(
        db,
        "SELECT user_id FROM sessions WHERE token_hash = ? AND expires_at > ?",
        fingerprint(token),
        now(),
      );
      return s ? loadUser(db, s.user_id) : null;
    },
    close(cookie: string | undefined): string {
      const token = tokenOf(cookie);
      if (token) run(db, "DELETE FROM sessions WHERE token_hash = ?", fingerprint(token));
      return `${name}=; ${flags}; Max-Age=0`;
    },
    /** Ends every session of a person, except the one of `cookie`. */
    closeOthers(userId: string, cookie?: string) {
      const token = tokenOf(cookie);
      run(db, "DELETE FROM sessions WHERE user_id = ? AND token_hash <> ?", userId, token ? fingerprint(token) : "");
    },
    clean: () => void run(db, "DELETE FROM sessions WHERE expires_at <= ?", now()),
  };
}
export type Sessions = ReturnType<typeof createSessions>;
