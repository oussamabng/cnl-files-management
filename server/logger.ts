// Technical log: one JSON object per line, one file per day. Never contains passwords, document names or contents.
import { appendFileSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join } from "node:path";

export type Logger = {
  info: (event: string, data?: object) => void;
  error: (event: string, error: unknown, data?: object) => void;
  /** Deletes files older than `days`. */
  clean: (days: number) => void;
};

const FILE = /^cnl-drive-(\d{4}-\d{2}-\d{2})\.log$/;

export function createLogger(dir: string | null): Logger {
  if (dir) mkdirSync(dir, { recursive: true });
  const write = (level: "info" | "error", event: string, data: object) => {
    const at = new Date().toISOString();
    const line = JSON.stringify({ at, level, event, ...data });
    if (!dir) return;
    if (level === "error") process.stderr.write(`${line}\n`);
    try {
      appendFileSync(join(dir, `cnl-drive-${at.slice(0, 10)}.log`), `${line}\n`);
    } catch {
      // A full disk must not stop the application because of its log.
    }
  };
  return {
    info: (event, data = {}) => write("info", event, data),
    error: (event, error, data = {}) =>
      write("error", event, {
        ...data,
        error: error instanceof Error ? { message: error.message, stack: error.stack } : String(error),
      }),
    clean(days) {
      if (!dir) return;
      const oldest = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
      for (const name of readdirSync(dir)) {
        const day = FILE.exec(name)?.[1];
        if (day && day < oldest) rmSync(join(dir, name), { force: true });
      }
    },
  };
}
