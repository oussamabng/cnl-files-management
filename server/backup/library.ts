// The backups kept on the server, all in one folder chosen by whoever installed it (CNL_BACKUP_DIR).
// A name coming from the network is only used if it is exactly one of the files listed here.
import { existsSync, mkdirSync, statSync } from "node:fs";
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { ApiError } from "../http/errors.ts";

export type BackupKind = "auto" | "manual" | "safety";
const PREFIX: Record<BackupKind, string> = {
  auto: "Sauvegarde automatique",
  manual: "Sauvegarde",
  safety: "Copie de sécurité",
};
const NAME = /^(Sauvegarde automatique|Sauvegarde|Copie de sécurité) \d{4}-\d{2}-\d{2} \d{2}h\d{2}m\d{2}\.zip$/;

const two = (n: number) => String(n).padStart(2, "0");
/** "Sauvegarde 2026-12-24 14h05m09.zip", in the time of the server. */
function backupName(kind: BackupKind, d: Date): string {
  const day = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  return `${PREFIX[kind]} ${day} ${two(d.getHours())}h${two(d.getMinutes())}m${two(d.getSeconds())}.zip`;
}
/** Two backups in the same second must not replace each other. */
export function freeBackupName(dir: string, kind: BackupKind): string {
  for (let at = Date.now(); ; at += 1000) {
    const name = backupName(kind, new Date(at));
    if (!existsSync(join(dir, name))) return name;
  }
}
const kindOf = (name: string): BackupKind =>
  name.startsWith(PREFIX.auto) ? "auto" : name.startsWith(PREFIX.safety) ? "safety" : "manual";

export function createLibrary(dir: string, dataDir: string) {
  mkdirSync(dir, { recursive: true });

  const list = async () => {
    const names = (await readdir(dir)).filter((n) => NAME.test(n.normalize("NFC")));
    const items = await Promise.all(
      names.map(async (name) => {
        const s = await stat(join(dir, name)).catch(() => null);
        return s?.isFile() ? { name, kind: kindOf(name.normalize("NFC")), size: s.size, createdAt: s.mtime.toISOString() } : null;
      }),
    );
    return items.filter((x) => x !== null).sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.name.localeCompare(a.name));
  };
  return {
    dir,
    list,
    /** The path of a listed backup. */
    async find(name: string): Promise<string> {
      const wanted = name.normalize("NFC");
      const found = (await list()).find((b) => b.name.normalize("NFC") === wanted);
      if (!found) throw new ApiError(404, "Cette sauvegarde n'existe plus.");
      return join(dir, found.name);
    },
    /** Keeps the most recent automatic backups. The others were asked for by someone: they are never deleted alone. */
    async trim(keep: number) {
      const auto = (await list()).filter((b) => b.kind === "auto");
      for (const old of auto.slice(keep)) await rm(join(dir, old.name), { force: true });
    },
    sameDisk: () => statSync(dir).dev === statSync(dataDir).dev,
  };
}
export type Library = ReturnType<typeof createLibrary>;
