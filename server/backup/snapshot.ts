// The whole content of the application in one object: what a backup file holds, and what the old version is turned into.
import type { Readable } from "node:stream";
import { BAD_NAME_CHARS } from "../../shared/cote.ts";
import { SUPER_ADMIN } from "../../shared/permissions.ts";
import { UserError } from "../problems.ts";
import { isKnownHash } from "../security/passwords.ts";

export type SnapNode = { id: string; name: string; parentId: string | null; createdAt: string };
export type SnapFile = {
  id: string;
  name: string;
  objet: string | null;
  folderId: string | null;
  dateTexte: string | null;
  commentaire: string | null;
  keywordIds: string[];
  themeIds: string[];
  size: number;
  sha256: string | null;
  createdAt: string;
  updatedAt: string;
  /** Where to read the content from; null when the document itself is lost. */
  path: string | null;
};
export type SnapUser = {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  roles: string[];
  createdAt: string;
  mustChangePassword: boolean;
};
export type SnapRole = { name: string; description: string | null; permissions: string[]; createdAt: string };
export type Snapshot = {
  org: string | null;
  users: SnapUser[];
  roles: SnapRole[];
  folders: SnapNode[];
  themes: SnapNode[];
  keywords: { id: string; name: string; themeIds: string[] }[];
  files: SnapFile[];
};
export type Source = {
  snapshot: Snapshot;
  read: (file: SnapFile) => Promise<Readable>;
  close: () => void | Promise<void>;
};

export const summary = (s: Snapshot) => ({
  org: s.org,
  files: s.files.length,
  folders: s.folders.length,
  themes: s.themes.length,
  keywords: s.keywords.length,
  users: s.users.length,
  size: s.files.reduce((n, f) => n + f.size, 0),
  missing: s.files.filter((f) => !f.path).length,
  hasAdmin: s.users.some((u) => u.roles.includes(SUPER_ADMIN)),
});

/* A backup file comes from outside: every value is checked before it can reach the database. */
const bad = () => new UserError("Le contenu de ce fichier n'est pas valable. Rien n'a été importé.");
type Raw = Record<string, unknown>;
const objects = (v: unknown): Raw[] => {
  if (!Array.isArray(v) || v.some((x) => typeof x !== "object" || x === null)) throw bad();
  return v as Raw[];
};
const str = (v: unknown, max = 500): string => {
  if (typeof v !== "string" || !v || v.length > max) throw bad();
  return v;
};
const maybe = (v: unknown, max = 10_000): string | null => (v === null || v === undefined || v === "" ? null : str(v, max));
const strings = (v: unknown): string[] => {
  if (!Array.isArray(v)) throw bad();
  return v.map((x) => str(x));
};
const when = (v: unknown): string => {
  const s = str(v, 40);
  if (Number.isNaN(Date.parse(s))) throw bad();
  return new Date(s).toISOString();
};
const node = (n: Raw): SnapNode => ({
  id: str(n.id),
  name: str(n.name),
  parentId: maybe(n.parentId),
  createdAt: when(n.createdAt),
});

export function parseSnapshot(data: Raw): Snapshot {
  return {
    org: maybe(data.org, 200),
    users: objects(data.users).map((u) => {
      const password = str(u.password);
      if (!isKnownHash(password)) throw bad();
      return {
        email: str(u.email),
        firstName: str(u.firstName),
        lastName: str(u.lastName),
        password,
        roles: strings(u.roles),
        createdAt: when(u.createdAt),
        mustChangePassword: u.mustChangePassword === true,
      };
    }),
    roles: objects(data.roles).map((r) => ({
      name: str(r.name),
      description: maybe(r.description),
      permissions: strings(r.permissions),
      createdAt: when(r.createdAt),
    })),
    folders: objects(data.folders).map(node),
    themes: objects(data.themes).map(node),
    keywords: objects(data.keywords).map((k) => ({ id: str(k.id), name: str(k.name), themeIds: strings(k.themeIds) })),
    files: objects(data.files).map((f) => {
      const size = f.size;
      const date = maybe(f.dateTexte, 10);
      if (typeof size !== "number" || !Number.isSafeInteger(size) || size < 0) throw bad();
      if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad();
      return {
        id: str(f.id),
        name: str(f.name).replace(new RegExp(BAD_NAME_CHARS, "g"), "-"),
        objet: maybe(f.objet),
        folderId: maybe(f.folderId),
        dateTexte: date,
        commentaire: maybe(f.commentaire),
        keywordIds: strings(f.keywordIds),
        themeIds: strings(f.themeIds),
        size,
        sha256: maybe(f.sha256, 64),
        createdAt: when(f.createdAt),
        updatedAt: when(f.updatedAt),
        path: maybe(f.path, 5000),
      };
    }),
  };
}
