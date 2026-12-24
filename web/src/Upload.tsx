// Adding files: one window, several files at once, the preview beside the form.

import { CheckCircle2, ChevronRight, Plus, Upload as UploadIcon, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { BAD_NAME_CHARS, type Cote, coteDate, joinCote, parseCote, splitExt } from "../../shared/cote.ts";
import { api, bytes, count, type Doc, localDay, upload, useLoad, why } from "./api.ts";
import { FileIcon } from "./files.tsx";
import { FolderField, GroupsField, KeywordsField, useFiling, useLibrary } from "./pickers.tsx";
import { Field, filesChanged, Note, useApp, useUnsaved } from "./shared.tsx";
import { Viewer } from "./Viewer.tsx";

type Item = {
  key: number;
  file: File;
  ext: string;
  free: boolean;
  num: string;
  date: string;
  dg: string;
  min: string;
  name: string;
  objet: string;
};
type Saved = Doc & { twin?: Doc | null };
type Check = { same: Doc | null; number: Doc | null };
let nextKey = 1;

/** A name that follows the codification is split into its parts; any other name is kept as it is. */
function newItem(file: File): Item {
  const [base, ext] = splitExt(file.name);
  const c = parseCote(file.name);
  return {
    key: nextKey++,
    file,
    ext,
    free: !c,
    num: c?.num ?? "",
    date: c ? coteDate(c) : "",
    dg: c?.dg ?? "",
    min: c?.min ?? "",
    name: base,
    objet: "",
  };
}
const code = (s: string) =>
  s
    .replace(/[.\\/:*?"<>|]/g, "")
    .replace(/\s+/g, " ")
    .trimStart()
    .toUpperCase();
const coteOf = (i: Item): Cote => {
  const [y = "", m = "", d = ""] = i.date.split("-");
  return { num: i.num.trim(), d, m, y, dg: i.dg.trim(), min: i.min.trim() };
};
const fullName = (i: Item) => (i.free ? i.name.trim() : joinCote(coteOf(i))) + i.ext;
const missing = (i: Item): string[] =>
  i.free
    ? i.name.trim()
      ? BAD_NAME_CHARS.test(i.name)
        ? ['un nom sans les caractères \\ / : * ? " < > |']
        : []
      : ["le nom"]
    : [
        !i.num.trim() && "le numéro",
        !i.date && "la date",
        !i.dg.trim() && "la direction",
        !i.min.trim() && "le ministère",
      ].filter((x): x is string => !!x);
const lacking = (i: Item) =>
  `Il manque ${missing(i)
    .join(", ")
    .replace(/, ([^,]*)$/, " et $1")}.`;

const LAST = "dernier-dossier";
const lastFolder = () => {
  try {
    return localStorage.getItem(LAST) ?? "";
  } catch {
    return "";
  }
};

/** `folder`: where the person was. Otherwise the folder used last time, since files often arrive in series. */
export function UploadDialog({ folder, files, close }: { folder?: string; files?: File[]; close: () => void }) {
  const { state, say, leave, unsaved, go } = useApp();
  const lib = useLibrary();
  const filing = useFiling(lib);
  const codes = useLoad<{ dg: string[]; min: string[] }>("/api/files/codes").data ?? { dg: [], min: [] };
  const [items, setItems] = useState<Item[]>(() => (files ?? []).map(newItem));
  const [checks, setChecks] = useState<Record<number, Check>>({});
  const [chosen, setFolder] = useState(folder ?? lastFolder());
  const folderId = lib.folders.some((f) => f.id === chosen) ? chosen : ""; // it may have been deleted since
  const again = folder === undefined && !!folderId && folderId === lastFolder();
  const [more, setMore] = useState(false);
  const [comment, setComment] = useState("");
  const [sending, setSending] = useState<{ n: number; ratio: number } | null>(null);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState<Saved[]>([]);
  const [current, setCurrent] = useState(0);
  const [done, setDone] = useState(false);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const add = (list: FileList | null) => {
    const fresh = [...(list ?? [])].map(newItem); // read now: the browser empties this list right after
    setItems((l) => [...l, ...fresh]);
    if (fresh.length && !items.length) setCurrent(fresh[0].key);
  };
  const shown = items.find((i) => i.key === current) ?? items[0];
  useUnsaved(items.length > 0 && !sending);
  const patch = (p: Partial<Item>) => setItems((l) => l.map((i) => (i.key === shown.key ? { ...i, ...p } : i)));

  // Warn about duplicates while typing, before anything is saved.
  const names = items.map((i) => (missing(i).length ? "" : `${i.key}|${fullName(i)}`)).join("\n");
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      const out: Record<number, Check> = {};
      for (const line of names.split("\n").filter(Boolean)) {
        const cut = line.indexOf("|");
        out[+line.slice(0, cut)] = await api<Check>(
          "GET",
          `/api/files/check?name=${encodeURIComponent(line.slice(cut + 1))}`,
        ).catch(() => ({ same: null, number: null }));
      }
      if (live) setChecks(out);
    }, 250);
    return () => {
      live = false;
      return clearTimeout(t);
    };
  }, [names]);

  const twice = (i: Item) =>
    !missing(i).length &&
    items.some((o) => o.key !== i.key && !missing(o).length && fullName(o).toLowerCase() === fullName(i).toLowerCase());
  const tooBig = (i: Item) => i.file.size > state.maxUploadBytes;
  const problem = (i: Item) =>
    tooBig(i)
      ? "trop gros"
      : missing(i).length
        ? "à compléter"
        : checks[i.key]?.same
          ? "existe déjà"
          : twice(i)
            ? "nom en double"
            : "";
  const wrong = items.filter(problem);

  const save = async () => {
    setError("");
    const ok: Saved[] = [];
    for (let n = 0; n < items.length; n++) {
      const i = items[n];
      setSending({ n, ratio: 0 });
      try {
        ok.push(
          await upload(
            i.file,
            {
              name: fullName(i),
              objet: i.objet,
              date: i.date || null,
              folderId: folderId || null,
              keywordIds: filing.keywordIds,
              themeIds: filing.themeIds,
              commentaire: comment,
            },
            (ratio) => setSending({ n, ratio }),
          ),
        );
      } catch (e) {
        // What is saved stays saved; only the rest remains in the window.
        setItems((l) => l.slice(n));
        setSaved((s) => [...s, ...ok]);
        setSending(null);
        setError(
          `« ${i.file.name} » n'a pas été ajouté. ${why(e)}${ok.length ? ` (${count(ok.length, "fichier déjà ajouté", "fichiers déjà ajoutés")})` : ""}`,
        );
        if (ok.length) filesChanged();
        return;
      }
    }
    filesChanged();
    unsaved.current = false;
    try {
      localStorage.setItem(LAST, folderId);
    } catch {}
    const all = [...saved, ...ok];
    setSending(null);
    setItems([]);
    if (all.some((d) => d.twin)) {
      setSaved(all);
      return setDone(true);
    } // something to read
    say(all.length > 1 ? `${all.length} fichiers sont ajoutés.` : "Le fichier est ajouté.", false, {
      label: all.length > 1 ? "Voir les fichiers" : "Voir le fichier",
      run: () => go("fichiers", all.length > 1 ? { sort: "added" } : { q: splitExt(all[0].name)[0], ouvrir: all[0].id }),
    });
    close();
  };
  const quit = async () => !sending && (await leave()) && close();
  const pick = () => input.current?.click();

  return (
    <Dialog open onOpenChange={quit}>
      <DialogContent
        className={cn("flex max-h-[94vh] flex-col gap-0 p-0", items.length ? "h-[94vh] sm:max-w-6xl" : "sm:max-w-xl")}
        data-upload
      >
        <DialogHeader className="px-5 py-3.5">
          <DialogTitle>Ajouter des fichiers</DialogTitle>
          <DialogDescription className={cn(items.length > 0 && "sr-only")}>
            Choisissez un ou plusieurs fichiers, puis donnez leur place et leurs mots-clés.
          </DialogDescription>
        </DialogHeader>
        <input
          ref={input}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
        {done ? (
          <div className="grid gap-3 px-5 pb-5">
            <Note kind="ok" title={`${count(saved.length, "fichier est ajouté", "fichiers sont ajoutés")}`} />
            {saved
              .filter((d) => d.twin)
              .slice(0, 3)
              .map((d) => (
                <Note key={d.id} kind="warn" title="Ce fichier était déjà dans l'application">
                  <b className="break-all">{d.name}</b> a exactement le même contenu que{" "}
                  <b className="break-all">{d.twin?.name}</b> ({d.twin?.folderPath.join(" / ") || "sans dossier"}). Gardez les
                  deux, ou supprimez celui en trop.
                </Note>
              ))}
            <Button className="justify-self-end" onClick={close}>
              Fermer
            </Button>
          </div>
        ) : !items.length ? (
          // biome-ignore lint/a11y/noStaticElementInteractions: dropping files is a shortcut, the button inside does the same
          <div
            className="px-5 pb-5"
            onDragOver={(e) => {
              e.preventDefault();
              setOver(true);
            }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setOver(false);
              add(e.dataTransfer.files);
            }}
          >
            <button
              type="button"
              onClick={pick}
              className={cn(
                "w-full rounded-lg border-2 border-dashed p-8 text-center transition-colors",
                over ? "border-primary bg-primary/5" : "border-muted-foreground/25 hover:border-primary/50",
              )}
            >
              <UploadIcon className="mx-auto mb-3 size-8 text-muted-foreground" />
              <span className="block font-medium">
                {over ? "Déposez les fichiers ici…" : "Déposez des fichiers ici ou cliquez pour les choisir"}
              </span>
              <span className="text-muted-foreground">Vous pouvez en ajouter plusieurs à la fois.</span>
            </button>
          </div>
        ) : (
          <>
            {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping files is a shortcut, the button inside does the same */}
            <div
              className="grid min-h-0 flex-1 grid-cols-1 border-y md:grid-cols-[minmax(0,1fr)_27rem]"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                add(e.dataTransfer.files);
              }}
            >
              <section className="flex min-h-0 flex-col border-r" aria-label="Fichiers choisis">
                <ul className="max-h-36 shrink-0 space-y-1 overflow-y-auto border-b p-2">
                  {items.map((i) => (
                    <li
                      key={i.key}
                      className={cn(
                        "flex items-center gap-2 rounded-md pr-1 pl-2",
                        i.key === shown.key ? "bg-accent" : "hover:bg-accent/50",
                      )}
                    >
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 items-center gap-2 py-1.5 text-left"
                        onClick={() => setCurrent(i.key)}
                        aria-current={i.key === shown.key}
                      >
                        <FileIcon name={i.file.name} className="size-6" />
                        <span className="truncate" title={i.file.name}>
                          {i.file.name}
                        </span>
                        <span className="shrink-0 text-xs text-muted-foreground">{bytes(i.file.size)}</span>
                      </button>
                      {problem(i) ? (
                        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-900">
                          {problem(i)}
                        </Badge>
                      ) : (
                        <CheckCircle2 className="size-4 text-green-600" aria-label="Prêt" />
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        className="size-7 p-0"
                        aria-label={`Retirer ${i.file.name}`}
                        title="Retirer"
                        onClick={() => setItems((l) => l.filter((x) => x.key !== i.key))}
                      >
                        <X />
                      </Button>
                    </li>
                  ))}
                  <li>
                    <Button type="button" variant="ghost" size="sm" className="text-primary hover:text-primary" onClick={pick}>
                      <Plus />
                      Ajouter d'autres fichiers
                    </Button>
                  </li>
                </ul>
                <Viewer key={shown.key} name={shown.file.name} from={shown.file} />
              </section>
              <div className="grid min-h-0 content-start gap-3.5 overflow-y-auto p-4" data-form>
                <RadioGroup
                  value={shown.free ? "free" : "code"}
                  onValueChange={(v) => patch({ free: v === "free" })}
                  className="flex gap-4"
                  aria-label="Sorte de nom"
                >
                  <Label className="cursor-pointer font-normal">
                    <RadioGroupItem value="free" />
                    Nom libre
                  </Label>
                  <Label className="cursor-pointer font-normal" title="Numéro, date, direction, ministère">
                    <RadioGroupItem value="code" />
                    Codification
                  </Label>
                </RadioGroup>
                {shown.free ? (
                  <div className="grid grid-cols-[minmax(0,1fr)_9.5rem] gap-3" key={shown.key}>
                    <Field label="Nom du fichier">
                      {(id) => (
                        <div className="flex items-center gap-2">
                          <Input
                            id={id}
                            autoFocus
                            value={shown.name}
                            maxLength={200}
                            onChange={(e) => patch({ name: e.target.value })}
                          />
                          {shown.ext && (
                            <Badge variant="outline" className="font-mono">
                              {shown.ext}
                            </Badge>
                          )}
                        </div>
                      )}
                    </Field>
                    <Field label="Date" optional>
                      {(id) => <Input id={id} type="date" value={shown.date} onChange={(e) => patch({ date: e.target.value })} />}
                    </Field>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-3" key={shown.key}>
                    <Field label="N° d'enregistrement">
                      {(id) => (
                        <Input
                          id={id}
                          autoFocus
                          value={shown.num}
                          placeholder="0142"
                          onChange={(e) => patch({ num: code(e.target.value) })}
                        />
                      )}
                    </Field>
                    <Field label="Date du document">
                      {(id) => <Input id={id} type="date" value={shown.date} onChange={(e) => patch({ date: e.target.value })} />}
                    </Field>
                    <Code
                      label="Direction générale"
                      value={shown.dg}
                      known={codes.dg}
                      example="DGAJ"
                      onChange={(dg) => patch({ dg })}
                    />
                    <Code label="Ministère" value={shown.min} known={codes.min} example="MF" onChange={(min) => patch({ min })} />
                    <p className="col-span-2 text-xs text-muted-foreground">
                      Nom final :{" "}
                      <b className="font-medium break-all text-foreground" data-final>
                        {missing(shown).length ? "…" : fullName(shown)}
                      </b>
                    </p>
                  </div>
                )}
                <Status item={shown} check={checks[shown.key]} twice={twice(shown)} />
                <Field label="Objet" optional>
                  {(id) => (
                    <Input
                      id={id}
                      value={shown.objet}
                      maxLength={300}
                      placeholder="De quoi parle ce fichier ?"
                      onChange={(e) => patch({ objet: e.target.value })}
                    />
                  )}
                </Field>
                <div className="grid gap-3.5 border-t pt-3.5">
                  {items.length > 1 && (
                    <p className="text-xs font-medium text-muted-foreground">Pour les {items.length} fichiers :</p>
                  )}
                  <div className="grid gap-1">
                    <FolderField lib={lib} value={folderId} onChange={setFolder} />
                    {again && <p className="text-xs text-muted-foreground">Le même que la dernière fois.</p>}
                  </div>
                  <KeywordsField lib={lib} filing={filing} text={items.map((i) => i.objet).join(" ")} />
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="-ml-2 justify-self-start text-muted-foreground"
                    aria-expanded={more}
                    onClick={() => setMore(!more)}
                  >
                    <ChevronRight className={cn("transition-transform", more && "rotate-90")} />
                    Groupes et commentaire{!more && filing.themeIds.length > 0 && ` (${count(filing.themeIds.length, "groupe")})`}
                  </Button>
                  {more && <GroupsField lib={lib} filing={filing} />}
                  {more && (
                    <Field label="Commentaire" optional>
                      {(id) => <Textarea id={id} rows={2} value={comment} onChange={(e) => setComment(e.target.value)} />}
                    </Field>
                  )}
                </div>
              </div>
            </div>
            <footer className="flex items-center gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                {sending ? (
                  <div className="flex items-center gap-3">
                    <Progress value={((sending.n + sending.ratio) / items.length) * 100} className="max-w-xs" />
                    <span className="text-muted-foreground">
                      {sending.n + 1} sur {items.length}
                    </span>
                  </div>
                ) : error ? (
                  <p className="text-destructive" role="alert">
                    {error}
                  </p>
                ) : wrong.length ? (
                  <p className="text-muted-foreground">
                    {items.length > 1
                      ? `${count(wrong.length, "fichier")} à revoir.`
                      : problem(wrong[0]) === "à compléter"
                        ? lacking(wrong[0])
                        : tooBig(wrong[0])
                          ? `Ce fichier est trop gros (${bytes(state.maxUploadBytes)} au maximum).`
                          : "Ce nom est déjà utilisé."}
                  </p>
                ) : null}
              </div>
              <Button type="button" variant="outline" disabled={!!sending} onClick={quit}>
                Annuler
              </Button>
              <Button
                type="button"
                disabled={!!wrong.length || !!sending}
                onClick={() => save().catch((e) => say(e.message, true))}
              >
                <UploadIcon />
                Ajouter {items.length > 1 ? `${items.length} fichiers` : "le fichier"}
              </Button>
            </footer>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

function Status({ item: i, check, twice }: { item: Item; check?: Check; twice: boolean }) {
  if (missing(i).length) return null;
  if (check?.same)
    return (
      <Note kind="bad" title="Ce fichier existe déjà">
        <span className="break-all">{check.same.name}</span> ({check.same.folderPath.join(" / ") || "sans dossier"}). Changez le
        nom ou retirez-le.
      </Note>
    );
  if (twice)
    return (
      <Note kind="bad" title="Deux fichiers ont le même nom">
        Changez le nom de l'un des deux.
      </Note>
    );
  if (check?.number)
    return (
      <Note kind="warn" title={`Le n° ${i.num} est déjà utilisé cette année`}>
        <span className="break-all">{check.number.name}</span>. Vérifiez qu'il s'agit bien d'un autre document.
      </Note>
    );
  if (i.date > localDay())
    return (
      <Note kind="warn" title="Cette date n'est pas encore passée">
        Vérifiez l'année et le mois.
      </Note>
    );
  return null;
}

function Code({
  label,
  value,
  known,
  example,
  onChange,
}: {
  label: string;
  value: string;
  known: string[];
  example: string;
  onChange: (v: string) => void;
}) {
  const list = known.filter((k) => k !== value && k.startsWith(value)).slice(0, 4);
  return (
    <Field label={label}>
      {(id) => (
        <>
          <Input id={id} value={value} placeholder={example} onChange={(e) => onChange(code(e.target.value))} />
          {list.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {list.map((k) => (
                <Button
                  key={k}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 px-2 text-xs"
                  onClick={() => onChange(k)}
                >
                  {k}
                </Button>
              ))}
            </div>
          )}
        </>
      )}
    </Field>
  );
}
