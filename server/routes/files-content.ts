// The documents themselves: reading, downloading one, downloading several.
import { randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import type { ServerResponse } from "node:http";
import { pipeline, type Readable } from "node:stream";
import yazl from "yazl";
import type { App } from "../app.ts";
import { all, marks } from "../db/query.ts";
import type { FileRow } from "../db/rows.ts";
import { disposition } from "../http/body.ts";
import { ApiError } from "../http/errors.ts";
import type { Router } from "../http/router.ts";
import { contentType, extOf, isInline, uniquePaths } from "../storage/documents.ts";
import { someIds } from "../validate.ts";
import { getFile, storedPath } from "./files-shared.ts";

/** A document can never run anything, even opened alone in a window. PDF files are left out: the browser's own reader refuses to start otherwise. */
const DOCUMENT_CSP = "sandbox; default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'";
const TICKET_LIFE = 60_000;

/** pipeline, not pipe: a reader that stops half-way must not leave the file open, or Windows would refuse to delete it. */
const send = (from: Readable, res: ServerResponse) => pipeline(from, res, () => {});

/** "bytes=0-499" → [0, 499]. Null: the whole file. */
function range(header: string | undefined, size: number): [number, number] | null {
  const m = /^bytes=(\d{1,15})-(\d{0,15})$/.exec(header ?? "");
  if (!m || !size) return null;
  const start = Number(m[1]);
  const end = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  if (start > end) throw new ApiError(416, "Demande hors limites.");
  return [start, end];
}

export function contentRoutes(r: Router, app: App): void {
  const { db, audit } = app;

  r.on("GET", "/api/files/:id/content", "FILES_VIEW", async (c) => {
    const file = getFile(db, c.params.id ?? "");
    const path = storedPath(app, file);
    const info = path ? await stat(path).catch(() => null) : null;
    if (!path || !info) throw new ApiError(404, "Le fichier de ce document est introuvable sur le serveur.");
    const download = c.url.searchParams.has("download") || !isInline(file.name);
    const part = range(c.req.headers.range, info.size);
    audit.once(c, download ? "file.download" : "file.read", file.id, file.name);
    c.res.writeHead(part ? 206 : 200, {
      "Content-Type": contentType(file.name),
      "Content-Length": part ? part[1] - part[0] + 1 : info.size,
      "Accept-Ranges": "bytes",
      ...(part ? { "Content-Range": `bytes ${part[0]}-${part[1]}/${info.size}` } : {}),
      "Content-Disposition": disposition(download ? "attachment" : "inline", file.name),
      "Cache-Control": "private, no-cache",
      ...(extOf(file.name) === ".pdf" ? {} : { "Content-Security-Policy": DOCUMENT_CSP }),
    });
    send(createReadStream(path, part ? { start: part[0], end: part[1] } : {}), c.res);
  });

  /*
   * Several documents in one .zip. A download is a simple link, which cannot carry a long list:
   * the list is sent first, and answers a ticket valid once, for one minute, for this person only.
   */
  const tickets = new Map<string, { userId: string; ids: string[]; until: number }>();
  r.on("POST", "/api/files/archive", "FILES_VIEW", async (c) => {
    const ids = someIds((await c.json()).ids);
    for (const [id, t] of tickets) if (t.until < Date.now()) tickets.delete(id);
    const ticket = randomUUID();
    tickets.set(ticket, { userId: c.user?.id ?? "", ids, until: Date.now() + TICKET_LIFE });
    return { url: `/api/files/archive/${ticket}` };
  });
  r.on("GET", "/api/files/archive/:ticket", "FILES_VIEW", async (c) => {
    const ticket = tickets.get(c.params.ticket ?? "");
    if (!ticket || ticket.until < Date.now() || ticket.userId !== c.user?.id)
      throw new ApiError(404, "Ce téléchargement n'est plus valable. Recommencez.");
    tickets.delete(c.params.ticket ?? "");
    const files = all<FileRow>(db, `SELECT * FROM files WHERE id IN (${marks(ticket.ids)}) ORDER BY name`, ...ticket.ids);
    const zip = new yazl.ZipFile();
    zip.on("error", () => c.res.destroy()); // a document deleted from the disk in the meantime
    const place = uniquePaths();
    let n = 0;
    for (const f of files) {
      const path = storedPath(app, f);
      if (!path || !(await stat(path).catch(() => null))) continue;
      zip.addFile(path, place("", f.name), { compress: false });
      audit.once(c, "file.download", f.id, f.name);
      n++;
    }
    if (!n) throw new ApiError(404, "Aucun de ces fichiers n'est présent sur le serveur.");
    zip.end();
    c.res.writeHead(200, {
      "Content-Type": "application/zip",
      "Content-Disposition": disposition("attachment", `Fichiers (${n}).zip`),
      "Cache-Control": "no-store",
    });
    send(zip.outputStream as Readable, c.res);
  });
}
