import type { App } from "../app.ts";
import type { Router } from "../http/router.ts";
import type { Maintenance } from "../maintenance.ts";
import { auditRoutes } from "./audit.ts";
import { backupRoutes } from "./backups.ts";
import { fileRoutes } from "./files.ts";
import { contentRoutes } from "./files-content.ts";
import { fileListRoutes } from "./files-list.ts";
import { keywordRoutes } from "./keywords.ts";
import { roleRoutes } from "./roles.ts";
import { sessionRoutes } from "./session.ts";
import { settingsRoutes } from "./settings.ts";
import { trashRoutes } from "./trash.ts";
import { treeRoutes } from "./trees.ts";
import { userRoutes } from "./users.ts";

export function registerRoutes(router: Router, app: App, maintenance: Maintenance): void {
  sessionRoutes(router, app);
  settingsRoutes(router, app);
  // Before "/api/files/:id": the first route that matches answers.
  fileListRoutes(router, app);
  contentRoutes(router, app);
  fileRoutes(router, app);
  trashRoutes(router, app);
  treeRoutes(router, app);
  keywordRoutes(router, app);
  userRoutes(router, app);
  roleRoutes(router, app);
  auditRoutes(router, app);
  backupRoutes(router, app, maintenance);
}
