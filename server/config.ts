// Settings of the server, read once at the start. Everything has a safe default; see .env.example.
import { readFileSync } from "node:fs";
import { hostname } from "node:os";
import { join, resolve } from "node:path";

export type Config = {
  host: string;
  port: number;
  /** Extra names this server answers to, for example "cnl-drive.wilaya.local". */
  allowedHosts: string[];
  /** Database, documents, backups and logs. */
  dataDir: string;
  backupDir: string;
  logDir: string;
  /** The built web pages. */
  webDir: string;
  maxUploadBytes: number;
  sessionHours: number;
  rememberDays: number;
  backupKeep: number;
  auditDays: number;
  tls: Tls | null;
  /** Backups, cleaning and preparation of the search. Off in the tests, which call them one by one. */
  background: boolean;
  version: string;
};
type Tls = { pfx: Buffer; passphrase?: string } | { cert: Buffer; key: Buffer; passphrase?: string };

type Env = Record<string, string | undefined>;

export class ConfigError extends Error {}

function wholeNumber(env: Env, name: string, fallback: number, min: number, max: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new ConfigError(`${name} doit être un nombre entier entre ${min} et ${max} (reçu : « ${raw} »).`);
  return n;
}

function readTls(env: Env): Tls | null {
  const read = (name: string, path: string) => {
    try {
      return readFileSync(path);
    } catch {
      throw new ConfigError(`${name} : le fichier « ${path} » ne peut pas être lu.`);
    }
  };
  const passphrase = env.CNL_TLS_PASSPHRASE || undefined;
  if (env.CNL_TLS_PFX) return { pfx: read("CNL_TLS_PFX", env.CNL_TLS_PFX), passphrase };
  if (!env.CNL_TLS_CERT && !env.CNL_TLS_KEY) return null;
  // Half a configuration must never silently fall back to unencrypted HTTP.
  if (!env.CNL_TLS_CERT || !env.CNL_TLS_KEY) throw new ConfigError("CNL_TLS_CERT et CNL_TLS_KEY doivent être donnés ensemble.");
  return {
    cert: read("CNL_TLS_CERT", env.CNL_TLS_CERT),
    key: read("CNL_TLS_KEY", env.CNL_TLS_KEY),
    passphrase,
  };
}

const defaultDataDir = (env: Env) =>
  process.platform === "win32" && env.ProgramData ? join(env.ProgramData, "CNL Drive", "data") : resolve("data");

export function loadConfig(env: Env, version: string, webDir: string): Config {
  const dataDir = resolve(env.CNL_DATA_DIR || defaultDataDir(env));
  return {
    host: env.CNL_HOST || "0.0.0.0",
    port: wholeNumber(env, "CNL_PORT", 8080, 0, 65_535),
    allowedHosts: (env.CNL_ALLOWED_HOSTS ?? "")
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean),
    dataDir,
    backupDir: resolve(env.CNL_BACKUP_DIR || join(dataDir, "sauvegardes")),
    logDir: resolve(env.CNL_LOG_DIR || join(dataDir, "journaux")),
    webDir,
    maxUploadBytes: wholeNumber(env, "CNL_MAX_UPLOAD_MB", 500, 1, 10_000) * 1024 * 1024,
    sessionHours: wholeNumber(env, "CNL_SESSION_HOURS", 12, 1, 72),
    rememberDays: wholeNumber(env, "CNL_REMEMBER_DAYS", 30, 1, 90),
    backupKeep: wholeNumber(env, "CNL_BACKUP_KEEP", 3, 1, 60),
    auditDays: wholeNumber(env, "CNL_AUDIT_DAYS", 730, 365, 3650),
    tls: readTls(env),
    background: true,
    version,
  };
}

/** Names under which this computer is known, without the port. */
export const ownNames = () => ["localhost", hostname().toLowerCase()];
