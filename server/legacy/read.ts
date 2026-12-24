// Reads the first CNL Drive (Next.js + PostgreSQL). Inside a read-only transaction: the old installation is never modified.
import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { basename, join } from "node:path";
import pg from "pg";
import { BAD_NAME_CHARS, splitExt } from "../../shared/cote.ts";
import type { SnapFile, SnapNode, SnapRole, Snapshot, SnapUser, Source } from "../backup/snapshot.ts";
import { codeOf } from "../http/errors.ts";
import { UserError } from "../problems.ts";
import { sniffExt } from "../storage/documents.ts";
import { isDir, isFile } from "./find.ts";

async function databaseUrlOf(dir: string): Promise<string> {
  const env = await readFile(join(dir, ".env"), "utf8").catch(() => {
    throw new UserError("Ce dossier n'est pas celui de l'ancienne version : le fichier de réglages « .env » est absent.");
  });
  const m = /^\s*DATABASE_URL\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s#]+))/m.exec(env);
  const url = m?.[1] ?? m?.[2] ?? m?.[3];
  if (!url) throw new UserError("Le dossier choisi ne contient pas l'adresse de l'ancienne base de données.");
  return url.replace(/([?&])schema=[^&]*&?/, "$1").replace(/[?&]$/, "");
}

async function connect(connectionString: string): Promise<pg.Client> {
  const client = new pg.Client({ connectionString, connectionTimeoutMillis: 8000 });
  try {
    await client.connect();
    return client;
  } catch (e) {
    const code = codeOf(e);
    if (code === "28P01" || code === "28000")
      throw new UserError("L'ancienne base de données refuse le mot de passe enregistré dans le dossier choisi.");
    if (code === "3D000") throw new UserError("L'ancienne base de données n'existe plus sur cet ordinateur.");
    throw new UserError(
      "L'ancienne base de données ne répond pas. Vérifiez que PostgreSQL est démarré sur cet ordinateur, puis recommencez.",
    );
  }
}

type Query = <T>(sql: string) => Promise<T[]>;
/** The old dates have no time zone and are in UTC. */
const iso = (column: string) => `to_char(${column}, 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`;
/** The day was saved as the UTC instant of a local midnight: 11 March 23:00 UTC is 12 March in Algiers. */
const DAY = `to_char("dateTexte" AT TIME ZONE 'UTC' AT TIME ZONE 'Africa/Algiers', 'YYYY-MM-DD')`;

/** Prisma link tables have two columns, "A" and "B". `flip`: B → A. */
async function links(q: Query, table: "_FileKeywords" | "_FileGroups" | "_KeywordGroups", flip = false) {
  const map = new Map<string, string[]>();
  for (const { a, b } of await q<{ a: string; b: string }>(`SELECT "A" a, "B" b FROM "${table}"`)) {
    const [from, to] = flip ? [b, a] : [a, b];
    const list = map.get(from);
    if (list) list.push(to);
    else map.set(from, [to]);
  }
  return (id: string) => map.get(id) ?? [];
}

async function readFiles(q: Query, uploads: string): Promise<SnapFile[]> {
  const keywords = await links(q, "_FileKeywords");
  const groups = await links(q, "_FileGroups");
  type Old = {
    id: string;
    name: string;
    path: string | null;
    folderId: string | null;
    dt: string | null;
    commentaire: string | null;
    c: string;
    u: string;
  };
  const rows = await q<Old>(
    `SELECT id, name, path, "folderId", ${DAY} dt, commentaire, ${iso('"createdAt"')} c, ${iso('"updatedAt"')} u FROM "File" ORDER BY name`,
  );
  const files: SnapFile[] = [];
  for (const f of rows) {
    const path = await locate(uploads, f.path ?? "", f.name);
    let name = f.name.normalize("NFC").trim().replace(new RegExp(BAD_NAME_CHARS, "g"), "-") || "Sans nom";
    if (path && !splitExt(name)[1]) name += await sniffExt(path);
    files.push({
      id: f.id,
      name,
      objet: null,
      folderId: f.folderId,
      dateTexte: f.dt,
      commentaire: f.commentaire?.trim() || null,
      keywordIds: keywords(f.id),
      themeIds: groups(f.id),
      size: path ? (await stat(path)).size : 0,
      sha256: null,
      createdAt: f.c,
      updatedAt: f.u,
      path,
    });
  }
  return files;
}

async function readAll(q: Query, uploads: string): Promise<Snapshot> {
  const groupsOfKeyword = await links(q, "_KeywordGroups", true);
  const tree = (table: "Folder" | "Group") =>
    q<SnapNode>(`SELECT id, trim(name) name, "parentId", ${iso('"createdAt"')} "createdAt" FROM "${table}" ORDER BY name`);
  const users = await q<Omit<SnapUser, "mustChangePassword">>(
    `SELECT u.email, u."firstName", u."lastName", u.password, ${iso('u."createdAt"')} "createdAt",
      coalesce(array_agg(r.name) FILTER (WHERE r.name IS NOT NULL), '{}') roles
      FROM "User" u LEFT JOIN "UserRole" ur ON ur."userId" = u.id LEFT JOIN "Role" r ON r.id = ur."roleId" GROUP BY u.id`,
  );
  const keywords = await q<{ id: string; name: string }>(`SELECT id, trim(name) name FROM "Keyword" ORDER BY name`);
  return {
    org: null,
    roles: await q<SnapRole>(
      `SELECT r.name, r.description, ${iso('r."createdAt"')} "createdAt",
        coalesce(array_agg(p.key) FILTER (WHERE p.key IS NOT NULL), '{}') permissions
        FROM "Role" r LEFT JOIN "RolePermission" rp ON rp."roleId" = r.id LEFT JOIN "Permission" p ON p.id = rp."permissionId" GROUP BY r.id`,
    ),
    users: users.map((u) => ({ ...u, mustChangePassword: false })),
    folders: await tree("Folder"),
    themes: await tree("Group"),
    keywords: keywords.map((k) => ({ ...k, themeIds: groupsOfKeyword(k.id) })),
    files: await readFiles(q, uploads),
  };
}

export async function openLegacy(dir: string): Promise<Source> {
  const uploads = join(dir, "data", "uploads");
  if (!(await isDir(uploads))) throw new UserError("Le dossier des documents (data\\uploads) est absent de l'ancienne version.");
  const client = await connect(await databaseUrlOf(dir));
  try {
    await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const q: Query = async <T>(sql: string) => (await client.query(sql)).rows as T[];
    const tables = new Set(
      (await q<{ t: string }>("SELECT table_name t FROM information_schema.tables WHERE table_schema = current_schema()")).map(
        (r) => r.t,
      ),
    );
    if (!tables.has("File") || !tables.has("User"))
      throw new UserError("La base de données trouvée n'est pas celle de l'ancienne version.");
    if (!tables.has("_FileKeywords") || !tables.has("Group"))
      throw new UserError("L'ancienne version installée ici est trop ancienne. Mettez-la d'abord à jour, puis recommencez.");
    return {
      snapshot: await readAll(q, uploads),
      read: async (f) => createReadStream(f.path ?? ""),
      close: () => {},
    };
  } finally {
    await client.end().catch(() => {});
  }
}

/** `path` was saved in two ways over time: "name.pdf" and "/api/files/serve/name.pdf" (sometimes URL-encoded). */
async function locate(uploads: string, path: string, name: string): Promise<string | null> {
  const saved = path.replace(/^\/api\/files\/serve\//, "");
  const tries = [saved, name];
  try {
    tries.push(decodeURIComponent(saved));
  } catch {
    // A "%" that belongs to the name.
  }
  for (const t of tries)
    for (const form of new Set([t, t.normalize("NFKC"), t.normalize("NFC"), t.normalize("NFD")])) {
      const file = basename(form.replace(/\\/g, "/"));
      if (file && (await isFile(join(uploads, file)))) return join(uploads, file);
    }
  return null;
}
