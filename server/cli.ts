// What the administrator of the server does from the command line. See docs/EXPLOITATION.md.
import { createInterface } from "node:readline/promises";
import { SUPER_ADMIN } from "../shared/permissions.ts";
import { type App, openApp } from "./app.ts";
import { exportBackup } from "./backup/export.ts";
import { importSnapshot } from "./backup/import.ts";
import { backupName } from "./backup/library.ts";
import { summary } from "./backup/snapshot.ts";
import type { Config } from "./config.ts";
import { now, one, run } from "./db/query.ts";
import type { UserRow } from "./db/rows.ts";
import { getSetting, setSetting } from "./db/settings.ts";
import type { Progress } from "./jobs.ts";
import { findOldInstalls, searchOldInstalls } from "./legacy/find.ts";
import { openLegacy } from "./legacy/read.ts";
import { friendly, UserError } from "./problems.ts";
import { hasSuperAdmin } from "./security/access.ts";
import { hashPassword, temporaryPassword } from "./security/passwords.ts";

const say = (line = "") => process.stdout.write(`${line}\n`);
/** One line that rewrites itself, on a real screen only. */
const live: Progress = (step, done = 0, total = 0) => {
  if (process.stdout.isTTY) process.stdout.write(`\r${step} ${total ? `${done} / ${total}` : done || ""}      `);
};

async function confirm(question: string): Promise<boolean> {
  const screen = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^\s*(o|oui|y|yes)?\s*$/i.test(await screen.question(`${question} [O/n] `));
  } finally {
    screen.close();
  }
}

export type LegacyOptions = { dir?: string; yes: boolean };

/** Copies everything from the first CNL Drive. Can be repeated: what is already here is not copied twice. */
export async function importLegacy(app: App, { dir, yes }: LegacyOptions): Promise<boolean> {
  const { db } = app;
  let found = dir ? [dir] : await findOldInstalls();
  if (!found.length) {
    say(
      "L'ancien CNL Drive n'est pas aux endroits habituels. Recherche sur tous les disques, cela peut prendre quelques minutes...",
    );
    found = await searchOldInstalls((n) => live("Dossiers regardés :", n));
    say();
  }
  if (!found.length) {
    say("L'ancien CNL Drive n'a pas été trouvé sur cet ordinateur.");
    return false;
  }
  // Two folders can share the same database: the one that still has its documents is the right one.
  const sources = [];
  for (const path of found) {
    try {
      const source = await openLegacy(path);
      sources.push({ path, source, info: summary(source.snapshot) });
    } catch (e) {
      say(`  ${path} : ${friendly(e)}`);
    }
  }
  sources.sort((a, b) => a.info.missing - b.info.missing || b.info.files - a.info.files);
  const best = sources[0];
  if (!best) throw new UserError("L'ancien CNL Drive a été trouvé, mais ses données ne peuvent pas être lues (voir ci-dessus).");

  const { path, source, info } = best;
  say(`Ancien CNL Drive trouvé : ${path}`);
  say(
    `  ${info.files} fichiers, ${info.folders} dossiers, ${info.keywords} mots-clés, ${info.themes} groupes, ${info.users} comptes`,
  );
  if (info.missing) say(`  ${info.missing} documents n'ont plus de fichier : leurs informations seront quand même reprises.`);
  if (!yes && !(await confirm("Copier ces données dans le nouveau CNL Drive ? L'ancien n'est pas modifié."))) return false;

  const seen = new Map<string, string>(JSON.parse(getSetting(db, "legacy_seen") || "[]"));
  const result = await importSnapshot(db, app.docsDir, source, { mode: "add", keepUserId: null, progress: live, seen });
  setSetting(db, "legacy_seen", JSON.stringify([...seen]));
  setSetting(db, "legacy_at", now());
  app.audit.system("data.import", path, `Ancien CNL Drive : ${result.added} fichier(s), ${result.users} compte(s)`);
  app.setupCode.prepare();
  say();
  say(`Terminé : ${result.added} fichiers copiés, ${result.already} déjà présents, ${result.users} comptes ajoutés.`);
  if (result.renamed.length) say(`  Renommés pour garder les deux versions : ${result.renamed.join(", ")}`);
  if (result.missing.length) say(`  Fichiers introuvables dans l'ancien : ${result.missing.join(", ")}`);
  say("Les identifiants et les mots de passe restent les mêmes.");
  return true;
}

/** The administrator lost the password and nobody else can give a new one. */
export async function resetAdmin(app: App, login?: string): Promise<{ email: string; password: string }> {
  const admin = one<UserRow>(
    app.db,
    `SELECT u.* FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id
      WHERE r.name = ? AND (? = '' OR u.email = ?) ORDER BY u.created_at LIMIT 1`,
    SUPER_ADMIN,
    login ?? "",
    login ?? "",
  );
  if (!admin) throw new UserError("Aucun super administrateur ne correspond.");
  const password = temporaryPassword();
  run(app.db, "UPDATE users SET password = ?, must_change_password = 1 WHERE id = ?", await hashPassword(password), admin.id);
  app.sessions.closeOthers(admin.id);
  app.audit.system("admin.reset", admin.email);
  return { email: admin.email, password };
}

const HELP = `Utilisation :
  start                          démarre le serveur
  import-legacy [--dir <dossier>] [--yes]
                                 reprend les données de l'ancien CNL Drive
  backup                         fait une sauvegarde maintenant
  reset-admin [identifiant]      donne un nouveau mot de passe à un super administrateur
  setup-code                     affiche le code demandé à la première ouverture
Options : --config <fichier>     fichier de réglages (voir .env.example)`;

/** Returns the exit code. */
export async function runCommand(config: Config, command: string, args: string[]): Promise<number> {
  const option = (name: string) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const commands: Record<string, (app: App) => Promise<unknown>> = {
    "import-legacy": (app) => importLegacy(app, { dir: option("--dir"), yes: args.includes("--yes") }),
    async backup(app) {
      const result = await exportBackup(app.db, app.docsDir, app.library.dir, backupName("manual"), live);
      setSetting(app.db, "last_backup", now());
      app.audit.system("backup.create", result.name);
      say(`\nSauvegarde terminée et vérifiée : ${result.name} (${result.files} fichiers)`);
    },
    async "reset-admin"(app) {
      const { email, password } = await resetAdmin(
        app,
        args.find((a) => !a.startsWith("--")),
      );
      say(`Identifiant : ${email}\nMot de passe provisoire : ${password}\nIl faudra le changer à la première connexion.`);
    },
    async "setup-code"(app) {
      const code = app.setupCode.prepare();
      say(code ?? (hasSuperAdmin(app.db) ? "L'application est déjà installée." : ""));
    },
  };
  const work = commands[command];
  if (!work) {
    say(HELP);
    return command === "help" ? 0 : 1;
  }
  const app = openApp(config);
  try {
    await work(app);
    return 0;
  } catch (e) {
    app.log.error(`cli.${command}`, e);
    say(`\nÉchec : ${friendly(e)}`);
    return 1;
  } finally {
    app.db.close();
  }
}
