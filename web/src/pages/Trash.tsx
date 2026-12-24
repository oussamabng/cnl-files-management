import type { ColumnDef } from "@tanstack/react-table";
import { RotateCcw, Trash2 } from "lucide-react";
import { useEffect, useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { api, count, type Doc, useLoad, why } from "../api.ts";
import { Empty, shortDate, useApp } from "../shared.tsx";

type Thrown = Pick<Doc, "id" | "name" | "objet" | "date" | "cote" | "folderPath" | "size"> & {
  deletedAt: string;
  deletedBy: string | null;
  daysLeft: number;
};

export function Trash() {
  const { say, ask } = useApp();
  const { data, reload } = useLoad<Thrown[]>("/api/trash");
  useEffect(() => {
    window.addEventListener("restored", reload);
    return () => window.removeEventListener("restored", reload);
  }, []);
  const act = async (work: () => Promise<unknown>, message: string) => {
    try {
      const other = await work();
      say(typeof other === "string" ? other : message);
    } catch (e) {
      say(why(e), true);
    }
    reload();
  };
  const columns = useMemo<ColumnDef<Thrown>[]>(
    () => [
      {
        accessorKey: "name",
        header: "Nom du fichier",
        cell: ({ row: { original: t } }) => (
          <div className="max-w-md min-w-0">
            <p className="truncate font-medium" title={t.name}>
              {t.name}
            </p>
            {t.objet && <p className="truncate text-xs text-muted-foreground">{t.objet}</p>}
          </div>
        ),
      },
      {
        id: "folder",
        accessorFn: (t) => t.folderPath.join(" / "),
        header: "Emplacement",
        cell: ({ getValue }) => <span className="text-muted-foreground">{(getValue() as string) || "Sans dossier"}</span>,
      },
      {
        accessorKey: "deletedAt",
        header: "Supprimé le",
        cell: ({ row: { original: t } }) => (
          <>
            {shortDate(t.deletedAt)}
            {t.deletedBy && <span className="text-muted-foreground"> par {t.deletedBy}</span>}
          </>
        ),
      },
      {
        accessorKey: "daysLeft",
        header: "Reste",
        cell: ({ row: { original: t } }) => (
          <Badge variant={t.daysLeft < 4 ? "destructive" : "outline"}>{count(t.daysLeft, "jour")}</Badge>
        ),
      },
      {
        id: "actions",
        header: "",
        enableSorting: false,
        cell: ({ row: { original: t } }) => (
          <div className="flex justify-end gap-1">
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                act(async () => {
                  const d = await api<Doc>("POST", `/api/trash/${t.id}/restore`);
                  if (t.folderPath.length && !d.folderId)
                    return "Le fichier est de retour, mais sans dossier : l'ancien n'existe plus.";
                }, `« ${t.name} » est de retour.`)
              }
            >
              <RotateCcw />
              Restaurer
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="text-destructive hover:text-destructive"
              onClick={async () =>
                (await ask({
                  title: "Effacer définitivement ?",
                  text: (
                    <>
                      <p className="font-medium break-words text-foreground">{t.name}</p>
                      <p>Ce fichier ne pourra plus être repris.</p>
                    </>
                  ),
                  yes: "Effacer",
                  danger: true,
                })) && act(() => api("DELETE", `/api/trash/${t.id}`), "Le fichier est effacé.")
              }
            >
              <Trash2 />
              Effacer
            </Button>
          </div>
        ),
      },
    ],
    [],
  );
  if (!data) return null;
  const empty = async () =>
    (await ask({
      title: "Vider la corbeille ?",
      text: `${count(data.length, "fichier sera effacé", "fichiers seront effacés")} définitivement.`,
      yes: "Vider la corbeille",
      danger: true,
    })) && act(() => api("DELETE", "/api/trash"), "La corbeille est vide.");
  return (
    <>
      <div className="flex items-center justify-between gap-4">
        <p className="text-muted-foreground">Un fichier supprimé reste ici 30 jours, puis il est effacé.</p>
        {data.length > 0 && (
          <Button variant="outline" onClick={empty}>
            <Trash2 />
            Vider la corbeille
          </Button>
        )}
      </div>
      {data.length ? (
        <DataTable columns={columns} data={data} />
      ) : (
        <div className="rounded-md border">
          <Empty icon={Trash2} title="La corbeille est vide" />
        </div>
      )}
    </>
  );
}
