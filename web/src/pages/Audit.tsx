import { Download, ScrollText, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { download, useLoad } from "../api.ts";
import { Empty, Note, Pager } from "../shared.tsx";

type Entry = { id: number; at: string; user: string; ip: string; action: string; target: string | null; detail: string | null };
const KINDS = [
  ["all", "Toutes les actions"],
  ["session", "Connexions"],
  ["file", "Fichiers"],
  ["folder", "Dossiers"],
  ["keyword", "Mots-clés"],
  ["theme", "Groupes"],
  ["user", "Utilisateurs"],
  ["role", "Rôles"],
  ["backup", "Sauvegardes"],
  ["data", "Imports"],
  ["settings", "Paramètres"],
] as const;
const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "medium" });

/** Who did what, when, and from which computer. Nobody can change it. */
export function Audit() {
  const [typed, setTyped] = useState("");
  const [f, setF] = useState({ q: "", kind: "all", from: "", to: "" });
  const [page, setPage] = useState(0);
  const [size, setSize] = useState(50);
  const change = (next: Partial<typeof f>) => {
    setF((old) => ({ ...old, ...next }));
    setPage(0);
  };
  useEffect(() => {
    if (typed.trim() === f.q) return;
    const t = setTimeout(() => change({ q: typed.trim() }), 300);
    return () => clearTimeout(t);
  }, [typed, f.q]);

  const query = new URLSearchParams(Object.entries(f).filter(([, v]) => v && v !== "all")).toString();
  const { data, error } = useLoad<{ total: number; items: Entry[] }>(`/api/audit?${query}&limit=${size}&offset=${page * size}`);
  if (error) return <Note kind="bad">{error}</Note>;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-72">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            placeholder="Personne, fichier ou ordinateur"
            aria-label="Rechercher dans le journal"
          />
        </div>
        <Select value={f.kind} onValueChange={(kind) => change({ kind })}>
          <SelectTrigger className="w-48" aria-label="Sorte d'action">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {KINDS.map(([id, label]) => (
              <SelectItem key={id} value={id}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          type="date"
          className="w-40"
          aria-label="À partir du"
          title="À partir du"
          value={f.from}
          onChange={(e) => change({ from: e.target.value })}
        />
        <span className="text-muted-foreground">au</span>
        <Input
          type="date"
          className="w-40"
          aria-label="Jusqu'au"
          title="Jusqu'au"
          value={f.to}
          onChange={(e) => change({ to: e.target.value })}
        />
        <Button variant="outline" className="ml-auto" onClick={() => download(`/api/audit/export?${query}`)}>
          <Download />
          Exporter pour Excel
        </Button>
      </div>
      <div className="overflow-hidden rounded-md border">
        {data && !data.items.length ? (
          <Empty icon={ScrollText} title="Aucune action ne correspond" />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date et heure</TableHead>
                <TableHead>Personne</TableHead>
                <TableHead>Action</TableHead>
                <TableHead>Sur</TableHead>
                <TableHead>Ordinateur</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data?.items.map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="tabular-nums">{when(e.at)}</TableCell>
                  <TableCell className="font-medium">
                    {e.user || <span className="font-normal text-muted-foreground">Inconnu ou automatique</span>}
                  </TableCell>
                  <TableCell>{e.action}</TableCell>
                  <TableCell className="max-w-xs">
                    <p className="truncate" title={e.target ?? ""}>
                      {e.target}
                    </p>
                    {e.detail && (
                      <p className="truncate text-xs text-muted-foreground" title={e.detail}>
                        {e.detail}
                      </p>
                    )}
                  </TableCell>
                  <TableCell className="font-mono text-xs">{e.ip}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      {data && (
        <Pager
          page={page}
          size={size}
          total={data.total}
          unit="actions"
          setPage={setPage}
          setSize={(s) => {
            setSize(s);
            return setPage(0);
          }}
        />
      )}
    </>
  );
}
