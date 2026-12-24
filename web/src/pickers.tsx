// Choosing a folder, keywords, groups or dates: the selectors of CNL Drive, fed with data already loaded.

import { fr } from "date-fns/locale";
import {
  Calendar as CalendarIcon,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  Folder,
  FolderPlus,
  Home,
  type LucideIcon,
  Plus,
  X,
} from "lucide-react";
import { type ReactNode, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { api, count, flatten, type Keyword, localDay, type Node, plain, type TreeRow, useLoad } from "./api.ts";
import { Field, Note, Spin, shortDate, useApp, useFilesChanged, useWork } from "./shared.tsx";

export function useLibrary() {
  const { can } = useApp();
  const folders = useLoad<Node[]>("/api/folders");
  const groups = useLoad<Node[]>(can("FILTERS_VIEW") ? "/api/themes" : null);
  const keywords = useLoad<Keyword[]>(can("FILTERS_VIEW") ? "/api/keywords" : null);
  useFilesChanged(() => {
    folders.reload();
    keywords.reload();
    return groups.reload();
  });
  return useMemo(
    () => ({
      folders: flatten(folders.data ?? []),
      groups: flatten(groups.data ?? []),
      keywords: keywords.data ?? [],
      ready: !!folders.data && (!can("FILTERS_VIEW") || (!!groups.data && !!keywords.data)),
      reload: () => {
        folders.reload();
        groups.reload();
        return keywords.reload();
      },
    }),
    [folders.data, groups.data, keywords.data],
  );
}
export type Library = ReturnType<typeof useLibrary>;

/* ---------- Folder tree ---------- */
export function TreeSelector({
  rows,
  value,
  onChange,
  placeholder,
  root,
  icon: Icon = Folder,
  exclude,
  id,
  className,
}: {
  rows: TreeRow[];
  value: string;
  onChange: (id: string) => void;
  placeholder: string /** Name of the empty choice. */;
  root: string;
  icon?: LucideIcon;
  exclude?: string;
  id?: string;
  className?: string;
}) {
  const chosen = rows.find((r) => r.id === value);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const parents = useMemo(() => new Map(rows.map((r) => [r.id, r.parentId])), [rows]);
  // A small tree is shown entirely; in a large one, the branch of the current choice is open.
  const start = () => {
    const s = new Set<string>(rows.length <= 14 ? rows.map((r) => r.id) : []);
    for (let p = parents.get(value); p; p = parents.get(p)) s.add(p);
    setOpen(s);
  };
  const shown = rows.filter((r) => {
    if (r.id === exclude) return false;
    for (let p = r.parentId; p; p = parents.get(p) ?? null) if (p === exclude || !open.has(p)) return false;
    return true;
  });
  const flip = (k: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) {
        n.delete(k);
      } else {
        n.add(k);
      }
      return n;
    });
  return (
    <DropdownMenu onOpenChange={(o) => o && start()}>
      <DropdownMenuTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          className={cn("w-full min-w-0 justify-between px-3 font-normal", className)}
          title={chosen?.path.join(" / ")}
        >
          <span className="flex min-w-0 items-center gap-2">
            {chosen ? (
              <>
                <Icon className="text-blue-600" />
                <span className="truncate">{chosen.path.join(" / ")}</span>
              </>
            ) : (
              <>
                <Home className="text-muted-foreground" />
                <span className="truncate text-muted-foreground">{placeholder}</span>
              </>
            )}
          </span>
          <ChevronDown className="opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 w-80 overflow-y-auto">
        <DropdownMenuItem onSelect={() => onChange("")}>
          <Home />
          {root}
          {!value && <Check className="ml-auto" />}
        </DropdownMenuItem>
        {rows.length > 0 && <DropdownMenuSeparator />}
        {shown.map((r) => (
          <DropdownMenuItem key={r.id} onSelect={() => onChange(r.id)} style={{ paddingLeft: `${r.depth + 0.25}rem` }}>
            {r.children > 0 ? (
              <button
                type="button"
                className="-m-1 rounded p-1"
                aria-label={open.has(r.id) ? `Replier ${r.name}` : `Déplier ${r.name}`}
                onPointerUp={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  flip(r.id);
                }}
              >
                {open.has(r.id) ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              </button>
            ) : (
              <span className="w-3.5" />
            )}
            <Icon className="text-blue-600" />
            <span className="min-w-0 flex-1 truncate" title={r.path.join(" / ")}>
              {r.name}
            </span>
            {value === r.id ? (
              <Check />
            ) : (
              <Badge variant="outline" title={count(r.files, "fichier")}>
                {r.files}
              </Badge>
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Creating, renaming or moving a folder or a group. */
export function TreeDialog({
  kind,
  rows,
  node,
  parent = "",
  close,
  saved,
}: {
  kind: "folders" | "themes";
  rows: TreeRow[];
  node?: TreeRow;
  parent?: string;
  close: () => void;
  saved: (id: string) => void;
}) {
  const { say } = useApp();
  const folder = kind === "folders";
  const what = folder ? "dossier" : "groupe";
  const [name, setName] = useState(node?.name ?? "");
  const [parentId, setParent] = useState(node ? (node.parentId ?? "") : parent);
  const { busy, error, run } = useWork();
  const save = async () => {
    let id = node?.id ?? "";
    const body = { name, parentId: parentId || null };
    const done = await run(async () => {
      if (node) await api("PUT", `/api/${kind}/${id}`, body);
      else id = (await api("POST", `/api/${kind}`, body)).id;
    });
    if (!done) return;
    say(node ? `Le ${what} est modifié.` : `Le ${what} « ${name.trim()} » est créé.`);
    saved(id);
    close();
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{node ? `Modifier le ${what}` : `Nouveau ${what}`}</DialogTitle>
          <DialogDescription>
            {node
              ? "Changez son nom ou son emplacement."
              : folder
                ? "Les dossiers servent à ranger les fichiers."
                : "Les groupes rassemblent les mots-clés."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            e.stopPropagation();
            save();
          }}
        >
          <Field label="Nom">
            {(id) => <Input id={id} autoFocus value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <Field label="Emplacement">
            {(id) => (
              <TreeSelector
                id={id}
                rows={rows}
                value={parentId}
                onChange={setParent}
                placeholder="Premier niveau"
                root="Premier niveau"
                exclude={node?.id}
                icon={folder ? Folder : undefined}
              />
            )}
          </Field>
          {error && <Note kind="bad">{error}</Note>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spin />}
              {node ? "Enregistrer" : "Créer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** The folder of a file, with "new folder" right beside. */
export function FolderField({
  lib,
  value,
  onChange,
  placeholder = "Sans dossier",
}: {
  lib: Library;
  value: string;
  onChange: (id: string) => void;
  placeholder?: string;
}) {
  const { can } = useApp();
  const [creating, setCreating] = useState(false);
  return (
    <Field label="Emplacement">
      {(id) => (
        <div className="flex gap-2">
          <TreeSelector
            id={id}
            rows={lib.folders}
            value={value}
            onChange={onChange}
            placeholder={placeholder}
            root="Sans dossier"
            className="flex-1"
          />
          {can("FOLDERS_CREATE") && (
            <Button
              type="button"
              variant="outline"
              size="icon"
              title="Nouveau dossier"
              aria-label="Nouveau dossier"
              onClick={() => setCreating(true)}
            >
              <FolderPlus />
            </Button>
          )}
          {creating && (
            <TreeDialog
              kind="folders"
              rows={lib.folders}
              parent={value}
              close={() => setCreating(false)}
              saved={(x) => {
                lib.reload();
                return onChange(x);
              }}
            />
          )}
        </div>
      )}
    </Field>
  );
}

/* ---------- Several choices in a list with a search ---------- */
export type Choice = { id: string; label: string; hint?: ReactNode; search?: string };
export const groupChoices = (lib: Library): Choice[] =>
  lib.groups.map((g) => ({ id: g.id, label: g.path.join(" / "), hint: g.files }));
export const keywordChoices = (lib: Library): Choice[] => lib.keywords.map((k) => ({ id: k.id, label: k.name, hint: k.files }));
const flip = (l: string[], id: string) => (l.includes(id) ? l.filter((x) => x !== id) : [...l, id]);

export function MultiSelect({
  items,
  value,
  onChange,
  placeholder,
  words,
  icon: Icon,
  onCreate,
  chips,
  id,
  className,
}: {
  items: Choice[];
  value: string[];
  onChange: (ids: string[]) => void;
  placeholder: string /** "mot-clé", "mots-clés" */;
  words: [string, string];
  icon?: LucideIcon;
  onCreate?: (name: string) => Promise<void> /** Shows the choices below, each with its cross. */;
  chips?: boolean;
  id?: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const { busy, error, run } = useWork();
  const chosen = items.filter((i) => value.includes(i.id));
  const typed = q.trim();
  const fresh = onCreate && typed && !items.some((i) => plain(i.label) === plain(typed));
  return (
    <div className={cn("grid min-w-0 gap-1.5", className)}>
      <Popover
        open={open}
        onOpenChange={(o) => {
          setOpen(o);
          setQ("");
        }}
        modal
      >
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            role="combobox"
            aria-expanded={open}
            className="w-full min-w-0 justify-between px-3 font-normal"
            title={chosen.map((c) => c.label).join(", ") || undefined}
          >
            <span className={cn("flex min-w-0 items-center gap-2", !chosen.length && "text-muted-foreground")}>
              {Icon && <Icon className="text-muted-foreground" />}
              <span className="truncate">
                {!chosen.length ? placeholder : chosen.length === 1 ? chosen[0].label : `${chosen.length} ${words[1]}`}
              </span>
            </span>
            <ChevronsUpDown className="opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-72 p-0">
          <Command filter={(_v, s, keys) => (plain(keys?.join(" ") ?? "").includes(plain(s.trim())) ? 1 : 0)}>
            <CommandInput placeholder={`Rechercher un ${words[0]}…`} value={q} onValueChange={setQ} />
            <CommandList className="max-h-60">
              {!fresh && <CommandEmpty>Aucun {words[0]} trouvé.</CommandEmpty>}
              <CommandGroup>
                {items.map((i) => (
                  <CommandItem
                    key={i.id}
                    value={i.id}
                    keywords={[i.search ?? i.label]}
                    onSelect={() => onChange(flip(value, i.id))}
                  >
                    <Check className={value.includes(i.id) ? "text-primary" : "opacity-0"} />
                    <span className="min-w-0 flex-1 truncate" title={i.label}>
                      {i.label}
                    </span>
                    {i.hint !== undefined && <span className="text-xs text-muted-foreground">{i.hint}</span>}
                  </CommandItem>
                ))}
                {fresh && (
                  <CommandItem
                    value="+"
                    keywords={[typed]}
                    disabled={busy}
                    onSelect={() => run(() => onCreate(typed)).then((ok) => ok && setQ(""))}
                  >
                    <Plus />
                    Créer « {typed} »
                  </CommandItem>
                )}
              </CommandGroup>
            </CommandList>
            {error && <p className="border-t p-2 text-xs text-destructive">{error}</p>}
            {value.length > 0 && (
              <div className="border-t p-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start text-destructive hover:text-destructive"
                  onClick={() => onChange([])}
                >
                  <X />
                  Tout retirer
                </Button>
              </div>
            )}
          </Command>
        </PopoverContent>
      </Popover>
      {chips && chosen.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {chosen.map((c) => (
            <Chip key={c.id} remove={() => onChange(flip(value, c.id))} label={c.label}>
              {c.label}
            </Chip>
          ))}
        </div>
      )}
    </div>
  );
}

export const Chip = ({
  children,
  label,
  remove,
  className,
}: {
  children: ReactNode;
  label: string;
  remove: () => void;
  className?: string;
}) => (
  <Badge variant="secondary" className={cn("max-w-64 pr-0.5", className)}>
    <span className="flex min-w-0 items-center gap-1 truncate [&>svg]:size-3 [&>svg]:shrink-0">{children}</span>
    <button type="button" onClick={remove} aria-label={`Retirer ${label}`} className="rounded p-0.5 hover:bg-black/10">
      <X className="size-3" />
    </button>
  </Badge>
);

/* ---------- Dates ---------- */
const day = (iso: string) => (iso ? new Date(`${iso}T12:00:00`) : undefined);
export function DateRange({
  from,
  to,
  onChange,
  years,
  className,
}: {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
  years: string[];
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState<Date>(new Date());
  const year =
    from && to && from.slice(0, 4) === to.slice(0, 4) && from.endsWith("-01-01") && to.endsWith("-12-31") ? from.slice(0, 4) : "";
  const label = year
    ? `Année ${year}`
    : from && to
      ? from === to
        ? shortDate(from)
        : `${shortDate(from)} – ${shortDate(to)}`
      : from
        ? `Depuis le ${shortDate(from)}`
        : to
          ? `Jusqu'au ${shortDate(to)}`
          : "";
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setMonth(day(from || to) ?? new Date());
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button
          type="button"
          variant="outline"
          aria-label="Filtrer par date"
          className={cn("w-full min-w-0 justify-start px-3 font-normal", !label && "text-muted-foreground", className)}
        >
          <CalendarIcon className="text-muted-foreground" />
          <span className="truncate">{label || "Toutes les dates"}</span>
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto space-y-3 p-3">
        {years.length > 0 && (
          <div className="flex max-w-64 flex-wrap gap-1">
            {years.slice(0, 8).map((y) => (
              <Button
                key={y}
                type="button"
                size="sm"
                variant={y === year ? "default" : "outline"}
                className="h-7 px-2"
                onClick={() => {
                  onChange(`${y}-01-01`, `${y}-12-31`);
                  setOpen(false);
                }}
              >
                {y}
              </Button>
            ))}
          </div>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Field label="Du">
            {(id) => (
              <Input id={id} type="date" value={from} max={to || undefined} onChange={(e) => onChange(e.target.value, to)} />
            )}
          </Field>
          <Field label="Au">
            {(id) => (
              <Input id={id} type="date" value={to} min={from || undefined} onChange={(e) => onChange(from, e.target.value)} />
            )}
          </Field>
        </div>
        <Calendar
          mode="range"
          locale={fr}
          month={month}
          onMonthChange={setMonth}
          selected={{ from: day(from), to: day(to) }}
          onSelect={(r) => onChange(r?.from ? localDay(r.from) : "", r?.to ? localDay(r.to) : "")}
          className="p-0"
        />
        <div className="flex justify-between border-t pt-2">
          <Button type="button" variant="ghost" size="sm" disabled={!from && !to} onClick={() => onChange("", "")}>
            Effacer
          </Button>
          <Button type="button" size="sm" onClick={() => setOpen(false)}>
            Terminé
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/* ---------- Keywords and groups of a file ---------- */
/** The groups of the chosen keywords are added by themselves; people can still add or remove one. */
export function useFiling(lib: Library, first?: { keywordIds: string[]; themeIds: string[] }) {
  const [keywordIds, setKeywords] = useState(first?.keywordIds ?? []);
  const auto = (kw: string[]) => new Set(lib.keywords.filter((k) => kw.includes(k.id)).flatMap((k) => k.themeIds));
  const [manual, setManual] = useState<Record<string, boolean>>(() => {
    const a = auto(first?.keywordIds ?? []);
    const m: Record<string, boolean> = {};
    for (const t of first?.themeIds ?? []) if (!a.has(t)) m[t] = true;
    if (first) for (const t of a) if (!first.themeIds.includes(t)) m[t] = false;
    return m;
  });
  const [touched, setTouched] = useState(false);
  const groups = auto(keywordIds);
  for (const [t, on] of Object.entries(manual)) {
    if (on) {
      groups.add(t);
    } else {
      groups.delete(t);
    }
  }
  const themeIds = lib.groups.filter((g) => groups.has(g.id)).map((g) => g.id);
  return {
    /** True once the person has changed something. */
    touched,
    keywordIds,
    themeIds,
    setKeywords: (ids: string[]) => {
      setTouched(true);
      return setKeywords(ids);
    },
    setGroups: (ids: string[]) => {
      setTouched(true);
      const a = auto(keywordIds);
      setManual(
        Object.fromEntries(lib.groups.filter((g) => ids.includes(g.id) !== a.has(g.id)).map((g) => [g.id, ids.includes(g.id)])),
      );
    },
  };
}

/** Keywords whose words are all in the text: "Mainlevée d'hypothèque…" → Mainlevée, Hypothèque. */
function proposed(lib: Library, text: string, already: string[]): Keyword[] {
  const t = plain(text);
  const inside = (name: string) => {
    const words = plain(name)
      .split(/[^a-z0-9]+/)
      .filter((w) => w.length > 3)
      .map((w) => w.replace(/[sx]$/, ""));
    return words.length > 0 && words.every((w) => t.includes(w));
  };
  return t.trim() ? lib.keywords.filter((k) => !already.includes(k.id) && inside(k.name)).slice(0, 6) : [];
}

type Filing = { lib: Library; filing: ReturnType<typeof useFiling> };
export const GroupsField = ({ lib, filing }: Filing) =>
  lib.groups.length > 0 && (
    <Field label="Groupes" optional hint="Ceux des mots-clés choisis sont ajoutés automatiquement.">
      {(id) => (
        <MultiSelect
          id={id}
          chips
          items={groupChoices(lib)}
          value={filing.themeIds}
          onChange={filing.setGroups}
          placeholder="Sélectionner des groupes"
          words={["groupe", "groupes"]}
        />
      )}
    </Field>
  );

/** `text`: what is already written about the file, to propose keywords. */
export function KeywordsField({ lib, filing, text = "" }: Filing & { text?: string }) {
  const { can } = useApp();
  const ideas = proposed(lib, text, filing.keywordIds);
  const create = async (name: string) => {
    const k = await api("POST", "/api/keywords", { name, themeIds: [] });
    lib.reload();
    filing.setKeywords([...filing.keywordIds, k.id]);
  };
  return (
    <Field label="Mots-clés" optional>
      {(id) => (
        <>
          <MultiSelect
            id={id}
            chips
            items={keywordChoices(lib)}
            value={filing.keywordIds}
            onChange={filing.setKeywords}
            placeholder="Sélectionner des mots-clés"
            words={["mot-clé", "mots-clés"]}
            onCreate={can("FILTERS_CREATE") ? create : undefined}
          />
          {ideas.length > 0 && (
            <div className="flex flex-wrap items-center gap-1 text-xs text-muted-foreground" data-ideas>
              Proposés :{" "}
              {ideas.map((k) => (
                <Button
                  key={k.id}
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-6 gap-1 border-dashed px-2 text-xs"
                  onClick={() => filing.setKeywords([...filing.keywordIds, k.id])}
                >
                  <Plus className="size-3" />
                  {k.name}
                </Button>
              ))}
            </div>
          )}
        </>
      )}
    </Field>
  );
}
