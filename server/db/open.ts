import Database from "better-sqlite3";
import { ensureSuperAdminRole } from "../security/access.ts";
import { MIGRATIONS } from "./migrations.ts";
import { type DB, norm, tx } from "./query.ts";

export const DB_FILE = "cnl-drive.db";

export function openDb(path: string): DB {
  const db = new Database(path);
  // WAL and FULL: a power cut never leaves a half-written database.
  db.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = FULL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;");
  const version = db.pragma("user_version", { simple: true }) as number;
  if (version > MIGRATIONS.length) {
    db.close();
    throw new Error("Ces données viennent d'une version plus récente de l'application. Installez la dernière version.");
  }
  MIGRATIONS.slice(version).forEach((step, i) => {
    tx(db, () => {
      db.exec(step);
      db.pragma(`user_version = ${version + i + 1}`);
    });
  });
  db.function("norm", { deterministic: true }, (value) => norm(value as string | null));
  ensureSuperAdminRole(db);
  return db;
}
