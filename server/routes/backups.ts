// Backups and imports, from the browser. Only names and identifiers come from the network, never a path on the disk.
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { rm, stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream";
import type { App } from "../app.ts";
import { exportBackup } from "../backup/export.ts";
import { importSnapshot, type Mode } from "../backup/import.ts";
import { backupName } from "../backup/library.ts";
import { openBackup } from "../backup/open.ts";
import { summary } from "../backup/snapshot.ts";
import { count, exists, now } from "../db/query.ts";
import { getSetting, setSetting } from "../db/settings.ts";
import { disposition } from "../http/body.ts";
import { ApiError } from "../http/errors.ts";
import type { Ctx, Json, Router } from "../http/router.ts";
import type { Progress } from "../jobs.ts";
import { type Frequency, frequency, type Maintenance } from "../maintenance.ts";
import { friendly } from "../problems.ts";
import { hasSuperAdmin } from "../security/access.ts";
import { ensureSpace, store } from "../storage/documents.ts";

const UPLOAD = /^[0-9a-f-]{36}$/;
const LABEL: Record<Frequency, string> = { day: "chaque jour", week: "chaque semaine", never: "jamais" };

export function backupRoutes(r: Router, app: App, maintenance: Maintenance): void {
  const { db, docsDir, uploadsDir, library, audit, jobs } = app;

  r.on("GET", "/api/backups", "DATA_MANAGE", async () => ({
    items: await library.list(),
    dir: library.dir,
    sameDisk: library.sameDisk(),
    keep: app.config.backupKeep,
    every: frequency(app),
    last: getSetting(db, "last_backup") || null,
    error: getSetting(db, "auto_error") || null,
    files: count(db, "SELECT count(*) n FROM files"),
    size: count(db, "SELECT ifnull(sum(size), 0) n FROM files"),
  }));

  r.on("POST", "/api/backups", "DATA_MANAGE", (c) => {
    const { user, ip } = c;
    return jobs.start("backup", async (progress) => {
      const result = await exportBackup(db, docsDir, library.dir, backupName("manual"), progress);
      setSetting(db, "last_backup", now());
      audit.write({ user, ip }, "backup.create", result.name);
      return result;
    });
  });

  r.on("PUT", "/api/backups/settings", "DATA_MANAGE", async (c) => {
    const { every } = await c.json();
    if (every !== "day" && every !== "week" && every !== "never") throw new ApiError(400, "Choisissez une fréquence.");
    setSetting(db, "auto_every", every);
    setSetting(db, "auto_error", "");
    maintenance.retry();
    audit.write(c, "backup.settings", null, `Sauvegarde automatique : ${LABEL[every]}`);
  });

  r.on("GET", "/api/backups/:name", "DATA_MANAGE", async (c) => {
    const path = await library.find(c.params.name ?? "");
    const { size } = await stat(path);
    audit.write(c, "backup.download", c.params.name);
    c.res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Length": size,
      "Content-Disposition": disposition("attachment", c.params.name ?? ""),
      "Cache-Control": "no-store",
    });
    pipeline(createReadStream(path), c.res, () => {});
  });

  r.on("DELETE", "/api/backups/:name", "super", async (c) => {
    await rm(await library.find(c.params.name ?? ""));
    audit.write(c, "backup.delete", c.params.name);
  });

  /*
   * Import. A backup contains accounts, including administrators: only a super administrator may import one,
   * or, on a new installation, whoever has the installation code.
   */
  function mayImport(c: Ctx): void {
    if (hasSuperAdmin(db)) {
      if (!c.user) throw new ApiError(401, "Votre session est terminée. Connectez-vous à nouveau.");
      if (!c.user.superAdmin) throw new ApiError(403, "Seul un super administrateur peut importer des données.");
    } else if (!app.setupCode.matches(c.req.headers["x-setup-code"]))
      throw new ApiError(403, "Ce code d'installation n'est pas correct.");
  }

  /** Either a file sent just before, or a backup kept on the server. */
  async function sourcePath(b: Json): Promise<string> {
    if (typeof b.backup === "string") return library.find(b.backup);
    const path = typeof b.upload === "string" && UPLOAD.test(b.upload) ? join(uploadsDir, `${b.upload}.zip`) : null;
    if (!path || !(await stat(path).catch(() => null)))
      throw new ApiError(404, "Ce fichier n'est plus sur le serveur. Choisissez-le à nouveau.");
    return path;
  }
  async function inspect(path: string) {
    try {
      const source = await openBackup(path);
      await source.close();
      return { ...summary(source.snapshot), createdAt: source.createdAt };
    } catch (e) {
      throw new ApiError(400, friendly(e));
    }
  }

  r.on("POST", "/api/imports", "public", async (c) => {
    mayImport(c);
    await ensureSpace(uploadsDir, Number(c.req.headers["content-length"] ?? 0));
    const upload = randomUUID();
    await store(c.req, uploadsDir, `${upload}.zip`);
    try {
      return { upload, info: await inspect(join(uploadsDir, `${upload}.zip`)) };
    } catch (e) {
      await rm(join(uploadsDir, `${upload}.zip`), { force: true });
      throw e;
    }
  });
  r.on("POST", "/api/imports/inspect", "public", async (c) => {
    mayImport(c);
    return { info: await inspect(await sourcePath(await c.json())) };
  });

  r.on("POST", "/api/imports/start", "public", async (c) => {
    mayImport(c);
    const b = await c.json();
    const path = await sourcePath(b);
    const { user, ip } = c;
    const mode: Mode = !user || b.mode === "replace" ? "replace" : "add";
    return jobs.start("import", async (progress) => {
      const source = await openBackup(path);
      try {
        await ensureSpace(docsDir, source.unpacked);
        const safety = mode === "replace" ? await safetyCopy(progress) : null;
        const result = await importSnapshot(db, docsDir, source, { mode, keepUserId: user?.id ?? null, progress });
        audit.write(
          { user, ip },
          "data.import",
          null,
          `${mode === "add" ? "Ajout" : "Remplacement"} : ${result.added} fichier(s), ${result.users} compte(s)`,
        );
        app.setupCode.prepare(); // there may be an administrator now
        return { ...result, safety, mode };
      } finally {
        await source.close();
        if (typeof b.upload === "string") await rm(path, { force: true }).catch(() => {});
      }
    });
  });

  /** Before replacing everything. */
  async function safetyCopy(progress: Progress): Promise<string | null> {
    if (!exists(db, "SELECT 1 FROM files LIMIT 1")) return null;
    const step: Progress = (_step, done, total) => progress("Copie de sécurité de vos données actuelles", done, total);
    return (await exportBackup(db, docsDir, library.dir, backupName("safety"), step)).name;
  }

  r.on("GET", "/api/jobs/:id", "public", (c) => {
    const job = jobs.find(c.params.id ?? "");
    if (!job) throw new ApiError(404, "Cette opération n'existe plus.");
    return job;
  });
}
