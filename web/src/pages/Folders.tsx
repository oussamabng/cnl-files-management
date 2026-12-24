// The explorer: the tree of folders on the left, what the chosen one contains on the right. Files can be dragged onto a folder.

import {
  ChevronDown,
  ChevronRight,
  Edit,
  Folder,
  FolderOpen,
  FolderPlus,
  Home,
  MoreHorizontal,
  Search,
  Trash2,
  Upload as UploadIcon,
} from "lucide-react";
import { type DragEvent, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { api, count, type TreeRow, why } from "../api.ts";
import { ColumnsMenu, DRAG, FilesTable, useColumns, useFileActions, useFiles } from "../FilesTable.tsx";
import { TreeDialog, useLibrary } from "../pickers.tsx";
import { Empty, filesChanged, Note, useApp } from "../shared.tsx";
import { TreeBrowser } from "../TreeBrowser.tsx";

export function Folders({ id }: { id?: string }) {
  const { go, can, say, ask, add } = useApp();
  const lib = useLibrary();
  const columns = useColumns();
  const act = useFileActions(filesChanged);
  const [form, setForm] = useState<{ node?: TreeRow; parent?: string } | null>(null);
  const [sort, setSort] = useState("name");
  const here = lib.folders.find((f) => f.id === id);
  const files = useFiles(
    !can("FILES_VIEW") ? null : id ? `/api/files?folder=${id}&exact=1&sort=${sort}` : `/api/files?unfiled=1&sort=${sort}`,
  );
  const visit = (to: string) => go("dossiers", to ? { id: to } : {});
  const remove = async (f: TreeRow) => {
    if (f.files || f.children)
      return say(
        `« ${f.name} » n'est pas vide (${count(f.files, "fichier")}, ${count(f.children, "sous-dossier")}). Déplacez ou supprimez d'abord son contenu.`,
        true,
      );
    if (
      !(await ask({
        title: "Supprimer le dossier ?",
        text: <p className="font-medium text-foreground">{f.name}</p>,
        yes: "Supprimer",
        danger: true,
      }))
    )
      return;
    try {
      await api("DELETE", `/api/folders/${f.id}`);
      say("Le dossier est supprimé.");
      lib.reload();
      if (f.id === id) visit(f.parentId ?? "");
    } catch (e) {
      say(why(e), true);
    }
  };
  const drop = can("FILES_UPDATE")
    ? (e: DragEvent, to: TreeRow | null) => {
        const ids: string[] = JSON.parse(e.dataTransfer.getData(DRAG) || "[]");
        if (ids.length)
          act
            .move(
              ids.map((x) => ({ id: x, folderId: to?.id ?? null })),
              to?.name ?? "Sans dossier",
            )
            .then((ok) => ok && files.setPicked([]));
      }
    : undefined;
  if (!lib.ready) return null;
  if (id && !here)
    return (
      <Empty icon={Folder} title="Ce dossier n'existe plus">
        <Button variant="outline" onClick={() => visit("")}>
          Tous les dossiers
        </Button>
      </Empty>
    );
  const inside = files.data?.total ?? 0;
  const kids = lib.folders.some((f) => (f.parentId ?? "") === (id ?? ""));
  return (
    <div className="grid flex-1 grid-cols-1 items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
      <aside className="sticky top-16 flex max-h-[calc(100vh-5rem)] flex-col rounded-lg border max-lg:hidden">
        <div className="flex items-center justify-between border-b py-1.5 pr-1.5 pl-3">
          <span className="font-medium">Dossiers</span>
          {can("FOLDERS_CREATE") && (
            <Button
              variant="ghost"
              className="size-8 p-0"
              title="Nouveau dossier"
              aria-label="Nouveau dossier"
              onClick={() => setForm({ parent: id })}
            >
              <FolderPlus />
            </Button>
          )}
        </div>
        <Tree rows={lib.folders} here={id} visit={visit} drop={drop} />
      </aside>
      <div className="grid min-w-0 grid-cols-1 gap-4">
        <TreeBrowser
          rows={lib.folders}
          here={here}
          visit={visit}
          icon={Folder}
          top="Tous les dossiers"
          drop={drop}
          badges={(f) => [count(f.files, "fichier"), ...(f.children ? [count(f.children, "sous-dossier")] : [])]}
          edit={can("FOLDERS_UPDATE") ? (node) => setForm({ node }) : undefined}
          remove={can("FOLDERS_DELETE") ? remove : undefined}
          actions={
            <>
              {can("FOLDERS_CREATE") && (
                <Button variant="outline" size="sm" onClick={() => setForm({ parent: id })}>
                  <FolderPlus />
                  Nouveau dossier
                </Button>
              )}
              {here && can("FILES_UPLOAD") && (
                <Button variant="outline" size="sm" onClick={() => add(here.id)}>
                  <UploadIcon />
                  Ajouter ici
                </Button>
              )}
              {here && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      size="sm"
                      className="size-8 p-0"
                      title="Autres actions"
                      aria-label="Actions sur ce dossier"
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {can("FILES_VIEW") && (
                      <DropdownMenuItem onSelect={() => go("fichiers", { folder: here.id })}>
                        <Search />
                        Chercher dans ce dossier
                      </DropdownMenuItem>
                    )}
                    {can("FOLDERS_UPDATE") && (
                      <DropdownMenuItem onSelect={() => setForm({ node: here })}>
                        <Edit />
                        Renommer ou déplacer
                      </DropdownMenuItem>
                    )}
                    {can("FOLDERS_DELETE") && (
                      <DropdownMenuItem variant="destructive" onSelect={() => remove(here)}>
                        <Trash2 />
                        Supprimer
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </>
          }
        />
        {files.error && <Note kind="bad">{files.error}</Note>}
        {inside > 0 && (
          <section className="grid grid-cols-1 gap-1">
            <div className="flex items-center justify-between">
              <h2 className="font-medium">{here ? "Fichiers de ce dossier" : "Fichiers sans dossier"}</h2>
              <ColumnsMenu columns={columns} except="folder" />
            </div>
            <FilesTable files={files} lib={lib} changed={filesChanged} columns={columns} sort={sort} setSort={setSort} inFolder />
          </section>
        )}
        {files.data && !inside && !kids && (
          <div className="rounded-md border">
            <Empty icon={Folder} title={here ? "Ce dossier est vide" : "Il n'y a pas encore de dossiers"}>
              {here
                ? can("FILES_UPLOAD") && (
                    <Button size="sm" onClick={() => add(here.id)}>
                      <UploadIcon />
                      Ajouter des fichiers ici
                    </Button>
                  )
                : can("FOLDERS_CREATE") && (
                    <Button size="sm" onClick={() => setForm({})}>
                      <FolderPlus />
                      Créer un dossier
                    </Button>
                  )}
            </Empty>
          </div>
        )}
      </div>
      {form && (
        <TreeDialog
          kind="folders"
          rows={lib.folders}
          node={form.node}
          parent={form.parent}
          close={() => setForm(null)}
          saved={lib.reload}
        />
      )}
    </div>
  );
}

type Drop = ((e: DragEvent, to: TreeRow | null) => void) | undefined;
/** Something that receives dragged files, and shows it. */
export function useDrop(drop: Drop, to: TreeRow | null) {
  const [over, setOver] = useState(false);
  if (!drop) return { over: false, on: {} };
  const ours = (e: DragEvent) => e.dataTransfer.types.includes(DRAG);
  return {
    over,
    on: {
      onDragOver: (e: DragEvent) => {
        if (!ours(e)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => {
        setOver(false);
        if (!ours(e)) return;
        e.preventDefault();
        drop(e, to);
      },
    },
  };
}

function Tree({ rows, here, visit, drop }: { rows: TreeRow[]; here?: string; visit: (id: string) => void; drop: Drop }) {
  const parents = useMemo(() => new Map(rows.map((r) => [r.id, r.parentId])), [rows]);
  const [open, setOpen] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(sessionStorage.getItem("arbre") ?? "") as string[]);
    } catch {
      return new Set(rows.length <= 25 ? rows.map((r) => r.id) : []);
    }
  });
  const keep = (s: Set<string>) => {
    try {
      sessionStorage.setItem("arbre", JSON.stringify([...s]));
    } catch {}
    setOpen(s);
  };
  // The branch of the folder on screen is always open.
  useEffect(() => {
    const s = new Set(open);
    for (let p = here; p; p = parents.get(p) ?? undefined) s.add(p);
    if (s.size !== open.size) keep(s);
  }, [here, parents]);
  const flip = (k: string) => {
    const s = new Set(open);
    if (s.has(k)) {
      s.delete(k);
    } else {
      s.add(k);
    }
    keep(s);
  };
  const shown = rows.filter((r) => {
    for (let p = r.parentId; p; p = parents.get(p) ?? null) if (!open.has(p)) return false;
    return true;
  });
  return (
    <nav className="overflow-y-auto p-1.5" aria-label="Arborescence" data-explorer>
      <Branch row={null} on={!here} visit={visit} drop={drop} />
      {shown.map((r) => (
        <Branch key={r.id} row={r} on={r.id === here} open={open.has(r.id)} flip={() => flip(r.id)} visit={visit} drop={drop} />
      ))}
    </nav>
  );
}

function Branch({
  row: r,
  on,
  open,
  flip,
  visit,
  drop,
}: {
  row: TreeRow | null;
  on: boolean;
  open?: boolean;
  flip?: () => void;
  visit: (id: string) => void;
  drop: Drop;
}) {
  const target = useDrop(drop, r);
  const Icon = !r ? Home : on ? FolderOpen : Folder;
  return (
    <div
      {...target.on}
      className={cn(
        "flex items-center rounded-md",
        on ? "bg-accent" : "hover:bg-accent/60",
        target.over && "bg-blue-100 ring-1 ring-primary",
      )}
      style={{ paddingLeft: r ? `${r.depth * 0.9}rem` : 0 }}
    >
      {r?.children ? (
        <button
          type="button"
          className="rounded p-1 text-muted-foreground"
          aria-label={open ? `Replier ${r.name}` : `Déplier ${r.name}`}
          onClick={flip}
        >
          {open ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
        </button>
      ) : (
        <span className="w-5.5 shrink-0" />
      )}
      <button
        type="button"
        className={cn("flex min-w-0 flex-1 items-center gap-2 py-1.5 pr-2 text-left", on && "font-medium text-primary")}
        aria-current={on ? "true" : undefined}
        title={r?.path.join(" / ")}
        onClick={() => visit(r?.id ?? "")}
      >
        <Icon className={cn("size-4 shrink-0", r ? "text-blue-600" : "text-muted-foreground")} />
        <span className="min-w-0 flex-1 truncate">{r?.name ?? "Tous les dossiers"}</span>
        {r && <span className="text-xs font-normal text-muted-foreground tabular-nums">{r.files}</span>}
      </button>
    </div>
  );
}
