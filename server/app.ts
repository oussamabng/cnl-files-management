// Puts the pieces together. Everything a route needs is in App.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { type Audit, createAudit } from "./audit.ts";
import { createLibrary, type Library } from "./backup/library.ts";
import type { Config } from "./config.ts";
import { DB_FILE, openDb } from "./db/open.ts";
import type { DB } from "./db/query.ts";
import { Router } from "./http/router.ts";
import { createHttpServer } from "./http/server.ts";
import { Jobs } from "./jobs.ts";
import { createLogger, type Logger } from "./logger.ts";
import { createMaintenance } from "./maintenance.ts";
import { registerRoutes } from "./routes/index.ts";
import { SearchIndex } from "./search/index.ts";
import { createSessions, type Sessions } from "./security/sessions.ts";
import { createSetupCode, type SetupCode } from "./security/setup-code.ts";
import { TMP } from "./storage/documents.ts";

export type App = {
  config: Config;
  db: DB;
  docsDir: string;
  /** Backups sent from a browser, waiting to be imported. */
  uploadsDir: string;
  log: Logger;
  audit: Audit;
  sessions: Sessions;
  setupCode: SetupCode;
  search: SearchIndex;
  library: Library;
  jobs: Jobs;
};

/** The data without the web server: also used by the command line. */
export function openApp(config: Config, log = createLogger(config.logDir)): App {
  const docsDir = join(config.dataDir, "documents");
  const uploadsDir = join(config.dataDir, "imports");
  for (const dir of [docsDir, uploadsDir]) mkdirSync(dir, { recursive: true });
  const db = openDb(join(config.dataDir, DB_FILE));
  return {
    config,
    db,
    docsDir,
    uploadsDir,
    log,
    audit: createAudit(db),
    sessions: createSessions(db, config),
    setupCode: createSetupCode(db, config.dataDir),
    search: new SearchIndex(db),
    library: createLibrary(config.backupDir, config.dataDir),
    jobs: new Jobs(log),
  };
}

const TICK = 10 * 60_000;

export async function startServer(config: Config, log?: Logger) {
  const app = openApp(config, log);
  // Uploads interrupted by a power cut.
  for (const name of readdirSync(app.docsDir)) if (name.startsWith(TMP)) rmSync(join(app.docsDir, name), { force: true });

  const router = new Router();
  const maintenance = createMaintenance(app);
  registerRoutes(router, app, maintenance);
  const http = createHttpServer(app, router);
  const port = await http.listen();
  const setupCode = app.setupCode.prepare();

  const timers: NodeJS.Timeout[] = [];
  if (config.background) {
    const tick = () => void maintenance.tick().catch((e) => app.log.error("maintenance", e));
    void app.search.warmUp().catch((e) => app.log.error("search", e));
    timers.push(setTimeout(tick, 60_000), setInterval(tick, TICK));
  }
  app.log.info("start", { version: config.version, port, tls: !!config.tls });

  return {
    app,
    port,
    setupCode,
    maintenance,
    async close() {
      for (const t of timers) clearTimeout(t);
      await http.close();
      await app.jobs.idle();
      app.db.close();
      app.log.info("stop");
    },
  };
}
