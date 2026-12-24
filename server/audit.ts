// The activity journal: who did what, when, from which computer. Written once, never changed (see the triggers in migrations.ts).

import type { AuditAction } from "../shared/audit.ts";
import { type DB, daysAgo, now, run } from "./db/query.ts";
import type { SessionUser } from "./security/access.ts";

type Who = { user: Pick<SessionUser, "id" | "firstName" | "lastName"> | null; ip: string };
const SYSTEM: Who = { user: null, ip: "serveur" };

export function createAudit(db: DB) {
  /** Reading a long document asks for it piece by piece: one line is enough. */
  const recent = new Map<string, number>();
  const write = (who: Who, action: AuditAction, target?: string | null, detail?: string | null) =>
    void run(
      db,
      "INSERT INTO audit_log (at, user_id, user_name, ip, action, target, detail) VALUES (?, ?, ?, ?, ?, ?, ?)",
      now(),
      who.user?.id ?? null,
      who.user ? `${who.user.firstName} ${who.user.lastName}` : "",
      who.ip,
      action,
      target?.slice(0, 500) ?? null,
      detail?.slice(0, 1000) ?? null,
    );
  return {
    write,
    system: (action: AuditAction, target?: string | null, detail?: string | null) => write(SYSTEM, action, target, detail),
    /** At most one line every ten minutes for the same person, action and document. */
    once(who: Who, action: AuditAction, id: string, target: string) {
      const key = `${who.user?.id} ${action} ${id}`;
      const at = Date.now();
      if (at - (recent.get(key) ?? 0) < 600_000) return;
      if (recent.size > 5000) recent.clear();
      recent.set(key, at);
      write(who, action, target);
    },
    clean: (days: number) => void run(db, "DELETE FROM audit_log WHERE at < ?", daysAgo(Math.max(366, days))),
  };
}
export type Audit = ReturnType<typeof createAudit>;
