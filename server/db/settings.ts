import { type DB, one, run } from "./query.ts";

/** Every setting kept in the database. "" means not set. */
export type SettingKey =
  | "org"
  | "auto_every"
  | "auto_last"
  | "auto_error"
  | "last_backup"
  /** When the old version was imported, and the documents already taken from it (id there → fingerprint). */
  | "legacy_at"
  | "legacy_seen";

export const getSetting = (db: DB, key: SettingKey): string =>
  one<{ value: string }>(db, "SELECT value FROM settings WHERE key = ?", key)?.value ?? "";

export const setSetting = (db: DB, key: SettingKey, value: string) =>
  run(db, "INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
