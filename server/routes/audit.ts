// Reading the activity journal, on screen or as a file for a spreadsheet.
import { AUDIT_ACTIONS, type AuditAction } from "../../shared/audit.ts";
import type { App } from "../app.ts";
import { all, count, norm } from "../db/query.ts";
import type { AuditRow } from "../db/rows.ts";
import { disposition } from "../http/body.ts";
import type { Router } from "../http/router.ts";
import { bounded, isoDate } from "../validate.ts";

const MAX_EXPORT = 100_000;
const label = (action: string) => AUDIT_ACTIONS[action as AuditAction] ?? action;

/** A cell that starts like a formula would be run by Excel: the quote makes it a text. */
const cell = (value: string | null) => {
  const text = value ?? "";
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`;
};

export function auditRoutes(r: Router, { db, audit }: App): void {
  function where(q: URLSearchParams) {
    const sql: string[] = [];
    const args: string[] = [];
    const from = isoDate(q.get("from"));
    const to = isoDate(q.get("to"));
    // The days of the calendar on the wall, not of UTC.
    if (from) {
      sql.push("at >= ?");
      args.push(new Date(`${from}T00:00:00`).toISOString());
    }
    if (to) {
      sql.push("at <= ?");
      args.push(new Date(`${to}T23:59:59.999`).toISOString());
    }
    const kind = q.get("kind") ?? "";
    if (/^[a-z]+$/.test(kind)) {
      sql.push("action LIKE ?");
      args.push(`${kind}.%`);
    }
    const word = norm((q.get("q") ?? "").trim().slice(0, 100)).replace(/[\\%_]/g, "\\$&");
    if (word) {
      sql.push("(norm(user_name) LIKE ? ESCAPE '\\' OR norm(target) LIKE ? ESCAPE '\\' OR ip LIKE ? ESCAPE '\\')");
      args.push(...Array<string>(3).fill(`%${word}%`));
    }
    return { sql: sql.length ? `WHERE ${sql.join(" AND ")}` : "", args };
  }

  r.on("GET", "/api/audit", "AUDIT_VIEW", (c) => {
    const q = c.url.searchParams;
    const { sql, args } = where(q);
    const limit = bounded(q.get("limit"), 50, 1, 200);
    const offset = bounded(q.get("offset"), 0, 0, 10_000_000);
    const rows = all<AuditRow>(db, `SELECT * FROM audit_log ${sql} ORDER BY id DESC LIMIT ? OFFSET ?`, ...args, limit, offset);
    return {
      total: count(db, `SELECT count(*) n FROM audit_log ${sql}`, ...args),
      items: rows.map((x) => ({
        id: x.id,
        at: x.at,
        user: x.user_name,
        ip: x.ip,
        action: label(x.action),
        target: x.target,
        detail: x.detail,
      })),
    };
  });

  r.on("GET", "/api/audit/export", "AUDIT_VIEW", (c) => {
    const { sql, args } = where(c.url.searchParams);
    const rows = all<AuditRow>(db, `SELECT * FROM audit_log ${sql} ORDER BY id DESC LIMIT ?`, ...args, MAX_EXPORT);
    const lines = rows.map((x) => [x.at, x.user_name, x.ip, label(x.action), x.target, x.detail].map(cell).join(";"));
    audit.write(c, "audit.export", null, `${rows.length} ligne(s)`);
    c.res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": disposition("attachment", `Journal ${new Date().toISOString().slice(0, 10)}.csv`),
      "Cache-Control": "no-store",
    });
    // The mark at the start tells Excel that the accents are in UTF-8.
    c.res.end(
      `\ufeff${["Date (UTC)", "Personne", "Ordinateur", "Action", "Sur", "Détail"].map(cell).join(";")}\r\n${lines.join("\r\n")}`,
    );
  });
}
