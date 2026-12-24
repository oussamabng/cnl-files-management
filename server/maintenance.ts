// What the server does by itself: automatic backup, and cleaning what is too old.
import { readdir, rm, stat } from "node:fs/promises";
import { join } from "node:path";
import type { App } from "./app.ts";
import { exportBackup } from "./backup/export.ts";
import { backupName } from "./backup/library.ts";
import { all, DAY, daysAgo, exists, now, run } from "./db/query.ts";
import type { TrashRow } from "./db/rows.ts";
import { getSetting, setSetting } from "./db/settings.ts";

export const TRASH_DAYS = 30;
const LOG_DAYS = 90;
const HOUR = 3_600_000;

export type Frequency = "day" | "week" | "never";
export const frequency = (app: App): Frequency => {
  const every = getSetting(app.db, "auto_every");
  return every === "week" || every === "never" ? every : "day";
};

/** Deletes documents of the trash for good. */
export async function purge(app: App, rows: TrashRow[]): Promise<void> {
  for (const t of rows) {
    run(app.db, "DELETE FROM trash WHERE id = ?", t.id);
    if (t.stored_name) await rm(join(app.docsDir, t.stored_name), { force: true }).catch((e) => app.log.error("purge", e));
  }
}

/** Uploaded backups that nobody imported. */
async function cleanUploads(app: App) {
  for (const name of await readdir(app.uploadsDir)) {
    const path = join(app.uploadsDir, name);
    const s = await stat(path).catch(() => null);
    if (s && Date.now() - s.mtimeMs > DAY && !app.jobs.busy) await rm(path, { force: true });
  }
}

export function createMaintenance(app: App) {
  let retryAt = 0;

  const due = () => {
    const every = frequency(app);
    if (every === "never" || app.jobs.busy || Date.now() < retryAt) return false;
    // 20 h, not 24: a server started every morning makes one every morning.
    const pause = every === "day" ? 20 * HOUR : 7 * DAY;
    const last = Date.parse(getSetting(app.db, "auto_last"));
    return !(Date.now() - last < pause) && exists(app.db, "SELECT 1 FROM files LIMIT 1");
  };

  async function backup() {
    const job = app.jobs.start("backup", async (progress) => {
      const result = await exportBackup(app.db, app.docsDir, app.library.dir, backupName("auto"), progress);
      setSetting(app.db, "auto_last", now());
      setSetting(app.db, "last_backup", now());
      setSetting(app.db, "auto_error", "");
      app.audit.system("backup.create", result.name);
      await app.library.trim(app.config.backupKeep);
      return result;
    });
    await app.jobs.idle();
    if (job.state !== "error") return;
    setSetting(app.db, "auto_error", job.error ?? "");
    app.audit.system("backup.failed", null, job.error);
    retryAt = Date.now() + 6 * HOUR; // a full disk will not empty itself in ten minutes
  }

  return {
    async tick() {
      const old = all<TrashRow>(app.db, "SELECT * FROM trash WHERE deleted_at < ?", daysAgo(TRASH_DAYS));
      await purge(app, old);
      for (const t of old) app.audit.system("file.purge", t.name, `Après ${TRASH_DAYS} jours dans la corbeille`);
      app.sessions.clean();
      app.audit.clean(app.config.auditDays);
      app.log.clean(LOG_DAYS);
      await cleanUploads(app);
      if (due()) await backup();
    },
    /** The next tick may try again at once (the settings have changed). */
    retry: () => {
      retryAt = 0;
    },
  };
}
export type Maintenance = ReturnType<typeof createMaintenance>;
