// Entry point: node server.mjs <command>. See cli.ts for the commands.
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import pkg from "../package.json" with { type: "json" };
import { startServer } from "./app.ts";
import { runCommand } from "./cli.ts";
import { ConfigError, loadConfig } from "./config.ts";
import { codeOf } from "./http/errors.ts";
import { addresses } from "./routes/settings.ts";

const [command = "start", ...rest] = process.argv.slice(2);
const at = rest.indexOf("--config");
const file = at >= 0 ? rest[at + 1] : undefined;
const args = at >= 0 ? rest.toSpliced(at, 2) : rest;

/** Built: next to this file. From the sources: in dist. */
function webDir(): string {
  const here = dirname(fileURLToPath(import.meta.url));
  const built = join(here, "web");
  return existsSync(join(built, "index.html")) ? built : join(here, "..", "dist", "web");
}

async function start(config: ReturnType<typeof loadConfig>) {
  const server = await startServer(config);
  const print = (line: string) => process.stdout.write(`${line}\n`);
  print(`CNL Drive ${config.version}`);
  for (const url of [`${config.tls ? "https" : "http"}://localhost:${server.port}`, ...addresses(server.port, !!config.tls)])
    print(`  ${url}`);
  if (server.setupCode) print(`Première installation. Code à donner à l'écran : ${server.setupCode}`);
  let closing = false;
  const stop = () => {
    if (closing) return;
    closing = true;
    void server.close().finally(() => process.exit(0));
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  // An unexpected error leaves the program in an unknown state: write it down and let the system start it again.
  const crash = (e: unknown) => {
    server.app.log.error("crash", e);
    process.exit(1);
  };
  process.on("uncaughtException", crash);
  process.on("unhandledRejection", crash);
}

try {
  if (file) process.loadEnvFile(file);
  const config = loadConfig(process.env, pkg.version, webDir());
  if (command === "start") await start(config);
  else process.exitCode = await runCommand(config, command, args);
} catch (e) {
  const reason =
    e instanceof ConfigError
      ? e.message
      : codeOf(e) === "EADDRINUSE"
        ? "Le port est déjà utilisé par un autre programme. Choisissez-en un autre avec CNL_PORT."
        : String(e instanceof Error ? e.message : e);
  process.stderr.write(`CNL Drive ne peut pas démarrer : ${reason}\n`);
  process.exitCode = 1;
}
