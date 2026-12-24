// The documents on the disk. They are named by us (identifier + extension), never by the person.
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { open, rename, rm, statfs } from "node:fs/promises";
import { join } from "node:path";
import { type Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { splitExt } from "../../shared/cote.ts";
import { ApiError, codeOf } from "../http/errors.ts";

export const TMP = ".tmp-";

const TYPES: Record<string, string> = {
  ".pdf": "application/pdf",
  ".txt": "text/plain; charset=utf-8",
  ".csv": "text/plain; charset=utf-8",
  ".json": "text/plain; charset=utf-8",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".gif": "image/gif",
  ".webp": "image/webp",
  ".bmp": "image/bmp",
  ".mp4": "video/mp4",
  ".webm": "video/webm",
  ".ogg": "audio/ogg",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
};
export const extOf = (name: string) => splitExt(name)[1].toLowerCase();
/** Shown by the browser. Everything else, including HTML and SVG which can run code, is only downloaded. */
export const isInline = (name: string) => extOf(name) in TYPES;
export const contentType = (name: string) => TYPES[extOf(name)] ?? "application/octet-stream";

/** Programs and scripts are refused: this application must not be a way to pass a virus from one computer to another. */
const PROGRAM =
  /\.(exe|msi|msp|bat|cmd|com|scr|pif|ps1|psm1|vbs|vbe|js|jse|wsf|wsh|hta|lnk|url|reg|jar|cpl|msc|inf|dll|sys|appx|msix|application|gadget|scf|iso|img|vhdx?|chm|sh|app|dmg|pkg)$/i;
export const isProgram = (name: string) => PROGRAM.test(name.trim());

/** Windows refuses to open or rename a file that an antivirus is still reading: try again for a few seconds. */
async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await work();
    } catch (e) {
      if (i >= 12 || !["EPERM", "EACCES", "EBUSY"].includes(codeOf(e) ?? "")) throw e;
      await new Promise((r) => setTimeout(r, 50 * (i + 1)));
    }
  }
}

export const renameSafely = (from: string, to: string) => patiently(() => rename(from, to));

/** Waits until the system has really written the file, so that a power cut cannot leave it half empty. */
export async function flush(path: string): Promise<void> {
  const file = await patiently(() => open(path, "r+"));
  try {
    await file.sync();
  } finally {
    await file.close();
  }
}

/** Always left free: a database that cannot write any more is a much bigger problem than a refused document. */
const RESERVE = 200 * 1024 * 1024;
export async function ensureSpace(dir: string, bytes: number): Promise<void> {
  const disk = await statfs(dir).catch(() => null);
  if (disk && disk.bavail * disk.bsize < bytes + RESERVE)
    throw new ApiError(507, "Il n'y a plus assez de place sur le disque du serveur. Prévenez votre administrateur.");
}

export const megabytes = (bytes: number) => `${Math.floor(bytes / 1024 / 1024).toLocaleString("fr-FR")} Mo`;

/** Copies a stream to the disk while measuring it. The file only gets its final name once complete. */
export async function store(stream: Readable, dir: string, name: string, maxBytes = Number.POSITIVE_INFINITY) {
  const temporary = join(dir, TMP + name);
  const hash = createHash("sha256");
  let size = 0;
  const meter = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      size += chunk.length;
      if (size > maxBytes) return done(new ApiError(413, `Ce fichier dépasse la taille permise (${megabytes(maxBytes)}).`));
      hash.update(chunk);
      done(null, chunk);
    },
  });
  try {
    await pipeline(stream, meter, createWriteStream(temporary, { mode: 0o600 }));
    await flush(temporary);
    await renameSafely(temporary, join(dir, name));
  } catch (e) {
    await rm(temporary, { force: true });
    throw e;
  }
  return { size, sha256: hash.digest("hex") };
}

/** Finds the kind of file from its first bytes, for old documents saved without an extension. */
export async function sniffExt(path: string): Promise<string> {
  const file = await open(path, "r");
  try {
    const { buffer, bytesRead } = await file.read(Buffer.alloc(4096), 0, 4096, 0);
    const head = buffer.subarray(0, bytesRead);
    if (head.subarray(0, 1024).includes("%PDF-")) return ".pdf";
    if (head[0] === 0xff && head[1] === 0xd8) return ".jpg";
    if (head.subarray(1, 4).toString("latin1") === "PNG") return ".png";
    if (head.subarray(0, 2).toString("latin1") !== "PK") return "";
    return head.includes("word/") ? ".docx" : head.includes("xl/") ? ".xlsx" : head.includes("ppt/") ? ".pptx" : "";
  } finally {
    await file.close();
  }
}

/** A name Windows accepts, for files leaving the application. */
export function safeName(name: string): string {
  let n =
    name
      // biome-ignore lint/suspicious/noControlCharactersInRegex: exactly what must be replaced
      .replace(/[\\/:*?"<>|\x00-\x1f]/g, "-")
      .replace(/^\.+/, "")
      .replace(/[. ]{1,200}$/, "")
      .trim() || "document";
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`;
  if (n.length <= 150) return n;
  const [base, ext] = splitExt(n);
  return base.slice(0, 150 - ext.length) + ext;
}

/** Gives each path once, whatever the case of its letters: "note.pdf", "note (2).pdf"… */
export function uniquePaths(reserved: string[] = []) {
  const used = new Set(reserved.map((p) => p.toLowerCase()));
  return (dir: string, name: string): string => {
    const [base, ext] = splitExt(safeName(name));
    let path = `${dir}${base}${ext}`;
    for (let i = 2; used.has(path.toLowerCase()); i++) path = `${dir}${base} (${i})${ext}`;
    used.add(path.toLowerCase());
    return path;
  };
}
