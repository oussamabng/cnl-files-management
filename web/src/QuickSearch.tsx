// The search box at the top of every page. On the files page it drives the table; elsewhere it answers right below.

import { ArrowRight, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { count, type Found, useLoad } from "./api.ts";
import { docTitle, FileIcon, Highlight } from "./files.tsx";
import { useApp } from "./shared.tsx";

/** Given by the files page while it is on screen. */
export type TableSearch = { q: string; search: (q: string) => void } | null;

export function QuickSearch({ table }: { table: TableSearch }) {
  const { go } = useApp();
  const [typed, setTyped] = useState(table?.q ?? "");
  const [asked, setAsked] = useState("");
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(-1);
  const box = useRef<HTMLDivElement>(null);
  const known = table?.q;
  useEffect(() => {
    setTyped(known ?? "");
    setAsked("");
    setOpen(false);
  }, [known, !table]);
  // Keeps what is being typed to itself: the page is drawn again only when the search starts.
  useEffect(() => {
    const t = setTimeout(() => {
      if (table) {
        if (typed !== table.q) {
          table.search(typed);
        }
      } else {
        setAsked(typed.trim());
        setAt(-1);
      }
    }, 180);
    return () => clearTimeout(t);
  }, [typed]);
  const { data } = useLoad<Found>(!table && asked ? `/api/files?sort=best&limit=6&q=${encodeURIComponent(asked)}` : null);
  const shown = !table && open && !!asked && data;
  useEffect(() => {
    if (!shown) return;
    const out = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    window.addEventListener("pointerdown", out);
    return () => window.removeEventListener("pointerdown", out);
  }, [!shown]);
  const all = () => typed.trim() && go("fichiers", { q: typed.trim() });
  const read = (id: string) => go("fichiers", { q: asked, ouvrir: id });
  const keys = (e: React.KeyboardEvent) => {
    if (table) {
      if (e.key === "Escape") setTyped("");
      return;
    }
    const n = data?.items.length ?? 0;
    if (e.key === "Enter") {
      const chosen = shown ? data?.items[at] : undefined;
      if (chosen) {
        read(chosen.id);
      } else {
        all();
      }
    } else if (e.key === "Escape") {
      if (open) {
        setOpen(false);
      } else {
        setTyped("");
      }
    } else if (shown && n && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setAt((i) => (i + (e.key === "ArrowDown" ? 1 : -1) + n + (i < 0 && e.key === "ArrowUp" ? 1 : 0)) % n);
    }
  };
  const row = "flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left hover:bg-accent";
  return (
    <div ref={box} className="relative w-full max-w-xl min-w-0">
      <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
      <Input
        id="search"
        role="searchbox"
        autoComplete="off"
        className="bg-background px-8"
        value={typed}
        placeholder="Rechercher un fichier : numéro, mot, direction, date…"
        aria-label="Rechercher un fichier"
        onChange={(e) => {
          setTyped(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={keys}
      />
      {typed && (
        <button
          type="button"
          onClick={() => setTyped("")}
          aria-label="Effacer la recherche"
          className="absolute top-2 right-2 rounded p-0.5 text-muted-foreground hover:text-foreground"
        >
          <X className="size-4" />
        </button>
      )}
      {shown && (
        <div className="absolute inset-x-0 top-full z-30 mt-1.5 rounded-lg border bg-popover p-1 shadow-lg" data-quick>
          {data.items.map((d, i) => (
            <button key={d.id} type="button" className={cn(row, i === at && "bg-accent")} onClick={() => read(d.id)}>
              <FileIcon name={d.name} />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-medium">
                  <Highlight text={docTitle(d)} words={data.words} />
                </span>
                <span className="block truncate text-xs text-muted-foreground">
                  <Highlight text={d.name} words={data.words} />
                </span>
              </span>
              <span className="max-w-40 shrink-0 truncate text-xs text-muted-foreground">
                {d.folderPath.at(-1) ?? "Sans dossier"}
              </span>
            </button>
          ))}
          {data.total > data.items.length && (
            <button type="button" className={cn(row, "font-medium text-primary")} onClick={all}>
              <ArrowRight className="size-4" />
              Voir les {count(data.total, "résultat")}
            </button>
          )}
          {!data.total && (
            <p className="px-2.5 py-3 text-muted-foreground">
              Aucun fichier pour « {asked} ».
              {data.suggestion && (
                <>
                  {" "}
                  Vouliez-vous écrire{" "}
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline"
                    onClick={() => setTyped(data.suggestion ?? "")}
                  >
                    {data.suggestion}
                  </button>{" "}
                  ?
                </>
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
