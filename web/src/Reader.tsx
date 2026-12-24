// A file on the whole window, its information beside it; editing and printing.

import { ArrowLeft, Check, ChevronLeft, ChevronRight, Download, Edit, ExternalLink, Printer, Trash2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { splitExt } from "../../shared/cote.ts";
import { api, bytes, count, type Doc, longDate } from "./api.ts";
import { useFileActions } from "./FilesTable.tsx";
import { docTitle, FileIcon, Highlight } from "./files.tsx";
import { FolderField, GroupsField, KeywordsField, type Library, useFiling } from "./pickers.tsx";
import { dialogOpen, Field, Note, Spin, useApp, useUnsaved, useWork } from "./shared.tsx";
import { kindOf, Viewer } from "./Viewer.tsx";

export const isPrintable = (d: Pick<Doc, "name">) => ["pdf", "image", "text"].includes(kindOf(d.name));

/** Which file is open. The "back" button of the browser or of the mouse closes it. */
export function useReader(first = "") {
  const { unsaved, leave } = useApp();
  const [id, setId] = useState(first);
  const [last, setLast] = useState(first);
  const [editing, setEditing] = useState(false);
  useEffect(() => {
    const back = async () => {
      if (history.state?.reader) return;
      if (unsaved.current) {
        history.pushState({ reader: true }, "");
        if (!(await leave())) return;
        return history.back();
      }
      setEditing(false);
      setId("");
    };
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);
  return {
    id,
    last,
    editing,
    setEditing,
    /** `edit`: straight to its information, to complete it. */
    open: (to: string, edit?: boolean) => {
      if (edit !== undefined) setEditing(edit);
      if (!history.state?.reader) history.pushState({ reader: true }, "");
      setId(to);
      setLast(to);
    },
    close: () => (history.state?.reader ? history.back() : setId("")),
  };
}

export function Reader({
  docs,
  offset = 0,
  total,
  reader,
  turn,
  lib,
  changed,
  words = [],
  hits = [],
}: {
  docs: Doc[] /** Place of the first of `docs` in the whole list. */;
  offset?: number;
  total: number;
  reader: ReturnType<typeof useReader> /** Goes on in the next or previous page of the list. */;
  turn?: (dir: 1 | -1) => void;
  lib: Library;
  changed: () => void;
  words?: string[];
  hits?: string[];
}) {
  const { can, leave, go, unsaved } = useApp();
  const act = useFileActions(changed);
  const { editing, setEditing } = reader;
  const [printing, setPrinting] = useState(false);
  // A file can leave the list while it is open (it was just filed): it stays on screen, at the same place.
  const own = useRef<Doc | null>(null);
  /** Just saved, while the list still shows the old information. */
  const edited = useRef<{ doc: Doc; list: Doc[] } | null>(null);
  const place = useRef(0);
  const page = useRef<[number, number]>([1, 1]);
  const at = docs.findIndex((d) => d.id === reader.id);
  if (at >= 0) {
    own.current = edited.current?.list === docs && edited.current.doc.id === reader.id ? edited.current.doc : docs[at];
    place.current = at;
  }
  const doc = own.current?.id === reader.id ? own.current : null;
  const next: Doc | 1 | undefined =
    docs[at >= 0 ? at + 1 : place.current] ?? (turn && offset + docs.length < total ? 1 : undefined);
  const prev: Doc | -1 | undefined = docs[(at >= 0 ? at : place.current) - 1] ?? (turn && offset > 0 ? -1 : undefined);

  useEffect(() => {
    if (!reader.id) return;
    document.documentElement.classList.add("reading");
    return () => document.documentElement.classList.remove("reading");
  }, [!reader.id]);
  useEffect(() => {
    if (!reader.id) return;
    page.current = [1, 1];
    const t = setTimeout(() => api("POST", `/api/files/${reader.id}/seen`).catch(() => {}), 700);
    return () => clearTimeout(t);
  }, [reader.id]);
  const visit = async (d: Doc | 1 | -1 | undefined, keepEditing = false) => {
    if (!d || !(await leave())) return;
    setEditing(keepEditing);
    if (typeof d === "number") {
      turn?.(d);
    } else {
      reader.open(d.id);
    }
  };
  const close = async () => {
    if (!(await leave())) return;
    setEditing(false);
    reader.close();
  };
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (!doc || printing || dialogOpen() || document.querySelector("[data-radix-popper-content-wrapper]")) return;
    const typing = (e.target as HTMLElement).closest?.("input, textarea, select");
    if (e.key === "Escape") {
      if (editing) {
        leave().then((ok) => ok && setEditing(false));
      } else {
        close();
      }
    } else if (e.ctrlKey && e.key.toLowerCase() === "p") {
      e.preventDefault();
      if (isPrintable(doc) && !doc.missing) {
        setPrinting(true);
      }
    } else if (!typing && !e.altKey && !e.ctrlKey && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
      const box = document.querySelector(".view-pages");
      if (!box || box.scrollWidth <= box.clientWidth + 2) visit(e.key === "ArrowLeft" ? prev : next); // enlarged: the arrows move the page
    }
  };
  useEffect(() => {
    if (!reader.id) return;
    const down = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, [!reader.id]);
  const onPage = useCallback((n: number, of: number) => {
    page.current = [n, of];
  }, []);
  if (!reader.id || !doc) return null;

  const c = doc.cote;
  const rows: [string, React.ReactNode][] = [
    ...(c
      ? ([
          ["Numéro", c.num],
          ["Direction", c.dg],
          ["Ministère", c.min],
        ] as [string, string][])
      : []),
    ["Date", doc.date ? longDate(doc.date) : "Non définie"],
    [
      "Emplacement",
      doc.folderId && can("FOLDERS_VIEW") ? (
        <button
          key="folder"
          type="button"
          className="text-left text-blue-600 hover:underline"
          onClick={() => go("dossiers", { id: doc.folderId ?? "" })}
        >
          {doc.folderPath.join(" / ")}
        </button>
      ) : (
        doc.folderPath.join(" / ") || "Sans dossier"
      ),
    ],
    [
      "Mots-clés",
      doc.keywords.length ? (
        <span key="keywords" className="flex flex-wrap gap-1">
          {doc.keywords.map((k) => (
            <Badge key={k.id} variant="outline" className={cn(hits.includes(k.id) && "border-blue-300 bg-blue-50 text-blue-800")}>
              {k.name}
            </Badge>
          ))}
        </span>
      ) : (
        "Aucun"
      ),
    ],
    [
      "Groupes",
      doc.themes.length ? (
        <span key="groups" className="flex flex-wrap gap-1">
          {doc.themes.map((k) => (
            <Badge key={k.id} variant="secondary">
              {k.name}
            </Badge>
          ))}
        </span>
      ) : (
        "Aucun"
      ),
    ],
    [
      "Commentaire",
      doc.commentaire ? (
        <span key="comment" className="whitespace-pre-wrap">
          <Highlight text={doc.commentaire} words={words} />
        </span>
      ) : (
        "Aucun"
      ),
    ],
    [
      "Ajouté le",
      <>
        {longDate(doc.createdAt)}
        {doc.size > 0 && ` (${bytes(doc.size)})`}
      </>,
    ],
  ];
  return createPortal(
    <div className="reader fixed inset-0 z-30 flex flex-col bg-background" aria-label={docTitle(doc)} role="region">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b px-4">
        <Button variant="outline" size="sm" onClick={close} autoFocus>
          <ArrowLeft />
          Retour
        </Button>
        <FileIcon name={doc.name} className="size-7" />
        <p className="min-w-0 flex-1 truncate font-medium" title={doc.name}>
          {doc.name}
        </p>
        {total > 1 && (
          <nav className="flex shrink-0 items-center gap-2" aria-label="Autres fichiers">
            <Button variant="outline" size="sm" onClick={() => visit(prev)} disabled={!prev}>
              <ChevronLeft />
              Précédent
            </Button>
            <span className="text-muted-foreground tabular-nums" data-place>
              {(offset + (at >= 0 ? at : place.current) + 1).toLocaleString("fr-FR")} sur {total.toLocaleString("fr-FR")}
            </span>
            <Button variant="outline" size="sm" onClick={() => visit(next)} disabled={!next}>
              Suivant
              <ChevronRight />
            </Button>
          </nav>
        )}
      </header>
      <div className="flex min-h-0 flex-1 max-md:flex-col">
        <Viewer key={doc.id} name={doc.name} from={`/api/files/${doc.id}/content`} missing={doc.missing} onPage={onPage} />
        <aside className="flex w-80 shrink-0 flex-col overflow-y-auto border-l max-md:max-h-[50%] max-md:w-full max-md:border-t max-md:border-l-0">
          {editing ? (
            <EditFile
              key={doc.id}
              doc={doc}
              lib={lib}
              next={!!next}
              close={async () => (await leave()) && setEditing(false)}
              saved={(d, onward) => {
                own.current = d;
                edited.current = { doc: d, list: docs };
                unsaved.current = false;
                changed();
                if (onward && next) {
                  visit(next, true);
                } else {
                  setEditing(false);
                }
              }}
            />
          ) : (
            <div className="grid gap-4 p-4">
              <h2 className="font-semibold break-words">
                <Highlight text={docTitle(doc)} words={words} />
              </h2>
              {doc.missing ? (
                <Note kind="warn" title="Le fichier est introuvable">
                  Les informations sont gardées, mais le fichier lui-même manque.
                </Note>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  {isPrintable(doc) && (
                    <Button size="sm" onClick={() => setPrinting(true)}>
                      <Printer />
                      Imprimer
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant={isPrintable(doc) ? "outline" : "default"}
                    onClick={() => act.openOutside(doc)}
                    title="Ouvrir dans une autre fenêtre"
                  >
                    <ExternalLink />
                    Ouvrir
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => act.save([doc])}>
                    <Download />
                    Télécharger
                  </Button>
                  {can("FILES_UPDATE") && (
                    <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                      <Edit />
                      Modifier
                    </Button>
                  )}
                </div>
              )}
              {doc.missing && can("FILES_UPDATE") && (
                <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
                  <Edit />
                  Modifier
                </Button>
              )}
              <dl className="grid gap-2.5">
                {rows.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-[5.8rem_minmax(0,1fr)] gap-2">
                    <dt className="text-muted-foreground">{k}</dt>
                    <dd className="break-words">{v}</dd>
                  </div>
                ))}
              </dl>
              {can("FILES_DELETE") && (
                <Button
                  size="sm"
                  variant="ghost"
                  className="justify-self-start text-destructive hover:text-destructive"
                  onClick={() =>
                    act.remove([doc], () =>
                      (next ?? prev)
                        ? typeof (next ?? prev) === "number"
                          ? reader.close()
                          : reader.open(((next ?? prev) as Doc).id)
                        : reader.close(),
                    )
                  }
                >
                  <Trash2 />
                  Supprimer
                </Button>
              )}
            </div>
          )}
        </aside>
      </div>
      {printing && <PrintDialog doc={doc} page={page.current} close={() => setPrinting(false)} />}
    </div>,
    document.body,
  );
}

/* ---------- Editing ---------- */
type EditProps = {
  doc: Doc;
  lib: Library;
  next?: boolean;
  close: () => void;
  saved: (doc: Doc, onward: boolean) => void;
  wide?: boolean;
};
function EditFile({ doc, lib, next, close, saved, wide }: EditProps) {
  const { say } = useApp();
  const [base, ext] = splitExt(doc.name);
  const [first] = useState({
    name: base,
    objet: doc.objet ?? "",
    date: doc.date ?? "",
    commentaire: doc.commentaire ?? "",
    folderId: doc.folderId ?? "",
  });
  const [f, setF] = useState(first);
  const filing = useFiling(lib, { keywordIds: doc.keywords.map((k) => k.id), themeIds: doc.themes.map((t) => t.id) });
  const { busy, error, run } = useWork();
  useUnsaved(!busy && (JSON.stringify(f) !== JSON.stringify(first) || filing.touched));
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async (onward: boolean) => {
    let d: Doc | undefined;
    await run(async () => {
      d = await api<Doc>("PUT", `/api/files/${doc.id}`, {
        ...f,
        name: f.name.trim() + ext,
        folderId: f.folderId || null,
        date: f.date || null,
        keywordIds: filing.keywordIds,
        themeIds: filing.themeIds,
      });
    });
    if (!d) return;
    say(onward ? "Enregistré. Voici le fichier suivant." : "Les modifications sont enregistrées.");
    saved(d, onward);
  };
  return (
    <form
      className="edit flex min-h-0 flex-1 flex-col"
      onSubmit={(e) => {
        e.preventDefault();
        save(false);
      }}
    >
      <div className={cn("grid content-start gap-3.5", wide ? "min-h-0 flex-1 overflow-y-auto px-6 pt-1 pb-4" : "p-4")}>
        {!wide && (
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Modifier</h2>
            <Button type="button" size="sm" variant="ghost" className="-my-1 -mr-2" onClick={close}>
              Annuler
            </Button>
          </div>
        )}
        <Field label="Nom du fichier">
          {(id) => (
            <div className="flex items-center gap-2">
              <Input id={id} value={f.name} onChange={set("name")} required maxLength={200} />
              {ext && (
                <Badge variant="outline" className="font-mono">
                  {ext}
                </Badge>
              )}
            </div>
          )}
        </Field>
        <Field label="Objet" optional>
          {(id) => (
            <Input
              id={id}
              autoFocus
              value={f.objet}
              onChange={set("objet")}
              maxLength={300}
              placeholder="De quoi parle ce fichier ?"
            />
          )}
        </Field>
        <div className={cn("grid gap-3.5", wide && "grid-cols-2")}>
          <Field label="Date du document" optional>
            {(id) => <Input id={id} type="date" value={f.date} onChange={set("date")} />}
          </Field>
          <FolderField lib={lib} value={f.folderId} onChange={(folderId) => setF({ ...f, folderId })} />
        </div>
        <KeywordsField lib={lib} filing={filing} text={`${f.objet} ${f.commentaire}`} />
        <GroupsField lib={lib} filing={filing} />
        <Field label="Commentaire" optional>
          {(id) => <Textarea id={id} rows={3} value={f.commentaire} onChange={set("commentaire")} />}
        </Field>
      </div>
      <div
        className={cn(
          "flex shrink-0 flex-wrap gap-2 border-t bg-background",
          wide ? "justify-end px-6 py-3.5" : "sticky bottom-0 mt-auto p-3",
        )}
      >
        {error && (
          <Note kind="bad" className="w-full">
            {error}
          </Note>
        )}
        {wide && (
          <Button type="button" variant="outline" onClick={close}>
            Annuler
          </Button>
        )}
        <Button type="submit" size={wide ? "default" : "sm"} disabled={busy}>
          {busy ? <Spin /> : <Check />}Enregistrer
        </Button>
        {next && (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            disabled={busy}
            title="Enregistrer, puis modifier le fichier suivant"
            onClick={() => save(true)}
          >
            Enregistrer et suivant
          </Button>
        )}
      </div>
    </form>
  );
}

export function EditDialog({ doc, lib, close, changed }: { doc: Doc; lib: Library; close: () => void; changed: () => void }) {
  const { leave, unsaved } = useApp();
  const quit = async () => (await leave()) && close();
  return (
    <Dialog open onOpenChange={quit}>
      <DialogContent className="flex max-h-[90vh] flex-col gap-3 p-0 sm:max-w-2xl" onOpenAutoFocus={(e) => e.preventDefault()}>
        <DialogHeader className="px-6 pt-5">
          <DialogTitle>Modifier le fichier</DialogTitle>
          <DialogDescription>Le nom, l'emplacement, les mots-clés et les groupes.</DialogDescription>
        </DialogHeader>
        <EditFile
          wide
          doc={doc}
          lib={lib}
          close={quit}
          saved={() => {
            unsaved.current = false;
            changed();
            return close();
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Printing ---------- */
/** Which pages? Then the usual print window of the computer. `page`: the one on screen, and how many there are. */
export function PrintDialog({ doc, page: given, close }: { doc: Doc; page?: [number, number]; close: () => void }) {
  const { say } = useApp();
  const pdf = kindOf(doc.name) === "pdf";
  const src = `/api/files/${doc.id}/content`;
  const [of, setOf] = useState(given && given[1] > 0 ? given[1] : pdf ? 0 : 1);
  const page = given?.[0] ?? 1;
  const [what, setWhat] = useState("all");
  const [range, setRange] = useState({ from: String(page), to: String(of || 1) });
  const [work, setWork] = useState<{ n: number; of: number } | null>(null);
  const stop = useRef(false);
  const from = Number(range.from);
  const to = Number(range.to);
  const wrong = what === "some" && !(from >= 1 && to >= from && to <= of);
  const start = async () => {
    setWork({ n: 0, of: 1 });
    const pages =
      !pdf || what === "all" ? null : what === "this" ? [page] : Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const { printDocument } = await import("./print.ts");
    const problem = await printDocument(
      doc.name,
      src,
      pages,
      (n, all) => setWork({ n, of: all }),
      () => stop.current,
    );
    if (problem) say(problem, true);
    close();
  };
  // From the table, the number of pages is not known yet.
  useEffect(() => {
    if (of) return;
    let live = true;
    let task: { destroy(): void } | undefined;
    (async () => {
      const { openPdf } = await import("./pdf.ts");
      const t = openPdf(src);
      task = t;
      const n = (await t.promise).numPages;
      if (live) {
        setOf(n);
        setRange({ from: "1", to: String(n) });
      }
    })().catch(() => {
      if (!live) return;
      say("Ce fichier ne peut pas être imprimé d'ici. Ouvrez-le, puis imprimez-le depuis son programme.", true);
      close();
    });
    return () => {
      live = false;
      task?.destroy();
    };
  }, []);
  // One page: nothing to choose.
  useEffect(() => {
    if (of === 1) start();
  }, [of]);
  const cancel = () => {
    stop.current = true;
    close();
  };
  const choices = [
    ["all", `Tout le document (${count(of, "page")})`],
    ...(given ? [["this", `Seulement la page affichée (page ${page})`]] : []),
    ["some", "Quelques pages"],
  ];
  return (
    <Dialog open onOpenChange={cancel}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Imprimer</DialogTitle>
          <DialogDescription className="truncate">{doc.name}</DialogDescription>
        </DialogHeader>
        {work || of < 2 ? (
          <>
            <p>{work && work.of > 1 ? `Préparation de la page ${work.n + 1} sur ${work.of}…` : "Préparation…"}</p>
            <Progress value={work ? (work.n / work.of) * 100 : 0} />
            <DialogFooter>
              <Button variant="outline" onClick={cancel}>
                Annuler
              </Button>
            </DialogFooter>
          </>
        ) : (
          <form
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!wrong) {
                start();
              }
            }}
          >
            <RadioGroup value={what} onValueChange={setWhat}>
              {choices.map(([k, l]) => (
                <Label key={k} className="cursor-pointer py-0.5 font-normal">
                  <RadioGroupItem value={k} />
                  {l}
                </Label>
              ))}
            </RadioGroup>
            {what === "some" && (
              <div className="flex items-center gap-2">
                De la page{" "}
                <Input
                  inputMode="numeric"
                  autoFocus
                  aria-label="Première page"
                  className="w-16"
                  value={range.from}
                  onChange={(e) => setRange({ ...range, from: e.target.value.replace(/\D/g, "") })}
                />
                à la page{" "}
                <Input
                  inputMode="numeric"
                  aria-label="Dernière page"
                  className="w-16"
                  aria-invalid={wrong}
                  value={range.to}
                  onChange={(e) => setRange({ ...range, to: e.target.value.replace(/\D/g, "") })}
                />
              </div>
            )}
            <DialogFooter>
              <Button type="button" variant="outline" onClick={cancel}>
                Annuler
              </Button>
              <Button type="submit" disabled={wrong}>
                <Printer />
                Imprimer
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
