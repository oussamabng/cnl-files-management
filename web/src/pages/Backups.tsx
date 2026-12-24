import { Database, Download, History, MoreHorizontal, RotateCcw, Trash2, Upload } from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, bytes, count, download, type Job, longDate, runJob, useLoad, why } from "../api.ts";
import { BackupImport, Working, workingOn } from "../BackupImport.tsx";
import { Empty, Note, Panel, useApp, useWork } from "../shared.tsx";

type Backup = { name: string; kind: "auto" | "manual" | "safety"; size: number; createdAt: string };
type Status = {
  items: Backup[];
  dir: string;
  sameDisk: boolean;
  keep: number;
  every: "day" | "week" | "never";
  last: string | null;
  error: string | null;
  files: number;
  size: number;
};
const KIND = { auto: "Automatique", manual: "Demandée", safety: "Avant un import" };
const time = (iso: string) => new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });

export function Backups() {
  const { state, say, ask } = useApp();
  const { data, error, reload } = useLoad<Status>("/api/backups");
  const [job, setJob] = useState<Job | null>(null);
  const [made, setMade] = useState<{ name: string; missing: string[] } | null>(null);
  const [restore, setRestore] = useState<string>();
  const work = useWork();
  if (error) return <Note kind="bad">{error}</Note>;
  if (!data) return null;

  const make = async () => {
    setMade(null);
    await work.run(async () => setMade(await runJob("/api/backups", {}, setJob)));
    setJob(null);
    reload();
  };
  const change = async (every: string) => {
    try {
      await api("PUT", "/api/backups/settings", { every });
      say("Le réglage est enregistré.");
    } catch (e) {
      say(why(e), true);
    }
    reload();
  };
  const remove = async (b: Backup) => {
    if (!(await ask({ title: "Supprimer cette sauvegarde ?", text: b.name, yes: "Supprimer", danger: true }))) return;
    try {
      await api("DELETE", `/api/backups/${encodeURIComponent(b.name)}`);
      say("La sauvegarde est supprimée.");
    } catch (e) {
      say(why(e), true);
    }
    reload();
  };
  const save = (name: string) => download(`/api/backups/${encodeURIComponent(name)}`);
  const superAdmin = state.user?.superAdmin;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Panel
        icon={Database}
        title="Sauvegarder maintenant"
        text="Une seule archive avec tous les documents, dossiers, mots-clés, groupes et comptes. Téléchargez-la et gardez-la ailleurs, par exemple sur un disque externe."
      >
        <p className="text-muted-foreground">
          {data.files > 0 && `${count(data.files, "fichier")}, environ ${bytes(data.size)}. `}
          {data.last ? `Dernière sauvegarde : ${longDate(data.last)} à ${time(data.last)}.` : "Aucune sauvegarde pour le moment."}
        </p>
        {made && (
          <Note kind="ok" title="La sauvegarde est terminée et vérifiée">
            <Button variant="link" className="h-auto p-0" onClick={() => save(made.name)}>
              Télécharger la sauvegarde
            </Button>
            {made.missing.length > 0 && (
              <p>
                {count(made.missing.length, "document n'a", "documents n'ont")} plus de fichier :{" "}
                {made.missing.slice(0, 5).join(", ")}
                {made.missing.length > 5 && "…"}
              </p>
            )}
          </Note>
        )}
        {work.error && (
          <Note kind="bad" title="La sauvegarde n'a pas réussi">
            {work.error}
          </Note>
        )}
        <Button onClick={make}>
          <Database />
          Sauvegarder maintenant
        </Button>
        {job && <Working title="Sauvegarde en cours" {...workingOn(job)} />}
      </Panel>

      <Panel
        icon={History}
        title="Sauvegarde automatique"
        text={`Elle se fait toute seule, même si personne n'est connecté. Les ${data.keep} plus récentes sont gardées.`}
      >
        {data.error && (
          <Note kind="bad" title="La dernière sauvegarde n'a pas pu se faire">
            {data.error}
          </Note>
        )}
        <RadioGroup value={data.every} onValueChange={change} className="flex flex-wrap gap-4" aria-label="Fréquence">
          {(
            [
              ["day", "Chaque jour"],
              ["week", "Chaque semaine"],
              ["never", "Jamais"],
            ] as const
          ).map(([value, label]) => (
            <Label key={value} className="cursor-pointer font-normal">
              <RadioGroupItem value={value} />
              {label}
            </Label>
          ))}
        </RadioGroup>
        {data.sameDisk && (
          <Note kind="warn" title="Les sauvegardes sont sur le même disque que les données">
            Si ce disque tombe en panne, les deux seraient perdues. Téléchargez régulièrement une sauvegarde, ou demandez à
            l'installateur de choisir un autre disque.
          </Note>
        )}
        <p className="w-full text-xs break-all text-muted-foreground">
          Dossier sur l'ordinateur principal : <span className="font-mono">{data.dir}</span>
        </p>
      </Panel>

      <section className="lg:col-span-2" aria-label="Sauvegardes gardées">
        <div className="overflow-hidden rounded-md border">
          {data.items.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Sorte</TableHead>
                  <TableHead>Taille</TableHead>
                  <TableHead />
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.items.map((b) => (
                  <TableRow key={b.name}>
                    <TableCell className="font-medium">
                      {longDate(b.createdAt)} à {time(b.createdAt)}
                    </TableCell>
                    <TableCell>
                      <Badge variant="outline">{KIND[b.kind]}</Badge>
                    </TableCell>
                    <TableCell className="tabular-nums">{bytes(b.size)}</TableCell>
                    <TableCell className="text-right">
                      <Button size="sm" variant="outline" onClick={() => save(b.name)}>
                        <Download />
                        Télécharger
                      </Button>
                      {superAdmin && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" className="ml-1 size-8 p-0" aria-label={`Actions : ${b.name}`}>
                              <MoreHorizontal />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end">
                            <DropdownMenuItem onSelect={() => setRestore(b.name)}>
                              <RotateCcw />
                              Reprendre cette sauvegarde
                            </DropdownMenuItem>
                            <DropdownMenuItem variant="destructive" onSelect={() => remove(b)}>
                              <Trash2 />
                              Supprimer
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <Empty icon={Database} title="Aucune sauvegarde pour le moment" />
          )}
        </div>
      </section>

      {superAdmin && (
        <Panel
          icon={Upload}
          title="Reprendre une sauvegarde"
          text="Vous verrez ce qu'elle contient avant de décider. Pour en reprendre une de la liste, ouvrez son menu « … »."
        >
          <BackupImport key={restore ?? ""} backup={restore} clear={() => setRestore(undefined)} done={reload} />
        </Panel>
      )}
    </div>
  );
}
