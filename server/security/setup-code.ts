// While there is no administrator, anyone on the network could claim the application.
// The first screen therefore asks for a code that only the person at the server can read, in this file.
import { randomInt, timingSafeEqual } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { DB } from "../db/query.ts";
import { hasSuperAdmin } from "./access.ts";

export const SETUP_FILE = "code-installation.txt";
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const clean = (code: string) => code.toUpperCase().replace(/[^A-Z0-9]/g, "");

export function createSetupCode(db: DB, dataDir: string) {
  const file = join(dataDir, SETUP_FILE);
  /** Creates the code when it is needed; removes it once there is an administrator. */
  const prepare = (): string | null => {
    if (hasSuperAdmin(db)) {
      rmSync(file, { force: true });
      return null;
    }
    if (existsSync(file)) return readFileSync(file, "utf8").trim();
    const group = () => Array.from({ length: 4 }, () => LETTERS[randomInt(LETTERS.length)]).join("");
    const code = `${group()}-${group()}-${group()}`;
    writeFileSync(file, `${code}\n`, { mode: 0o600 });
    return code;
  };
  return {
    prepare,
    matches(given: unknown): boolean {
      const code = prepare();
      if (!code || typeof given !== "string") return false;
      const [a, b] = [Buffer.from(clean(given)), Buffer.from(clean(code))];
      return a.length === b.length && timingSafeEqual(a, b);
    },
  };
}
export type SetupCode = ReturnType<typeof createSetupCode>;
