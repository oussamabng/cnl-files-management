import type { ColumnDef, Row } from "@tanstack/react-table";
import { Edit, Filter, Layers, MoreHorizontal, Plus, Search, Trash2 } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api, count, type Keyword, plain, type TreeRow, why } from "../api.ts";
import { Chip, groupChoices, keywordChoices, type Library, MultiSelect, TreeDialog, useLibrary } from "../pickers.tsx";
import { Empty, Field, Note, Spin, useApp, useWork } from "../shared.tsx";
import { TreeBrowser } from "../TreeBrowser.tsx";

export function Filters({ tab = "mots-cles", group }: { tab?: string; group?: string }) {
  const { go } = useApp();
  const lib = useLibrary();
  return (
    <Tabs value={tab} onValueChange={(onglet) => go("mots-cles", { onglet })} className="gap-4">
      <TabsList>
        <TabsTrigger value="mots-cles" className="px-3">
          Mots-clés
        </TabsTrigger>
        <TabsTrigger value="groupes" className="px-3">
          Groupes de filtres
        </TabsTrigger>
      </TabsList>
      {lib.ready && (
        <TabsContent value="mots-cles" className="grid grid-cols-1 gap-3">
          <Keywords lib={lib} />
        </TabsContent>
      )}
      {lib.ready && (
        <TabsContent value="groupes" className="grid grid-cols-1 gap-4">
          <Groups lib={lib} id={group} />
        </TabsContent>
      )}
    </Tabs>
  );
}

/* ---------- Keywords ---------- */
function Keywords({ lib }: { lib: Library }) {
  const { can, go, say, ask } = useApp();
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<string[]>([]);
  const [form, setForm] = useState<Keyword | "new" | null>(null);
  const [assigning, setAssigning] = useState(false);
  const shown = useMemo(() => lib.keywords.filter((k) => plain(k.name).includes(plain(q.trim()))), [lib.keywords, q]);
  const remove = async (list: Keyword[]) => {
    const used = list.reduce((n, k) => n + k.files, 0);
    const many = list.length > 1;
    if (
      !(await ask({
        title: many ? `Supprimer ${list.length} mots-clés ?` : "Supprimer le mot-clé ?",
        text: (
          <>
            <p className="font-medium text-foreground">{list.map((k) => k.name).join(", ")}</p>
            {used > 0 && (
              <p>
                {many ? "Ils seront retirés" : "Il sera retiré"} des fichiers qui {many ? "les" : "l'"}utilisent. Les fichiers
                restent en place.
              </p>
            )}
          </>
        ),
        yes: "Supprimer",
        danger: true,
      }))
    )
      return;
    try {
      for (const k of list) await api("DELETE", `/api/keywords/${k.id}`);
      say(many ? "Les mots-clés sont supprimés." : "Le mot-clé est supprimé.");
    } catch (e) {
      say(why(e), true);
    }
    setPicked([]);
    lib.reload();
  };
  const every = shown.length > 0 && shown.every((k) => picked.includes(k.id));
  const columns: ColumnDef<Keyword>[] = [
    ...(can("FILTERS_UPDATE") || can("FILTERS_DELETE")
      ? [
          {
            id: "select",
            enableSorting: false,
            header: () => (
              <Checkbox
                checked={every ? true : picked.length ? "indeterminate" : false}
                onCheckedChange={() => setPicked(every ? [] : shown.map((k) => k.id))}
                aria-label="Tout sélectionner"
              />
            ),
            cell: ({ row: { original: k } }: { row: Row<Keyword> }) => (
              <Checkbox
                checked={picked.includes(k.id)}
                onCheckedChange={() => setPicked((l) => (l.includes(k.id) ? l.filter((x) => x !== k.id) : [...l, k.id]))}
                aria-label={`Sélectionner ${k.name}`}
              />
            ),
          } as ColumnDef<Keyword>,
        ]
      : []),
    {
      accessorKey: "name",
      header: "Nom du mot-clé",
      cell: ({ row: { original: k } }) => <span className="font-medium">{k.name}</span>,
    },
    {
      accessorKey: "files",
      header: "Fichiers associés",
      cell: ({ row: { original: k } }) =>
        k.files && can("FILES_VIEW") ? (
          <button type="button" title="Voir ces fichiers" onClick={() => go("fichiers", { kw: k.id })}>
            <Badge>{count(k.files, "fichier")}</Badge>
          </button>
        ) : (
          <Badge variant="secondary">{k.files ? count(k.files, "fichier") : "Non utilisé"}</Badge>
        ),
    },
    {
      id: "groups",
      header: "Groupes associés",
      accessorFn: (k) => k.themeIds.length,
      cell: ({ row: { original: k } }) => {
        const of = lib.groups.filter((g) => k.themeIds.includes(g.id));
        return of.length ? (
          <span className="flex flex-wrap gap-1">
            {of.map((g) => (
              <Badge key={g.id} variant="outline" title={g.path.join(" / ")}>
                {g.name}
              </Badge>
            ))}
          </span>
        ) : (
          <span className="text-xs text-muted-foreground">Aucun</span>
        );
      },
    },
    ...(can("FILTERS_UPDATE") || can("FILTERS_DELETE")
      ? [
          {
            id: "actions",
            header: "",
            enableSorting: false,
            cell: ({ row: { original: k } }: { row: Row<Keyword> }) => (
              <div className="text-right">
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button variant="ghost" className="size-8 p-0" aria-label={`Actions : ${k.name}`}>
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {can("FILTERS_UPDATE") && (
                      <DropdownMenuItem onSelect={() => setForm(k)}>
                        <Edit />
                        Modifier
                      </DropdownMenuItem>
                    )}
                    {can("FILTERS_DELETE") && (
                      <DropdownMenuItem variant="destructive" onSelect={() => remove([k])}>
                        <Trash2 />
                        Supprimer
                      </DropdownMenuItem>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            ),
          } as ColumnDef<Keyword>,
        ]
      : []),
  ];
  const selected = lib.keywords.filter((k) => picked.includes(k.id));
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-72">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Filtrer les mots-clés…"
            aria-label="Filtrer les mots-clés"
          />
        </div>
        {selected.length > 0 && (
          <>
            <span className="text-muted-foreground">{count(selected.length, "sélectionné")}</span>
            {can("FILTERS_UPDATE") && (
              <Button variant="secondary" onClick={() => setAssigning(true)}>
                <Layers />
                Assigner au groupe
              </Button>
            )}
            {can("FILTERS_DELETE") && (
              <Button variant="ghost" className="text-destructive hover:text-destructive" onClick={() => remove(selected)}>
                <Trash2 />
                Supprimer
              </Button>
            )}
          </>
        )}
        {can("FILTERS_CREATE") && (
          <Button className="ml-auto" onClick={() => setForm("new")}>
            <Plus />
            Ajouter un mot-clé
          </Button>
        )}
      </div>
      {lib.keywords.length ? (
        <DataTable columns={columns} data={shown} rowCount={shown.length} />
      ) : (
        <div className="rounded-md border">
          <Empty icon={Filter} title="Il n'y a pas encore de mots-clés" />
        </div>
      )}
      {form && <KeywordDialog lib={lib} keyword={form === "new" ? undefined : form} close={() => setForm(null)} />}
      {assigning && <AssignDialog lib={lib} keywords={selected} close={() => setAssigning(false)} done={() => setPicked([])} />}
    </>
  );
}

function KeywordDialog({ lib, keyword, close }: { lib: Library; keyword?: Keyword; close: () => void }) {
  const { say } = useApp();
  const [name, setName] = useState(keyword?.name ?? "");
  const [themeIds, setGroups] = useState(keyword?.themeIds ?? []);
  const { busy, error, run } = useWork();
  const save = async () => {
    if (
      !(await run(() =>
        api(keyword ? "PUT" : "POST", keyword ? `/api/keywords/${keyword.id}` : "/api/keywords", { name, themeIds }),
      ))
    )
      return;
    say(keyword ? "Le mot-clé est modifié." : `Le mot-clé « ${name.trim()} » est créé.`);
    lib.reload();
    close();
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{keyword ? "Modifier le mot-clé" : "Ajouter un mot-clé"}</DialogTitle>
          <DialogDescription>Les mots-clés servent à retrouver les fichiers.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Field label="Nom du mot-clé">
            {(id) => <Input id={id} autoFocus maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
          {lib.groups.length > 0 && (
            <Field label="Groupes" optional>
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
            <Button type="button" variant="outline" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spin />}Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Adds groups to several keywords at once; the groups they already have are kept. */
function AssignDialog({
  lib,
  keywords,
  close,
  done,
}: {
  lib: Library;
  keywords: Keyword[];
  close: () => void;
  done: () => void;
}) {
  const { say } = useApp();
  const [ids, setIds] = useState<string[]>([]);
  const { busy, error, run } = useWork();
  const save = async () => {
    const ok = await run(async () => {
      for (const k of keywords)
        await api("PUT", `/api/keywords/${k.id}`, { name: k.name, themeIds: [...new Set([...k.themeIds, ...ids])] });
    });
    lib.reload();
    if (ok) {
      say(`${count(keywords.length, "mot-clé assigné", "mots-clés assignés")}.`);
      done();
      close();
    }
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Assigner au groupe</DialogTitle>
          <DialogDescription>{keywords.map((k) => k.name).join(", ")}</DialogDescription>
        </DialogHeader>
        <MultiSelect
          chips
          items={groupChoices(lib)}
          value={ids}
          onChange={setIds}
          placeholder="Sélectionner des groupes"
          words={["groupe", "groupes"]}
        />
        {error && <Note kind="bad">{error}</Note>}
        <DialogFooter>
          <Button variant="outline" onClick={close}>
            Annuler
          </Button>
          <Button disabled={busy || !ids.length} onClick={save}>
            {busy && <Spin />}Enregistrer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Groups ---------- */
function Groups({ lib, id }: { lib: Library; id?: string }) {
  const { can, go, say, ask } = useApp();
  const [form, setForm] = useState<TreeRow | "new" | null>(null);
  const here = lib.groups.find((g) => g.id === id);
  const own = here ? lib.keywords.filter((k) => k.themeIds.includes(here.id)) : [];
  const visit = (to: string) => go("mots-cles", { onglet: "groupes", ...(to ? { groupe: to } : {}) });
  const put = async (k: Keyword, themeIds: string[]) => {
    try {
      await api("PUT", `/api/keywords/${k.id}`, { name: k.name, themeIds });
    } catch (e) {
      say(why(e), true);
    }
  };
  const drop = async (k: Keyword) => {
    if (!here) return;
    if (
      !(await ask({
        title: "Retirer du groupe ?",
        text: (
          <p>
            Le mot-clé <b className="text-foreground">{k.name}</b> sera retiré du groupe{" "}
            <b className="text-foreground">{here.name}</b>. Il n'est pas supprimé.
          </p>
        ),
        yes: "Retirer",
      }))
    )
      return;
    await put(
      k,
      k.themeIds.filter((t) => t !== here.id),
    );
    lib.reload();
  };
  const choose = async (ids: string[]) => {
    if (!here) return;
    for (const k of lib.keywords)
      if (ids.includes(k.id) !== own.includes(k))
        await put(k, ids.includes(k.id) ? [...k.themeIds, here.id] : k.themeIds.filter((t) => t !== here.id));
    lib.reload();
  };
  const remove = async (g: TreeRow) => {
    if (
      !(await ask({
        title: "Supprimer le groupe ?",
        text: <p className="font-medium text-foreground">{g.name}</p>,
        yes: "Supprimer",
        danger: true,
      }))
    )
      return;
    try {
      await api("DELETE", `/api/themes/${g.id}`);
      say("Le groupe est supprimé.");
      lib.reload();
    } catch (e) {
      say(why(e), true);
    }
  };
  return (
    <>
      <TreeBrowser
        rows={lib.groups}
        here={here}
        visit={visit}
        icon={Layers}
        top="Tous les groupes"
        badges={(g) => [
          count(g.files, "fichier"),
          count(lib.keywords.filter((k) => k.themeIds.includes(g.id)).length, "mot-clé", "mots-clés"),
          ...(g.children ? [count(g.children, "sous-groupe")] : []),
        ]}
        edit={can("FILTERS_UPDATE") ? setForm : undefined}
        remove={can("FILTERS_DELETE") ? remove : undefined}
        actions={
          can("FILTERS_CREATE") && (
            <Button onClick={() => setForm("new")}>
              <Plus />
              Nouveau groupe
            </Button>
          )
        }
      />
      {here && (
        <section className="grid max-w-2xl gap-2">
          <h2 className="font-medium">Mots-clés assignés à ce groupe</h2>
          {can("FILTERS_UPDATE") && (
            <MultiSelect
              icon={Filter}
              items={keywordChoices(lib)}
              value={own.map((k) => k.id)}
              onChange={choose}
              placeholder="Assigner des mots-clés"
              words={["mot-clé", "mots-clés"]}
              className="w-72"
            />
          )}
          {own.length ? (
            <div className="flex flex-wrap gap-1.5">
              {own.map((k) =>
                can("FILTERS_UPDATE") ? (
                  <Chip key={k.id} label={k.name} remove={() => drop(k)}>
                    {k.name}
                  </Chip>
                ) : (
                  <Badge key={k.id} variant="secondary">
                    {k.name}
                  </Badge>
                ),
              )}
            </div>
          ) : (
            <p className="text-muted-foreground">Aucun mot-clé pour le moment.</p>
          )}
        </section>
      )}
      {!lib.groups.length && (
        <div className="rounded-md border">
          <Empty icon={Layers} title="Il n'y a pas encore de groupes" />
        </div>
      )}
      {form && (
        <TreeDialog
          kind="themes"
          rows={lib.groups}
          node={form === "new" ? undefined : form}
          parent={id}
          close={() => setForm(null)}
          saved={lib.reload}
        />
      )}
    </>
  );
}
