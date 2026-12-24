import {
  CheckCircle2,
  ChevronRight,
  Circle,
  Clock,
  FileText,
  Folder,
  History,
  Layers,
  ListChecks,
  type LucideIcon,
  Tags,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { StatsLoading } from "@/components/ui/loading";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { count, type Doc, longDate, useLoad } from "../api.ts";
import { docTitle, FileIcon } from "../files.tsx";
import { useLibrary } from "../pickers.tsx";
import { Reader, useReader } from "../Reader.tsx";
import { filesChanged, Note, type Params, shortDate, useApp, useFilesChanged } from "../shared.tsx";

type Stats = {
  files: number;
  folders: number;
  keywords: number;
  themes: number;
  users: number;
  recent: number;
  noKeyword: number;
  unfiled: number;
  missing: number;
  unusedKeywords: number;
  emptyFolders: number;
  emptyThemes: number;
  topKeywords: { id: string; name: string; files: number }[];
};
type Backup = { files: number; last: string | null; error: string | null; every: string };
const n = (x: number) => x.toLocaleString("fr-FR");
const HIDDEN = "debut-masque";
const isKept = (k: string) => {
  try {
    return !!localStorage.getItem(k);
  } catch {
    return false;
  }
};
const keepIt = (k: string) => {
  try {
    localStorage.setItem(k, "1");
  } catch {}
};

export function Dashboard() {
  const { state, go, can, add } = useApp();
  const lib = useLibrary();
  const stats = useLoad<Stats>("/api/stats");
  const added = useLoad<{ items: Doc[] }>(can("FILES_VIEW") ? "/api/files?sort=added&limit=6" : null);
  const seen = useLoad<Doc[]>(can("FILES_VIEW") ? "/api/files/seen" : null);
  const backup = useLoad<Backup>(can("DATA_MANAGE") ? "/api/backups" : null).data;
  useFilesChanged(() => {
    stats.reload();
    added.reload();
    return seen.reload();
  });
  const last = backup?.last;
  const late =
    backup && backup.files > 0 && backup.every === "never" && (!last || Date.now() - Date.parse(last) > 30 * 86_400_000);
  const reader = useReader();
  const [from, setFrom] = useState<"seen" | "added">("added");
  const docs = (from === "seen" ? seen.data : added.data?.items) ?? [];
  const [hidden, setHidden] = useState(() => isKept(HIDDEN));
  const s = stats.data;
  if (stats.error) return <Note kind="bad">{stats.error}</Note>;
  if (!s) return <StatsLoading />;

  const files = can("FILES_VIEW") ? (p: Params) => () => go("fichiers", p) : () => undefined;
  const filters =
    can("FILTERS_CREATE") || can("FILTERS_UPDATE") || can("FILTERS_DELETE")
      ? (p: Params) => () => go("mots-cles", p)
      : () => undefined;
  const folders = can("FOLDERS_VIEW") ? () => go("dossiers") : undefined;
  const cards: [string, number, LucideIcon, (() => void) | undefined][] = [
    ["Fichiers", s.files, FileText, files({})],
    ["Dossiers", s.folders, Folder, folders],
    ["Mots-clés", s.keywords, Tags, filters({})],
    ["Groupes", s.themes, Layers, filters({ onglet: "groupes" })],
    ["Ajoutés en 7 jours", s.recent, Clock, files({ sort: "added" })],
  ];
  const todo = (
    [
      [
        s.missing,
        "fichier introuvable sur le disque",
        "fichiers introuvables sur le disque",
        "Voir",
        files({ only: "missing" }),
        true,
      ],
      [s.noKeyword, "fichier sans mot-clé", "fichiers sans mot-clé", "Compléter", files({ only: "noKeyword" })],
      [s.unfiled, "fichier sans dossier", "fichiers sans dossier", "Ranger", files({ only: "unfiled" })],
      [s.emptyFolders, "dossier vide", "dossiers vides", "Voir", folders],
      [s.unusedKeywords, "mot-clé inutilisé", "mots-clés inutilisés", "Voir", filters({})],
      [s.emptyThemes, "groupe vide", "groupes vides", "Voir", filters({ onglet: "groupes" })],
    ] as [number, string, string, string, (() => void) | undefined, boolean?][]
  ).filter(([x]) => x > 0);
  // For a new installation: what to do first, ticked as it is done.
  const steps = [
    can("FOLDERS_CREATE") && [
      "Créer vos dossiers",
      "Par exemple « Avis juridiques », « Conventions »",
      s.folders > 0,
      () => go("dossiers"),
    ],
    can("FILES_UPLOAD") && [
      "Ajouter vos premiers fichiers",
      "Avec le bouton bleu, ou en les glissant dans la fenêtre",
      s.files > 0,
      () => add(),
    ],
    can("USERS_CREATE") && [
      "Créer un compte pour vos collègues",
      "Chacun son identifiant et ses droits",
      s.users > 1,
      () => go("utilisateurs"),
    ],
    backup && [
      "Vérifier les sauvegardes",
      "Une copie se fait chaque jour : gardez-en une ailleurs",
      !!last,
      () => go("sauvegarde"),
    ],
  ].filter(Boolean) as [string, string, boolean, () => void][];
  const done = steps.filter(([, , ok]) => ok).length;
  const guide = !hidden && steps.length > 1 && done < steps.length;
  const hide = () => {
    keepIt(HIDDEN);
    return setHidden(true);
  };
  const list = (
    title: string,
    Icon: LucideIcon,
    kind: "seen" | "added",
    items: Doc[] | null | undefined,
    when: (d: Doc) => string,
    all?: () => void,
  ) => (
    <Card className="gap-1.5 py-4">
      <CardHeader className="px-4">
        <CardTitle className="flex items-center gap-2">
          <Icon className="size-4 text-muted-foreground" />
          {title}
        </CardTitle>
        {all && (
          <CardAction>
            <Button variant="link" size="sm" className="h-auto p-0" onClick={all}>
              Tout voir
            </Button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="px-2">
        {items?.length ? (
          items.slice(0, 5).map((d) => (
            <Line
              key={d.id}
              onClick={() => {
                setFrom(kind);
                reader.open(d.id);
              }}
            >
              <FileIcon name={d.name} className="size-7" />
              <span className="min-w-0 flex-1 truncate" title={d.name}>
                {docTitle(d)}
              </span>
              <span className="shrink-0 text-xs text-muted-foreground">{when(d)}</span>
            </Line>
          ))
        ) : (
          <p className="px-2 py-1.5 text-muted-foreground">Rien pour le moment.</p>
        )}
      </CardContent>
    </Card>
  );
  return (
    <>
      <h2 className="text-lg font-semibold">Bonjour {state.user?.firstName}</h2>
      {backup?.error ? (
        <Note kind="bad" title="La sauvegarde automatique n'a pas pu se faire">
          {backup.error}{" "}
          <Button variant="link" className="h-auto p-0" onClick={() => go("sauvegarde")}>
            Voir
          </Button>
        </Note>
      ) : (
        late &&
        !guide && (
          <Note
            kind="warn"
            title={last ? `Votre dernière sauvegarde date du ${longDate(last)}.` : "Vos données n'ont jamais été sauvegardées."}
          >
            Si l'ordinateur principal tombe en panne, elles seraient perdues.{" "}
            <Button variant="link" className="h-auto p-0" onClick={() => go("sauvegarde")}>
              Sauvegarder maintenant
            </Button>
          </Note>
        )
      )}
      {guide && (
        <Card className="gap-2 py-4" data-start>
          <CardHeader className="px-4">
            <CardTitle>Pour commencer</CardTitle>
            <CardAction className="flex items-center gap-3">
              <Progress value={(done / steps.length) * 100} className="w-24" />
              <span className="text-xs text-muted-foreground">
                {done} sur {steps.length}
              </span>
              <Button variant="link" size="sm" className="h-auto p-0 text-muted-foreground" onClick={hide}>
                Masquer
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="grid gap-x-4 px-2 md:grid-cols-2">
            {steps.map(([title, sub, ok, run]) => (
              <Line key={title} onClick={ok ? undefined : run}>
                {ok ? (
                  <CheckCircle2 className="size-5 shrink-0 text-green-600" />
                ) : (
                  <Circle className="size-5 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1">
                  <span className={cn("block font-medium", ok && "text-muted-foreground line-through")}>{title}</span>
                  {!ok && <span className="block text-xs text-muted-foreground">{sub}</span>}
                </span>
              </Line>
            ))}
          </CardContent>
        </Card>
      )}
      <div className="grid items-start gap-3 lg:grid-cols-2">
        {can("FILES_VIEW") &&
          list("Consultés récemment", History, "seen", seen.data, (d) => d.folderPath.at(-1) ?? "Sans dossier")}
        {can("FILES_VIEW") &&
          list(
            "Derniers fichiers ajoutés",
            Clock,
            "added",
            added.data?.items,
            (d) => shortDate(d.createdAt),
            files({ sort: "added" }),
          )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
        {cards.map(([title, value, Icon, open]) => {
          const inside = (
            <>
              <Icon className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0">
                <span className="block text-xl leading-tight font-bold tabular-nums" data-figure>
                  {n(value)}
                </span>
                <span className="block truncate text-xs text-muted-foreground">{title}</span>
              </span>
            </>
          );
          return (
            <Card key={title} className="gap-0 overflow-hidden py-0">
              {open ? (
                <button type="button" onClick={open} className="flex items-center gap-3 p-3.5 text-left hover:bg-accent">
                  {inside}
                </button>
              ) : (
                <div className="flex items-center gap-3 p-3.5">{inside}</div>
              )}
            </Card>
          );
        })}
      </div>
      <div className="grid items-start gap-3 lg:grid-cols-2">
        <Card className="gap-1.5 py-4">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2">
              <ListChecks className="size-4 text-muted-foreground" />À vérifier
            </CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            {todo.length ? (
              todo.map(([x, one, more, label, open, bad]) => (
                <Line key={one}>
                  <Badge variant={bad ? "destructive" : "secondary"} className="min-w-8 tabular-nums">
                    {n(x)}
                  </Badge>
                  <span className="min-w-0 flex-1 truncate">{x > 1 ? more : one}</span>
                  {open && (
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7"
                      aria-label={`${label} : ${count(x, one, more)}`}
                      onClick={open}
                    >
                      {label}
                    </Button>
                  )}
                </Line>
              ))
            ) : (
              <p className="flex items-center gap-2 px-2 py-1.5 text-muted-foreground">
                <CheckCircle2 className="size-4 text-green-600" />
                Tout est en ordre.
              </p>
            )}
          </CardContent>
        </Card>
        <Card className="gap-1.5 py-4">
          <CardHeader className="px-4">
            <CardTitle className="flex items-center gap-2">
              <TrendingUp className="size-4 text-muted-foreground" />
              Mots-clés les plus utilisés
            </CardTitle>
          </CardHeader>
          <CardContent className="px-2">
            {s.topKeywords.length ? (
              s.topKeywords.map((k) => (
                <Line key={k.id} onClick={files({ kw: k.id })}>
                  <span className="min-w-0 flex-1 truncate">{k.name}</span>
                  <span className="text-xs text-muted-foreground">{count(k.files, "fichier")}</span>
                </Line>
              ))
            ) : (
              <p className="px-2 py-1.5 text-muted-foreground">Aucun mot-clé utilisé.</p>
            )}
          </CardContent>
        </Card>
      </div>
      <Reader docs={docs} total={docs.length} reader={reader} lib={lib} changed={filesChanged} />
    </>
  );
}

const Line = ({ onClick, children }: { onClick?: () => void; children: React.ReactNode }) => {
  const look = "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left";
  return onClick ? (
    <button type="button" className={cn(look, "hover:bg-accent")} onClick={onClick}>
      {children}
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  ) : (
    <div className={look}>{children}</div>
  );
};
