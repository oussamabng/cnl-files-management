// Finds the first CNL Drive on this computer, so that nobody has to know where it was installed.
// Run only by an administrator from the command line (see cli.ts): the web server never looks at the disk.
import { execFile } from "node:child_process";
import { readdir, readFile, stat } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export const isDir = async (p: string) => !!(await stat(p).catch(() => null))?.isDirectory();
export const isFile = async (p: string) => !!(await stat(p).catch(() => null))?.isFile();
const names = (dir: string) => readdir(dir).catch(() => [] as string[]);
const output = (command: string, args: string[]) =>
  new Promise<string>((done) => execFile(command, args, { timeout: 5000, windowsHide: true }, (_e, out) => done(out ?? "")));

/** The first version is a folder with a .env that gives the address of its database. */
const isOld = async (dir: string) => /^\s*DATABASE_URL\s*=/m.test(await readFile(join(dir, ".env"), "utf8").catch(() => ""));

/** It opened with Windows: this key holds the path of its start file, and the start file holds the folder. */
async function startFile(): Promise<string> {
  if (process.platform !== "win32") return "";
  const key = "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run";
  return /REG_\w+\s+"?([^"\r\n]+?\.bat)/i.exec(await output("reg", ["query", key, "/v", "CNLDrive"]))?.[1] ?? "";
}
export const folderInStartFile = (bat: string) => /^\s*cd\s+(?:\/d\s+)?"?([^"\r\n]+?)"?\s*$/im.exec(bat)?.[1] ?? null;

/** The usual places first. The one in use comes first. */
export async function findOldInstalls(home = homedir()): Promise<string[]> {
  const found = new Map<string, string>(); // Windows ignores case: the same folder can be reached twice
  const keep = async (dir: string) => {
    if (!(await isOld(dir))) return false;
    if (!found.has(dir.toLowerCase())) found.set(dir.toLowerCase(), dir);
    return true;
  };
  const follow = async (bat: string) => {
    const dir = folderInStartFile(await readFile(bat, "utf8").catch(() => ""));
    if (dir) await keep(dir);
  };
  const start = await startFile();
  if (start) {
    await follow(start);
    await keep(dirname(start));
  }

  const windows = process.platform === "win32";
  const homes = new Set([home, ...(windows ? (await names("C:\\Users")).map((u) => join("C:\\Users", u)) : [])]);
  const usual = ["Desktop", "Bureau", "Documents", "Downloads", "OneDrive/Desktop", "OneDrive/Bureau", "."];
  const places = [...homes].flatMap((h) => usual.map((p) => join(h, p)));
  if (windows) places.push("C:\\", "D:\\", "E:\\");
  for (const place of places)
    for (const name of await names(place)) {
      if (!/cnl/i.test(name)) continue;
      const path = join(place, name);
      if (/\.bat$/i.test(name)) await follow(path);
      else if (!(await keep(path)))
        // C:\cnl\start-cnl-drive.bat, or a folder unzipped inside another one.
        for (const inside of await names(path))
          if (/\.bat$/i.test(inside)) await follow(join(path, inside));
          else if (/cnl/i.test(inside)) await keep(join(path, inside));
    }
  return [...found.values()];
}

/** Every disk of this computer. A network drive that no longer answers would block everything: left out. */
async function disks(): Promise<string[]> {
  if (process.platform !== "win32") return [homedir()];
  const network = new Set([...(await output("net", ["use"])).matchAll(/\b([A-Z]):\s/g)].map((m) => m[1]));
  const local: string[] = [];
  for (const letter of "CDEFGHIJKLMNOPQRSTUVWXYZ")
    if (!network.has(letter) && (await isDir(`${letter}:\\`))) local.push(`${letter}:\\`);
  return local;
}

const SKIP = /^(node_modules|windows(\.old)?|winsxs|library|\$.*|system volume information|\.(?!env).*)$/i;
const MAX_DEPTH = 12;
const AT_ONCE = 8;

/** When the folder was moved or renamed: looks at every folder of every disk. Recognised by its content, whatever its name. */
export async function searchOldInstalls(progress: (folders: number) => void, roots?: string[]): Promise<string[]> {
  const found: string[] = [];
  const todo = (roots ?? (await disks())).map((dir) => ({ dir, depth: 0 }));
  let seen = 0;
  const look = async ({ dir, depth }: { dir: string; depth: number }) => {
    const inside = await readdir(dir, { withFileTypes: true }).catch(() => []);
    if (++seen % 200 === 0) progress(seen);
    // Another program can also have a DATABASE_URL: the old version keeps its documents in data/uploads.
    const has = inside.some((e) => e.name === ".env") && (await isDir(join(dir, "data", "uploads")));
    if (has && (await isOld(dir))) return void found.push(dir);
    if (depth < MAX_DEPTH)
      for (const e of inside) if (e.isDirectory() && !SKIP.test(e.name)) todo.push({ dir: join(dir, e.name), depth: depth + 1 });
  };
  while (todo.length) await Promise.all(todo.splice(0, AT_ONCE).map(look));
  progress(seen);
  return found;
}
