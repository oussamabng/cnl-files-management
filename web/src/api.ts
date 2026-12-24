import { useCallback, useEffect, useState } from "react";
import type { Cote } from "../../shared/cote.ts";
import type { Permission } from "../../shared/permissions.ts";

export type User = {
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  roles: { id: string; name: string }[];
  permissions: Permission[];
  superAdmin: boolean;
  mustChangePassword: boolean;
};
export type AppState = { needsSetup: boolean; user: User | null; org: string; version: string | null; maxUploadBytes: number };
export type Named = { id: string; name: string };
export type Doc = {
  id: string;
  name: string;
  objet: string | null;
  folderId: string | null;
  folderPath: string[];
  date: string | null;
  commentaire: string | null;
  size: number;
  missing: boolean;
  inline: boolean;
  createdAt: string;
  cote: Cote | null;
  keywords: Named[];
  themes: Named[];
};
export type Node = {
  id: string /** order of creation */;
  n: number;
  name: string;
  parentId: string | null;
  files: number;
  children: number;
};
export type Keyword = { id: string; name: string; files: number; themeIds: string[] };
export type Role = {
  id: string;
  name: string;
  description: string | null;
  users: number;
  createdAt: string;
  locked: boolean;
  permissions: Permission[];
};
export type Job = {
  id: string;
  kind: string;
  state: "running" | "done" | "error";
  step: string;
  done: number;
  total: number;
  result?: unknown;
  error?: string;
};

/** Proves to the server that the request comes from these pages: another website cannot add it. */
const OURS = { "x-cnl-drive": "1" };
/** The words to show for anything that can be thrown. */
export const why = (e: unknown) => (e instanceof Error ? e.message : "Une erreur s'est produite. Recommencez.");
const OFFLINE = "Le serveur ne répond pas. Vérifiez que l'ordinateur principal est allumé et relié au réseau, puis réessayez.";

// biome-ignore lint/suspicious/noExplicitAny: each caller says what it expects
export async function api<T = any>(
  method: string,
  path: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { ...OURS, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(OFFLINE);
  }
  const data = await res.json().catch(() => ({}));
  if ((res.status === 401 && path !== "/api/login") || data.code === "PASSWORD_CHANGE_REQUIRED")
    window.dispatchEvent(new Event("signed-out"));
  if (!res.ok) throw new Error(data.error ?? "Une erreur s'est produite. Recommencez.");
  return data;
}

/** Sends a file as it is, and says how far it has gone. */
export function sendFile<T>(
  path: string,
  file: File,
  headers: Record<string, string>,
  onProgress: (ratio: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open("POST", path);
    for (const [k, v] of Object.entries({ ...OURS, ...headers })) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onerror = () =>
      reject(
        new Error("L'envoi s'est arrêté. Vérifiez que le fichier existe toujours et que le réseau fonctionne, puis recommencez."),
      );
    x.onload = () => {
      let data: { error?: string } = {};
      try {
        data = JSON.parse(x.responseText);
      } catch {}
      if (x.status < 300) resolve(data as T);
      else reject(new Error(data.error ?? "Une erreur s'est produite. Recommencez."));
    };
    x.send(file);
  });
}
export const upload = (file: File, meta: object, onProgress: (ratio: number) => void) =>
  sendFile<Doc>("/api/files", file, { "x-document": encodeURIComponent(JSON.stringify(meta)) }, onProgress);

/** Starts a download, without leaving the page. */
export function download(url: string): void {
  const a = document.createElement("a");
  a.href = url;
  a.download = "";
  a.click();
}

/* What was already loaded is shown at once when a page is opened again, then refreshed. */
const kept = new Map<string, unknown>();
const keep = (path: string, data: unknown) => {
  kept.delete(path);
  kept.set(path, data);
  if (kept.size > 60) kept.delete(kept.keys().next().value ?? "");
};
/** Another person, or other data: nothing of the previous ones may remain on screen. */
export const forget = () => kept.clear();
/** The object already on screen when nothing changed, so that React has nothing to redo. */
const same = <T>(next: T, known: unknown): T =>
  known !== undefined && JSON.stringify(known) === JSON.stringify(next) ? (known as T) : next;

/** Loads data and keeps the previous result on screen while refreshing. */
export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(() => ((path && kept.get(path)) as T) ?? null);
  const [error, setError] = useState("");
  const [tick, setTick] = useState(0);
  useEffect(() => {
    if (!path) return;
    let live = true;
    const known = kept.get(path);
    if (known !== undefined) setData(known as T);
    api<T>("GET", path).then(
      (d) => {
        const next = same(d, known);
        keep(path, next);
        if (live) {
          setData(next);
          setError("");
        }
      },
      (e) => live && setError(e.message),
    );
    return () => {
      live = false;
    };
  }, [path, tick]);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  return { data, error, reload };
}

export type Found = {
  items: Doc[];
  total: number;
  offset: number;
  all: number;
  words: string[];
  suggestion?: string | null;
  elsewhere?: number;
};

/** Starts a long operation and follows it until the end. */
export async function runJob<T>(
  path: string,
  body: unknown,
  onStep: (j: Job) => void,
  headers?: Record<string, string>,
): Promise<T> {
  let j = await api<Job>("POST", path, body, headers);
  const id = j.id;
  while (j.state === "running") {
    onStep(j);
    await new Promise((r) => setTimeout(r, 250));
    j = await api<Job>("GET", `/api/jobs/${id}`);
  }
  if (j.state === "error") throw new Error(j.error);
  return j.result as T;
}

/* ---------- Words ---------- */
const MONTHS = [
  "janvier",
  "février",
  "mars",
  "avril",
  "mai",
  "juin",
  "juillet",
  "août",
  "septembre",
  "octobre",
  "novembre",
  "décembre",
];
export function longDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const [y, m, d] = (iso.length > 10 ? localDay(new Date(iso)) : iso).split("-").map(Number);
  return `${d === 1 ? "1er" : d} ${MONTHS[m - 1]} ${y}`;
}
export const localDay = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const count = (n: number, word: string, plural = `${word}s`) => `${n.toLocaleString("fr-FR")} ${n > 1 ? plural : word}`;
export function bytes(n: number): string {
  if (n >= 1e9) return `${(n / 1e9).toFixed(1).replace(".", ",")} Go`;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(".", ",")} Mo`;
  return `${Math.max(n ? 1 : 0, Math.round(n / 1e3))} Ko`;
}
export const plain = (s: string) =>
  s.normalize("NFKD").replace(/\p{M}/gu, "").replace(/œ/gi, "oe").replace(/’/g, "'").toLowerCase();

export type TreeRow = Node & { path: string[]; depth: number };
/** Tree order: every item right after its parent, with its full path. */
export function flatten(nodes: Node[]): TreeRow[] {
  const kids = new Map<string, Node[]>();
  for (const n of nodes) {
    const k = n.parentId ?? "";
    kids.set(k, [...(kids.get(k) ?? []), n]);
  }
  const out: TreeRow[] = [];
  const walk = (parent: string, path: string[]) => {
    for (const n of kids.get(parent) ?? []) {
      const p = [...path, n.name];
      out.push({ ...n, path: p, depth: path.length });
      walk(n.id, p);
    }
  };
  walk("", []);
  return out;
}
