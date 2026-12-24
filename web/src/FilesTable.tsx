// The files table: same columns as CNL Drive. Used on the files page and inside each folder.

import {
  ArrowDown,
  ArrowUp,
  Columns3,
  Copy,
  Download,
  Edit,
  ExternalLink,
  Eye,
  FileText,
  Folder,
  FolderInput,
  Home,
  MessageCircle,
  MoreHorizontal,
  Printer,
  Tags,
  Trash2,
  X,
} from "lucide-react";
import { type DragEvent, useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { splitExt } from "../../shared/cote.ts";
import { api, bytes, count, type Doc, download, type Found, longDate, type Named, useLoad, why } from "./api.ts";
import { docTitle, FileIcon, Highlight, kindName } from "./files.tsx";
import { FolderField, groupChoices, keywordChoices, type Library, MultiSelect } from "./pickers.tsx";
import { EditDialog, isPrintable, PrintDialog, Reader, useReader } from "./Reader.tsx";
import { copyText, Field, filesChanged, Note, Pager, Spin, shortDate, useApp, useFilesChanged, useWork } from "./shared.tsx";

/** Opening outside the application, and deleting with a way back. Shared by the table and the reader. */
export function useFileActions(changed: () => void) {
  const { say, ask } = useApp();
  const failed = (e: unknown) => say(why(e), true);
  /** Moves files and offers to put them back. `where`: what to call the destination. */
  const move = async (items: { id: string; folderId: string | null }[], where: string) => {
    try {
      const res = await api<{ before: typeof items; refused: string[] }>("POST", "/api/files/move", { items });
      const back = async () => {
        await api("POST", "/api/files/move", { items: res.before }).then(
          () => say("Les fichiers sont revenus à leur place."),
          failed,
        );
        filesChanged();
      };
      const n = res.before.length;
      const refused = res.refused.length
        ? ` ${count(res.refused.length, "fichier n'a pas bougé : son nom existe déjà là-bas", "fichiers n'ont pas bougé : leur nom existe déjà là-bas")}.`
        : "";
      if (n)
        say(`${count(n, "fichier déplacé", "fichiers déplacés")} dans « ${where} ».${refused}`, false, {
          label: "Annuler",
          run: back,
        });
      else if (refused) say(refused.trim(), true);
      changed();
      return !!n;
    } catch (e) {
      failed(e);
      return false;
    }
  };
  /** One file as it is; several in a single archive. */
  const save = async (docs: Doc[]) => {
    const files = docs.filter((d) => !d.missing);
    if (files.length === 1) return download(`/api/files/${files[0].id}/content?download=1`);
    try {
      download((await api<{ url: string }>("POST", "/api/files/archive", { ids: files.map((d) => d.id) })).url);
      say(`${count(files.length, "fichier")} dans une seule archive : le téléchargement commence.`);
    } catch (e) {
      failed(e);
    }
  };
  const remove = async (docs: Doc[], after?: () => void) => {
    const n = docs.length;
    if (
      !(await ask({
        title: n > 1 ? `Supprimer ${n} fichiers ?` : "Supprimer le fichier ?",
        danger: true,
        yes: "Supprimer",
        text: (
          <>
            <ul className="font-medium break-words text-foreground">
              {docs.slice(0, 5).map((d) => (
                <li key={d.id}>{docTitle(d)}</li>
              ))}
              {n > 5 && <li>et {n - 5} autres</li>}
            </ul>
            <p>
              {n > 1 ? "Ils iront" : "Il ira"} dans la corbeille. Vous pourrez {n > 1 ? "les" : "le"} reprendre pendant 30 jours.
            </p>
          </>
        ),
      }))
    )
      return false;
    try {
      for (const d of docs) await api("DELETE", `/api/files/${d.id}`);
      const undo = async () => {
        try {
          for (const d of docs) await api("POST", `/api/trash/${d.id}/restore`);
          say(n > 1 ? "Les fichiers sont de retour." : "Le fichier est de retour.");
        } catch (e) {
          failed(e);
        }
        window.dispatchEvent(new Event("restored")); // the trash may be on screen by now
        filesChanged();
      };
      say(n > 1 ? `${n} fichiers sont dans la corbeille.` : "Le fichier est dans la corbeille.", false, {
        label: "Annuler la suppression",
        run: undo,
      });
      after?.();
    } catch (e) {
      failed(e);
    }
    filesChanged();
    return true;
  };
  return {
    move,
    save,
    remove,
    openOutside: (d: Doc) => void window.open(`/api/files/${d.id}/content`, "_blank", "noopener"),
  };
}

const readRows = () => {
  try {
    return Number(localStorage.getItem("lignes")) || 10;
  } catch {
    return 10;
  }
};
/** One page of files, and going from one page to the next while reading. `query` ends without paging. */
export function useFiles(query: string | null) {
  const reader = useReader();
  const [size, setRows] = useState(readRows);
  const [at, setAt] = useState({ query, page: 0 });
  const page = at.query === query ? at.page : 0; // another question starts at its first page
  const { data, error, reload } = useLoad<Found>(query && `${query}&offset=${page * size}&limit=${size}`);
  useFilesChanged(reload);
  /** Ticked files, kept from one page to the next; another question starts afresh. */
  const [ticked, setTicked] = useState<{ query: string | null; docs: Doc[] }>({ query, docs: [] });
  const picked = ticked.query === query ? ticked.docs : [];
  const setPicked = (docs: Doc[]) => setTicked({ query, docs });
  const setPage = (p: number) => setAt({ query, page: p });
  /** Reading went past the end (or the start) of this page: open the first (or last) file of the other one. */
  const crossing = useRef(0);
  useEffect(() => {
    if (!data) return;
    if (data.offset > 0 && data.offset >= data.total) return setPage(Math.max(0, Math.ceil(data.total / size) - 1)); // the last row of the last page is gone
    if (!crossing.current || data.offset !== page * size || !data.items.length) return;
    reader.open(data.items[crossing.current > 0 ? 0 : data.items.length - 1].id);
    crossing.current = 0;
  }, [data]);
  return {
    data,
    error,
    reload,
    reader,
    page,
    size,
    setPage,
    picked,
    setPicked,
    setSize: (s: number) => {
      try {
        localStorage.setItem("lignes", String(s));
      } catch {}
      setRows(s);
      setAt({ query, page: Math.floor((page * size) / s) });
    },
    turn: (dir: 1 | -1) => {
      crossing.current = dir;
      return setPage(page + dir);
    },
  };
}

const NONE = (
  <span className="text-muted-foreground/70" title="Aucun">
    –
  </span>
);
const Names = ({ items, title, hits = [], words = [] }: { items: Named[]; title: string; hits?: string[]; words?: string[] }) => {
  if (!items.length) return NONE;
  const sorted = hits.length ? [...items].sort((a, b) => +hits.includes(b.id) - +hits.includes(a.id)) : items;
  const badge = (k: Named) => (
    <Badge
      key={k.id}
      variant="outline"
      className={cn(
        "max-w-full min-w-0 shrink bg-background font-normal",
        hits.includes(k.id) && "border-blue-300 bg-blue-50 text-blue-800",
      )}
    >
      <span className="truncate">
        <Highlight text={k.name} words={words} />
      </span>
    </Badge>
  );
  if (items.length === 1) return <div className="flex min-w-0">{badge(sorted[0])}</div>;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <div className="flex min-w-0 items-center gap-1">
          {badge(sorted[0])}
          <Badge variant="secondary">+{items.length - 1}</Badge>
        </div>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs">
        <b>{title}</b>
        <br />
        {items.map((k) => k.name).join(", ")}
      </TooltipContent>
    </Tooltip>
  );
};

/* ---------- Columns ---------- */
type Col = "folder" | "date" | "comment" | "groups" | "keywords" | "added";
const COLS: [Col, string][] = [
  ["folder", "Emplacement"],
  ["date", "Date"],
  ["comment", "Commentaire"],
  ["groups", "Groupes"],
  ["keywords", "Mots-clés"],
  ["added", "Ajouté le"],
];
export function useColumns() {
  const [hidden, setHidden] = useState<Col[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("colonnes") ?? "") as Col[];
    } catch {
      return ["added"];
    }
  });
  const flip = (c: Col) => {
    const next = hidden.includes(c) ? hidden.filter((x) => x !== c) : [...hidden, c];
    try {
      localStorage.setItem("colonnes", JSON.stringify(next));
    } catch {}
    setHidden(next);
  };
  return { shows: (c: Col) => !hidden.includes(c), flip };
}
export const ColumnsMenu = ({ columns, except }: { columns: ReturnType<typeof useColumns>; except?: Col }) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="ghost" className="text-muted-foreground" title="Choisir les colonnes du tableau">
        <Columns3 />
        Colonnes
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end">
      <DropdownMenuLabel>Colonnes affichées</DropdownMenuLabel>
      {COLS.filter(([c]) => c !== except).map(([c, label]) => (
        <DropdownMenuCheckboxItem
          key={c}
          checked={columns.shows(c)}
          onCheckedChange={() => columns.flip(c)}
          onSelect={(e) => e.preventDefault()}
        >
          {label}
        </DropdownMenuCheckboxItem>
      ))}
    </DropdownMenuContent>
  </DropdownMenu>
);

type Sorts = "name" | "folder" | "date";
const SORT: Record<Sorts, [first: string, second: string]> = {
  name: ["name", "name-desc"],
  folder: ["folder", "folder-desc"],
  date: ["recent", "old"],
};
/** What is dragged from the table onto a folder. */
export const DRAG = "application/x-cnl-fichiers";

export function FilesTable({
  files,
  lib,
  changed,
  sort,
  setSort,
  hits = [],
  inFolder,
  columns,
}: {
  files: ReturnType<typeof useFiles>;
  lib: Library;
  changed: () => void;
  sort: string;
  setSort: (s: string) => void;
  hits?: string[] /** Every file is in the folder already shown above. */;
  inFolder?: boolean;
  columns: ReturnType<typeof useColumns>;
}) {
  const { can } = useApp();
  const { data, reader, page, size, picked, setPicked } = files;
  const act = useFileActions(changed);
  const [editing, setEditing] = useState<Doc | null>(null);
  const [printing, setPrinting] = useState<Doc | null>(null);
  const [comment, setComment] = useState<Doc | null>(null);
  if (!data) return null;
  const { words } = data;
  // Little room (small screen, large text): the least useful columns step aside. Sizes are in rem, so they follow the text.
  const when = inFolder
    ? { groups: "@max-[46rem]:hidden", comment: "@max-[39rem]:hidden", folder: "", keywords: "@max-[31rem]:hidden" }
    : {
        groups: "@max-[58rem]:hidden",
        comment: "@max-[50rem]:hidden",
        folder: "@max-[31rem]:hidden",
        keywords: "@max-[40rem]:hidden",
      };
  const on = (c: Col) => columns.shows(c) && !(inFolder && c === "folder");
  const isPicked = (d: Doc) => picked.some((x) => x.id === d.id);
  const tick = (d: Doc) => setPicked(isPicked(d) ? picked.filter((x) => x.id !== d.id) : [...picked, d]);
  const here = data.items.filter(isPicked).length;
  const tickAll = () =>
    setPicked(
      here === data.items.length
        ? picked.filter((x) => !data.items.some((d) => d.id === x.id))
        : [...picked, ...data.items.filter((d) => !isPicked(d))],
    );
  const drag = (e: DragEvent, d: Doc) => {
    const docs = isPicked(d) ? picked : [d];
    e.dataTransfer.setData(DRAG, JSON.stringify(docs.map((x) => x.id)));
    e.dataTransfer.effectAllowed = "move";
    const ghost = document.createElement("div");
    ghost.textContent = docs.length > 1 ? `${docs.length} fichiers` : docTitle(d);
    ghost.className =
      "fixed -top-20 left-0 max-w-64 truncate rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground";
    document.body.append(ghost);
    e.dataTransfer.setDragImage(ghost, 12, 12);
    setTimeout(() => ghost.remove());
  };
  const sortable = (id: Sorts, label: string, className?: string) => {
    const [one, two] = SORT[id];
    const active = sort === one || sort === two;
    const down = sort === "name-desc" || sort === "folder-desc" || sort === "recent";
    return (
      <TableHead className={className} aria-sort={active ? (down ? "descending" : "ascending") : "none"}>
        <button
          type="button"
          className="inline-flex items-center gap-1 font-medium hover:text-primary"
          title="Trier"
          onClick={() => setSort(sort === one ? two : one)}
        >
          {label}
          {active && (down ? <ArrowDown className="size-3.5" /> : <ArrowUp className="size-3.5" />)}
        </button>
      </TableHead>
    );
  };
  return (
    <div className="space-y-3">
      <div className="@container relative rounded-md border">
        {picked.length > 0 && <Together docs={picked} lib={lib} act={act} changed={changed} clear={() => setPicked([])} />}
        <Table className={"min-w-[24rem] table-fixed"} data-files>
          <TableHeader>
            <TableRow className="hover:bg-transparent">
              <TableHead className="w-10 pl-3">
                <Checkbox
                  className="align-middle"
                  checked={here && here === data.items.length ? true : here ? "indeterminate" : false}
                  onCheckedChange={tickAll}
                  aria-label="Sélectionner toute la page"
                />
              </TableHead>
              {sortable("name", "Fichier")}
              {on("folder") && sortable("folder", "Emplacement", cn("w-[7.6rem]", when.folder))}
              {on("date") && sortable("date", "Date", "w-24")}
              {on("comment") && <TableHead className={cn("w-[6.6rem]", when.comment)}>Commentaire</TableHead>}
              {on("groups") && <TableHead className={cn("w-[7.5rem]", when.groups)}>Groupes</TableHead>}
              {on("keywords") && <TableHead className={cn("w-[8.6rem]", when.keywords)}>Mots-clés</TableHead>}
              {on("added") && <TableHead className="w-24">Ajouté le</TableHead>}
              <TableHead className="w-[4.6rem]">
                <span className="sr-only">Actions</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.items.map((d) => {
              const title = docTitle(d);
              return (
                <Row
                  key={d.id}
                  last={!reader.id && d.id === reader.last}
                  picked={isPicked(d)}
                  open={() => reader.open(d.id)}
                  drag={can("FILES_UPDATE") ? (e) => drag(e, d) : undefined}
                >
                  <TableCell className="py-1 pl-3">
                    <Checkbox
                      className="align-middle"
                      checked={isPicked(d)}
                      onCheckedChange={() => tick(d)}
                      aria-label={`Sélectionner ${title}`}
                    />
                  </TableCell>
                  <TableCell className="py-1">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <FileIcon name={d.name} />
                      <button
                        type="button"
                        className="block min-w-0 flex-1 text-left"
                        title={d.name}
                        onClick={() => reader.open(d.id)}
                        data-open={d.name}
                      >
                        <span className="block truncate font-medium group-hover/row:text-blue-600">
                          <Highlight text={title} words={words} />
                        </span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {d.missing ? (
                            <span className="text-destructive">Fichier introuvable</span>
                          ) : title === splitExt(d.name)[0] ? (
                            `${kindName(d.name)}, ${bytes(d.size)}`
                          ) : (
                            <Highlight text={d.name} words={words} />
                          )}
                        </span>
                      </button>
                    </div>
                  </TableCell>
                  {on("folder") && (
                    <TableCell className={cn("py-1", when.folder)}>
                      <span
                        className="flex min-w-0 items-center gap-1.5 text-muted-foreground"
                        title={d.folderPath.join(" / ") || "Sans dossier"}
                      >
                        {d.folderId ? (
                          <Folder className="size-3.5 shrink-0 text-blue-600" />
                        ) : (
                          <Home className="size-3.5 shrink-0" />
                        )}
                        <span className="truncate">
                          {d.folderPath.length > 1
                            ? `${d.folderPath.at(-2)} / ${d.folderPath.at(-1)}`
                            : (d.folderPath[0] ?? "Sans dossier")}
                        </span>
                      </span>
                    </TableCell>
                  )}
                  {on("date") && (
                    <TableCell className="py-1 tabular-nums">
                      {d.date ? <span title={longDate(d.date)}>{shortDate(d.date)}</span> : NONE}
                    </TableCell>
                  )}
                  {on("comment") && (
                    <TableCell className={cn("py-1", when.comment)}>
                      {d.commentaire ? (
                        <button
                          type="button"
                          className="flex w-full min-w-0 items-center gap-1.5 text-left hover:text-primary"
                          title="Lire le commentaire"
                          onClick={() => setComment(d)}
                        >
                          <MessageCircle className="size-3.5 shrink-0 text-blue-600" />
                          <span className="truncate">
                            <Highlight text={d.commentaire} words={words} />
                          </span>
                        </button>
                      ) : (
                        NONE
                      )}
                    </TableCell>
                  )}
                  {on("groups") && (
                    <TableCell className={cn("py-1", when.groups)}>
                      <Names items={d.themes} title="Tous les groupes" hits={hits} />
                    </TableCell>
                  )}
                  {on("keywords") && (
                    <TableCell className={cn("py-1", when.keywords)}>
                      <Names items={d.keywords} title="Tous les mots-clés" hits={hits} words={words} />
                    </TableCell>
                  )}
                  {on("added") && <TableCell className="py-1 tabular-nums">{shortDate(d.createdAt)}</TableCell>}
                  <TableCell className="py-1 pr-2">
                    <div className="flex justify-end">
                      {!d.missing && (
                        <Button
                          variant="ghost"
                          className="size-8 p-0 opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100"
                          title="Télécharger"
                          aria-label={`Télécharger ${title}`}
                          onClick={() => act.save([d])}
                        >
                          <Download />
                        </Button>
                      )}
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" className="size-8 p-0" title="Actions" aria-label={`Actions : ${title}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => reader.open(d.id)}>
                            <Eye />
                            Lire
                          </DropdownMenuItem>
                          {!d.missing && (
                            <DropdownMenuItem onSelect={() => act.openOutside(d)}>
                              <ExternalLink />
                              Ouvrir dans une autre fenêtre
                            </DropdownMenuItem>
                          )}
                          {!d.missing && (
                            <DropdownMenuItem onSelect={() => act.save([d])}>
                              <Download />
                              Télécharger
                            </DropdownMenuItem>
                          )}
                          {!d.missing && isPrintable(d) && (
                            <DropdownMenuItem onSelect={() => setPrinting(d)}>
                              <Printer />
                              Imprimer
                            </DropdownMenuItem>
                          )}
                          {(can("FILES_UPDATE") || can("FILES_DELETE")) && <DropdownMenuSeparator />}
                          {can("FILES_UPDATE") && (
                            <DropdownMenuItem onSelect={() => setEditing(d)}>
                              <Edit />
                              Modifier
                            </DropdownMenuItem>
                          )}
                          {can("FILES_DELETE") && (
                            <DropdownMenuItem variant="destructive" onSelect={() => act.remove([d])}>
                              <Trash2 />
                              Supprimer
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </TableCell>
                </Row>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <Pager
        page={page}
        size={size}
        total={data.total}
        unit={data.total > 1 ? "fichiers" : "fichier"}
        setPage={files.setPage}
        setSize={files.setSize}
      />
      <Reader
        docs={data.items}
        offset={data.offset}
        total={data.total}
        reader={reader}
        turn={files.turn}
        lib={lib}
        changed={changed}
        words={words}
        hits={hits}
      />
      {editing && <EditDialog doc={editing} lib={lib} close={() => setEditing(null)} changed={changed} />}
      {printing && <PrintDialog doc={printing} close={() => setPrinting(null)} />}
      {comment && <CommentDialog doc={comment} close={() => setComment(null)} />}
    </div>
  );
}

/** The whole row opens the file. The one just read is marked, and brought back into view. */
function Row({
  last,
  picked,
  open,
  drag,
  children,
}: {
  last: boolean;
  picked: boolean;
  open: () => void;
  drag?: (e: DragEvent) => void;
  children: React.ReactNode;
}) {
  const row = useRef<HTMLTableRowElement>(null);
  useEffect(() => {
    if (last) row.current?.scrollIntoView({ block: "nearest" });
  }, [last]);
  const click = (e: React.MouseEvent) => {
    // Its own buttons, a menu shown over the row, or text being selected: not a click on the row.
    if (
      !row.current?.contains(e.target as Node) ||
      (e.target as HTMLElement).closest("button, a, [role=checkbox]") ||
      getSelection()?.toString()
    )
      return;
    open();
  };
  return (
    <tr
      ref={row}
      data-slot="table-row"
      data-last={last || undefined}
      draggable={!!drag}
      onDragStart={drag}
      onClick={click}
      className={cn(
        "group/row cursor-pointer border-b transition-colors hover:bg-muted/50",
        (picked || last) && "bg-blue-50 hover:bg-blue-50",
      )}
    >
      {children}
    </tr>
  );
}

/* ---------- Several files together ---------- */
/** Takes the place of the table's headings, so that nothing moves, and stays in view while scrolling. */
function Together({
  docs,
  lib,
  act,
  changed,
  clear,
}: {
  docs: Doc[];
  lib: Library;
  act: ReturnType<typeof useFileActions>;
  changed: () => void;
  clear: () => void;
}) {
  const { can } = useApp();
  const [doing, setDoing] = useState<"" | "move" | "tag">("");
  return (
    <div className="sticky top-12 z-10 h-0">
      <div
        className="ml-10 flex h-10 items-center gap-0.5 overflow-x-auto rounded-tr-md border-b bg-background pr-1 whitespace-nowrap"
        role="toolbar"
        aria-label="Fichiers sélectionnés"
      >
        <span className="mr-2 px-2 font-medium">{count(docs.length, "fichier sélectionné", "fichiers sélectionnés")}</span>
        {can("FILES_UPDATE") && (
          <Button size="sm" variant="ghost" onClick={() => setDoing("move")}>
            <FolderInput />
            Déplacer
          </Button>
        )}
        {can("FILES_UPDATE") && (
          <Button size="sm" variant="ghost" onClick={() => setDoing("tag")}>
            <Tags />
            Ajouter des mots-clés
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={() => act.save(docs)}>
          <Download />
          Télécharger
        </Button>
        {can("FILES_DELETE") && (
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={async () => (await act.remove(docs)) && clear()}
          >
            <Trash2 />
            Supprimer
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          className="size-8 p-0"
          title="Tout désélectionner"
          aria-label="Tout désélectionner"
          onClick={clear}
        >
          <X />
        </Button>
        {doing === "move" && <MoveDialog docs={docs} lib={lib} act={act} close={() => setDoing("")} done={clear} />}
        {doing === "tag" && (
          <TagDialog
            docs={docs}
            lib={lib}
            close={() => setDoing("")}
            done={() => {
              clear();
              return changed();
            }}
          />
        )}
      </div>
    </div>
  );
}

function MoveDialog({
  docs,
  lib,
  act,
  close,
  done,
}: {
  docs: Doc[];
  lib: Library;
  act: ReturnType<typeof useFileActions>;
  close: () => void;
  done: () => void;
}) {
  const [to, setTo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    const ok = await act.move(
      docs.map((d) => ({ id: d.id, folderId: to || null })),
      lib.folders.find((f) => f.id === to)?.name ?? "Sans dossier",
    );
    close();
    if (ok) done();
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Déplacer {count(docs.length, "fichier")}</DialogTitle>
          <DialogDescription>Choisissez le nouveau dossier.</DialogDescription>
        </DialogHeader>
        <FolderField lib={lib} value={to ?? ""} onChange={setTo} placeholder={to === null ? "Choisir un dossier" : undefined} />
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Annuler
          </Button>
          <Button disabled={busy || to === null} onClick={save}>
            {busy && <Spin />}Déplacer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function TagDialog({ docs, lib, close, done }: { docs: Doc[]; lib: Library; close: () => void; done: () => void }) {
  const { say, can } = useApp();
  const [keywordIds, setKeywords] = useState<string[]>([]);
  const [themeIds, setGroups] = useState<string[]>([]);
  const { busy, error, run } = useWork();
  const create = async (name: string) => {
    const k = await api("POST", "/api/keywords", { name, themeIds: [] });
    lib.reload();
    setKeywords((l) => [...l, k.id]);
  };
  const save = async () => {
    if (!(await run(() => api("POST", "/api/files/tag", { ids: docs.map((d) => d.id), keywordIds, themeIds })))) return;
    say(`${count(docs.length, "fichier complété", "fichiers complétés")}.`);
    done();
    close();
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Ajouter des mots-clés</DialogTitle>
          <DialogDescription>À {count(docs.length, "fichier")}. Ceux qu'ils ont déjà sont gardés.</DialogDescription>
        </DialogHeader>
        <Field label="Mots-clés">
          {(id) => (
            <MultiSelect
              id={id}
              chips
              items={keywordChoices(lib)}
              value={keywordIds}
              onChange={setKeywords}
              placeholder="Sélectionner des mots-clés"
              words={["mot-clé", "mots-clés"]}
              onCreate={can("FILTERS_CREATE") ? create : undefined}
            />
          )}
        </Field>
        {lib.groups.length > 0 && (
          <Field label="Groupes" optional hint="Ceux des mots-clés choisis sont ajoutés automatiquement.">
            {(id) => (
              <MultiSelect
                id={id}
                chips
                items={groupChoices(lib)}
                value={themeIds}
                onChange={setGroups}
                placeholder="Sélectionner des groupes"
                words={["groupe", "groupes"]}
              />
            )}
          </Field>
        )}
        {error && <Note kind="bad">{error}</Note>}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Annuler
          </Button>
          <Button disabled={busy || !(keywordIds.length + themeIds.length)} onClick={save}>
            {busy && <Spin />}Ajouter
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function CommentDialog({ doc, close }: { doc: Doc; close: () => void }) {
  const { say } = useApp();
  const copy = () =>
    copyText(doc.commentaire ?? "")
      ? say("Le commentaire est copié.")
      : say("La copie n'est pas possible ici. Sélectionnez le texte, puis Ctrl + C.", true);
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Commentaire</DialogTitle>
          <DialogDescription className="flex min-w-0 items-center gap-1.5">
            <FileText className="size-3.5 shrink-0" />
            <span className="truncate">{doc.name}</span>
          </DialogDescription>
        </DialogHeader>
        <p className="max-h-[50vh] overflow-y-auto rounded-lg border border-blue-200 bg-blue-50 p-4 leading-relaxed break-words whitespace-pre-wrap">
          {doc.commentaire}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={copy}>
            <Copy />
            Copier le texte
          </Button>
          <Button onClick={close}>Fermer</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
