import { Filter, Layers, ListChecks, Search, Upload as UploadIcon } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { TableLoading } from "@/components/ui/loading";
import { cn } from "@/lib/utils";
import { count, useLoad } from "../api.ts";
import { ColumnsMenu, FilesTable, useColumns, useFiles } from "../FilesTable.tsx";
import { Chip, DateRange, groupChoices, keywordChoices, MultiSelect, TreeSelector, useLibrary } from "../pickers.tsx";
import type { TableSearch } from "../QuickSearch.tsx";
import { Empty, filesChanged, Note, type Params, shortDate, useApp } from "../shared.tsx";

/** An empty `sort` lets the application choose: best answers first when words are typed, otherwise by name as before. */
const START = { q: "", folder: "", from: "", to: "", kw: [] as string[], th: [] as string[], mode: "or", sort: "", only: "" };
const ONLY: Record<string, string> = { noKeyword: "Sans mot-clé", unfiled: "Sans dossier", missing: "Fichier introuvable" };

export function Files({
  params,
  remember,
  publish,
}: {
  params: Params;
  remember: (p: Params) => void /** Lends the search box at the top of the page to this table. */;
  publish: (s: TableSearch) => void;
}) {
  const { can, add } = useApp();
  const columns = useColumns();
  const lib = useLibrary();
  const years = useLoad<string[]>("/api/files/years").data ?? [];
  const [f, setF] = useState(() => {
    const { ouvrir: _, ...rest } = params;
    return {
      ...START,
      ...rest,
      kw: params.kw?.split(",").filter(Boolean) ?? [],
      th: params.th?.split(",").filter(Boolean) ?? [],
    };
  });
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  /** A new search shows its best answers first, whatever the order of the table before. */
  const search = (q: string) => setF((x) => (x.q === q ? x : { ...x, q, ...(x.q.trim() ? {} : { sort: "" }) }));
  useEffect(() => publish({ q: f.q, search }), [f.q]);
  useEffect(() => () => publish(null), []);

  const sort = f.sort || (f.q.trim() ? "best" : "name");
  const query = useMemo(() => {
    const q = new URLSearchParams({ sort, mode: f.mode });
    if (f.q.trim()) q.set("q", f.q.trim());
    if (f.folder) q.set("folder", f.folder);
    if (f.kw.length) q.set("keywords", f.kw.join(","));
    if (f.th.length) q.set("themes", f.th.join(","));
    if (f.from) q.set("from", f.from);
    if (f.to) q.set("to", f.to);
    if (f.only) q.set(f.only, "1");
    return `/api/files?${q}`;
  }, [f]);
  const files = useFiles(query);
  const { data, error, reader } = files;
  // Just added, or chosen on the dashboard.
  useEffect(() => {
    if (params.ouvrir && data?.items.some((d) => d.id === params.ouvrir)) reader.open(params.ouvrir);
  }, [!data]);

  useEffect(() => {
    const p: Params = {};
    for (const [k, v] of Object.entries(f))
      if (v.length && String(v) !== String(START[k as keyof typeof START])) p[k] = String(v);
    remember(p);
  }, [f]);

  const name = (list: { id: string; name: string }[], id: string) => list.find((x) => x.id === id)?.name ?? "…";
  const narrowed = !!(f.folder || f.from || f.to || f.kw.length || f.th.length || f.only);
  const filtered = !!f.q.trim() || narrowed;
  const clear = () => setF({ ...START, sort: f.sort });
  const several = f.kw.length + f.th.length > 1;

  return (
    <>
      <div className="grid gap-2">
        <div className="flex flex-wrap items-center gap-2" data-filters>
          <TreeSelector
            rows={lib.folders}
            value={f.folder}
            onChange={(folder) => set({ folder })}
            placeholder="Tous les dossiers"
            root="Tous les dossiers"
            className="w-52"
          />
          <DateRange from={f.from} to={f.to} years={years} onChange={(from, to) => set({ from, to })} className="w-48" />
          {can("FILTERS_VIEW") && (
            <>
              <MultiSelect
                className="w-48"
                icon={Filter}
                items={keywordChoices(lib)}
                value={f.kw}
                onChange={(kw) => set({ kw })}
                placeholder="Mots-clés"
                words={["mot-clé", "mots-clés"]}
              />
              <MultiSelect
                className="w-44"
                icon={Layers}
                items={groupChoices(lib)}
                value={f.th}
                onChange={(th) => set({ th })}
                placeholder="Groupes"
                words={["groupe", "groupes"]}
              />
            </>
          )}
          <span className="ml-auto">
            <ColumnsMenu columns={columns} />
          </span>
        </div>
        {filtered && (
          <div className="flex flex-wrap items-center gap-1.5" data-active>
            <span className="text-muted-foreground">Filtres actifs :</span>
            {f.q.trim() && (
              <Chip label="la recherche" remove={() => search("")}>
                <Search />
                {f.q.trim()}
              </Chip>
            )}
            {f.folder && (
              <Chip label="le dossier" remove={() => set({ folder: "" })}>
                {lib.folders.find((x) => x.id === f.folder)?.path.join(" / ") ?? "…"}
              </Chip>
            )}
            {(f.from || f.to) && (
              <Chip label="les dates" remove={() => set({ from: "", to: "" })}>
                {f.from && f.to
                  ? `${shortDate(f.from)} – ${shortDate(f.to)}`
                  : f.from
                    ? `Depuis le ${shortDate(f.from)}`
                    : `Jusqu'au ${shortDate(f.to)}`}
              </Chip>
            )}
            {f.kw.map((id) => (
              <Chip key={id} label={name(lib.keywords, id)} remove={() => set({ kw: f.kw.filter((x) => x !== id) })}>
                <Filter />
                {name(lib.keywords, id)}
              </Chip>
            ))}
            {f.th.map((id) => (
              <Chip key={id} label={name(lib.groups, id)} remove={() => set({ th: f.th.filter((x) => x !== id) })}>
                <Layers />
                {name(lib.groups, id)}
              </Chip>
            ))}
            {f.only && (
              <Chip label={ONLY[f.only]} remove={() => set({ only: "" })}>
                {ONLY[f.only]}
              </Chip>
            )}
            {several && (
              <span
                className="inline-flex items-center gap-1 rounded-md border p-0.5 text-xs"
                role="group"
                aria-label="Mode de filtrage"
              >
                {[
                  ["or", "au moins un (OU)"],
                  ["and", "tous à la fois (ET)"],
                ].map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={f.mode === m}
                    className={cn(
                      "rounded px-1.5 py-0.5",
                      f.mode === m ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
                    )}
                    onClick={() => set({ mode: m })}
                  >
                    {label}
                  </button>
                ))}
              </span>
            )}
            <Button variant="ghost" size="sm" className="h-6 px-2 text-xs text-primary hover:text-primary" onClick={clear}>
              Effacer tout
            </Button>
          </div>
        )}
      </div>

      {error && <Note kind="bad">{error}</Note>}
      {!data && !error && (
        <div className="rounded-md border">
          <TableLoading rows={8} />
        </div>
      )}
      {data && data.total > 0 && (f.only === "noKeyword" || f.only === "unfiled") && can("FILES_UPDATE") && (
        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-blue-900"
          data-complete
        >
          <ListChecks className="size-4" />
          <p className="min-w-0 flex-1">
            {count(data.total, "fichier")} à compléter. Ouvrez-les l'un après l'autre, avec leur aperçu : « Enregistrer et suivant
            » passe au prochain.
          </p>
          <Button size="sm" onClick={() => reader.open(data.items[0].id, true)}>
            Compléter un par un
          </Button>
        </div>
      )}
      {data && data.total > 0 && (
        <FilesTable
          files={files}
          lib={lib}
          changed={filesChanged}
          columns={columns}
          sort={sort}
          setSort={(s) => set({ sort: s })}
          hits={[...f.kw, ...f.th]}
        />
      )}
      {data && !data.total && (
        <div className="rounded-md border" data-empty>
          {data.all === 0 ? (
            <Empty icon={UploadIcon} title="Il n'y a pas encore de fichiers">
              {can("FILES_UPLOAD") && <Button onClick={() => add()}>Ajouter des fichiers</Button>}
            </Empty>
          ) : data.suggestion ? (
            <Empty icon={Search} title={`Aucun fichier pour « ${f.q.trim()} »`}>
              <p>
                Vouliez-vous écrire{" "}
                <Button variant="link" className="h-auto p-0 font-semibold" onClick={() => search(data.suggestion ?? "")}>
                  {data.suggestion}
                </Button>{" "}
                ?
              </p>
            </Empty>
          ) : data.elsewhere && narrowed ? (
            <Empty icon={Search} title="Aucun fichier avec ces filtres">
              <p>
                « {f.q.trim()} » existe dans {count(data.elsewhere, "fichier")} si on cherche partout.
              </p>
              <Button size="sm" onClick={() => setF({ ...START, q: f.q })}>
                Chercher partout
              </Button>
            </Empty>
          ) : several && f.mode === "and" ? (
            <Empty icon={Search} title="Aucun fichier n'a tous ces mots-clés à la fois">
              <Button size="sm" onClick={() => set({ mode: "or" })}>
                Chercher « au moins un »
              </Button>
            </Empty>
          ) : (
            <Empty icon={Search} title="Aucun fichier trouvé">
              <Button size="sm" variant="outline" onClick={clear}>
                Effacer les filtres
              </Button>
            </Empty>
          )}
        </div>
      )}
    </>
  );
}
