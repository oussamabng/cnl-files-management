import type { Readable } from "node:stream";
import yauzl from "yauzl";
import { UserError } from "../problems.ts";
import { FORMAT, FORMAT_VERSION, INFO } from "./format.ts";
import { parseSnapshot, type Source } from "./snapshot.ts";

export type Backup = Source & { createdAt: string | null /** Room needed once unpacked. */; unpacked: number };

/** Far above the information of a million documents; stops a small file made to fill the memory once unpacked. */
const MAX_INFO = 1024 * 1024 * 1024;
const MAX_RATIO = 1100; // the most the zip format can really compress

const notOurs = () =>
  new UserError(
    "Ce fichier n'est pas une sauvegarde de CNL Drive. Choisissez un fichier .zip téléchargé depuis la page « Sauvegarde ».",
  );
const damaged = () => new UserError("Ce fichier est abîmé ou incomplet. Copiez-le à nouveau, puis recommencez.");

const openZip = (path: string) =>
  new Promise<yauzl.ZipFile>((resolve, reject) =>
    yauzl.open(path, { lazyEntries: true, autoClose: false }, (e, zip) => (e || !zip ? reject(notOurs()) : resolve(zip))),
  );

const listEntries = (zip: yauzl.ZipFile) =>
  new Promise<Map<string, yauzl.Entry>>((resolve, reject) => {
    const entries = new Map<string, yauzl.Entry>();
    zip.on("entry", (e: yauzl.Entry) => {
      entries.set(e.fileName, e);
      zip.readEntry();
    });
    zip.on("end", () => resolve(entries));
    zip.on("error", () => reject(damaged()));
    zip.readEntry();
  });

/** Really closed, not just asked to close: Windows cannot rename or delete an open file. */
const closeZip = (zip: yauzl.ZipFile) =>
  new Promise<void>((resolve) => {
    if (!zip.isOpen) return resolve();
    const giveUp = setTimeout(resolve, 2000); // a damaged file may never report that it is closed
    zip.once("close", () => {
      clearTimeout(giveUp);
      resolve();
    });
    zip.close();
  });

/** Opens a backup and checks its content. Nothing is unpacked on the disk here, and the paths it contains are never used as disk paths. */
export async function openBackup(path: string): Promise<Backup> {
  const zip = await openZip(path);
  const close = () => closeZip(zip);
  try {
    const entries = await listEntries(zip);
    const stream = (entry: yauzl.Entry) =>
      new Promise<Readable>((resolve, reject) =>
        zip.openReadStream(entry, (e, s) => (e || !s ? reject(e ?? damaged()) : resolve(s))),
      );
    const info = entries.get(INFO);
    if (!info || info.uncompressedSize > MAX_INFO) throw notOurs();
    let unpacked = 0;
    for (const e of entries.values()) {
      if (e.uncompressedSize > 1e6 && e.uncompressedSize > e.compressedSize * MAX_RATIO) throw damaged();
      unpacked += e.uncompressedSize;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of await stream(info)) chunks.push(chunk as Buffer);
    let data: Record<string, unknown> | null;
    try {
      data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      throw notOurs();
    }
    if (data?.format !== FORMAT) throw notOurs();
    if (typeof data.version !== "number" || data.version > FORMAT_VERSION)
      throw new UserError(
        "Cette sauvegarde vient d'une version plus récente de l'application. Installez d'abord la dernière version.",
      );
    const snapshot = parseSnapshot(data);
    const lost = snapshot.files.find((f) => f.path && !entries.has(f.path));
    if (lost) throw new UserError(`Il manque des documents dans ce fichier (« ${lost.name} »). Rien n'a été importé.`);
    return {
      snapshot,
      createdAt: typeof data.createdAt === "string" ? data.createdAt : null,
      unpacked,
      async read(file) {
        const entry = entries.get(file.path ?? "");
        if (!entry) throw damaged();
        return stream(entry);
      },
      close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}
