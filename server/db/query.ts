// The few functions through which all SQL goes. Values are always passed as parameters, never written in the text of a query.
import { randomUUID } from "node:crypto";
import type Database from "better-sqlite3";

export type DB = Database.Database;
type Value = string | number | null;

export const newId = () => randomUUID();
export const now = () => new Date().toISOString();
export const DAY = 86_400_000;
export const daysAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString();

export const all = <T>(db: DB, sql: string, ...args: Value[]) => db.prepare<Value[], T>(sql).all(...args);
export const one = <T>(db: DB, sql: string, ...args: Value[]) => db.prepare<Value[], T>(sql).get(...args);
export const run = (db: DB, sql: string, ...args: Value[]) => db.prepare<Value[]>(sql).run(...args);
export const exists = (db: DB, sql: string, ...args: Value[]) => one(db, sql, ...args) !== undefined;
export const count = (db: DB, sql: string, ...args: Value[]) => one<{ n: number }>(db, sql, ...args)?.n ?? 0;
/** "?,?,?" for an IN (…) with as many values as the list. */
export const marks = (list: readonly unknown[]) => list.map(() => "?").join(",");

/** All or nothing. */
export function tx<T>(db: DB, work: () => T): T {
  db.exec("BEGIN IMMEDIATE");
  try {
    const result = work();
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.inTransaction) db.exec("ROLLBACK");
    throw e;
  }
}

/** Lower case, no accents: "Hypothèque" and "hypotheque" must match. */
export function norm(value: string | null | undefined): string {
  const s = value ?? "";
  // biome-ignore lint/suspicious/noControlCharactersInRegex: plain ASCII, the usual case, needs no conversion
  if (/^[\x00-\x7f]*$/.test(s)) return s.toLowerCase();
  return s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/œ/gi, "oe").replace(/’/g, "'").toLowerCase();
}

const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" });
export const byName = (a: { name: string }, b: { name: string }) => collator.compare(a.name, b.name);
