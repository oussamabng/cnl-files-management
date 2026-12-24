import type { ColumnDef, Row } from "@tanstack/react-table";
import { Edit, Lock, MoreHorizontal, Plus, Search, Shield, Trash2, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { PERMISSIONS, type Permission, RIGHTS, roleLabel, withNeeded, withoutPermission } from "../../../shared/permissions.ts";
import { api, count, plain, type Role, useLoad, why } from "../api.ts";
import { Empty, Field, Note, Spin, shortDate, useApp, useWork } from "../shared.tsx";

const labels = new Map(RIGHTS.flatMap((g) => g.rows.map(([p, l]) => [p, l] as const)));

export function Roles() {
  const { can, say, ask, refresh } = useApp();
  const { data, error, reload } = useLoad<Role[]>("/api/roles");
  const [q, setQ] = useState("");
  const [form, setForm] = useState<Role | "new" | null>(null);
  const shown = useMemo(() => (data ?? []).filter((r) => plain(roleLabel(r.name)).includes(plain(q.trim()))), [data, q]);
  const remove = async (r: Role) => {
    if (
      !(await ask({
        title: "Supprimer le rôle ?",
        text: <p className="font-medium text-foreground">{r.name}</p>,
        yes: "Supprimer",
        danger: true,
      }))
    )
      return;
    try {
      await api("DELETE", `/api/roles/${r.id}`);
      say("Le rôle est supprimé.");
      reload();
    } catch (e) {
      say(why(e), true);
    }
  };
  const columns = useMemo<ColumnDef<Role>[]>(
    () => [
      {
        id: "name",
        accessorFn: (r) => roleLabel(r.name),
        header: "Nom du rôle",
        cell: ({ row: { original: r } }) => (
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-full bg-primary/10">
              <Shield className="size-4 text-primary" />
            </span>
            <span className="font-medium">{roleLabel(r.name)}</span>
          </div>
        ),
      },
      {
        accessorKey: "description",
        header: "Description",
        enableSorting: false,
        cell: ({ getValue }) => (
          <p className="max-w-56 truncate text-muted-foreground" title={(getValue() as string) ?? undefined}>
            {(getValue() as string) || "Aucune"}
          </p>
        ),
      },
      {
        id: "permissions",
        accessorFn: (r) => r.permissions.length,
        header: "Permissions",
        cell: ({ row: { original: r } }) =>
          r.locked ? (
            <Badge>Tous les droits</Badge>
          ) : !r.permissions.length ? (
            <Badge variant="outline" className="text-muted-foreground">
              Aucune permission
            </Badge>
          ) : (
            <Tooltip>
              <TooltipTrigger asChild>
                <span className="flex gap-1">
                  {r.permissions.slice(0, 2).map((p) => (
                    <Badge key={p} variant="secondary">
                      {labels.get(p)}
                    </Badge>
                  ))}
                  {r.permissions.length > 2 && <Badge variant="outline">+{r.permissions.length - 2}</Badge>}
                </span>
              </TooltipTrigger>
              <TooltipContent>
                <ul>
                  {r.permissions.map((p) => (
                    <li key={p}>{labels.get(p)}</li>
                  ))}
                </ul>
              </TooltipContent>
            </Tooltip>
          ),
      },
      {
        accessorKey: "users",
        header: "Utilisateurs",
        cell: ({ getValue }) => (
          <Badge variant="outline">
            <UsersIcon />
            {getValue() as number}
          </Badge>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Créé le",
        cell: ({ getValue }) => <span className="tabular-nums">{shortDate(getValue() as string)}</span>,
      },
      ...(can("ROLES_UPDATE") || can("ROLES_DELETE")
        ? [
            {
              id: "actions",
              header: "",
              enableSorting: false,
              cell: ({ row: { original: r } }: { row: Row<Role> }) => (
                <div className="flex justify-end">
                  {r.locked ? (
                    <span className="flex size-8 items-center justify-center" title="Ce rôle garde toujours tous les droits">
                      <Lock className="size-4 text-muted-foreground" />
                    </span>
                  ) : (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" className="size-8 p-0" aria-label={`Actions : ${r.name}`}>
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {can("ROLES_UPDATE") && (
                          <DropdownMenuItem onSelect={() => setForm(r)}>
                            <Edit />
                            Modifier
                          </DropdownMenuItem>
                        )}
                        {can("ROLES_DELETE") && (
                          <DropdownMenuItem variant="destructive" onSelect={() => remove(r)}>
                            <Trash2 />
                            Supprimer
                          </DropdownMenuItem>
                        )}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              ),
            } as ColumnDef<Role>,
          ]
        : []),
    ],
    [],
  );
  if (error) return <Note kind="bad">{error}</Note>;
  if (!data) return null;
  return (
    <Tabs defaultValue="liste" className="gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <TabsList>
          <TabsTrigger value="liste" className="px-3">
            Liste des rôles
          </TabsTrigger>
          <TabsTrigger value="tableau" className="px-3">
            Tableau des droits
          </TabsTrigger>
        </TabsList>
        {can("ROLES_CREATE") && (
          <Button className="ml-auto" onClick={() => setForm("new")}>
            <Plus />
            Nouveau rôle
          </Button>
        )}
      </div>
      <TabsContent value="liste" className="grid grid-cols-1 gap-3">
        <div className="relative w-72">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nom du rôle"
            aria-label="Rechercher un rôle"
          />
        </div>
        {shown.length ? (
          <DataTable columns={columns} data={shown} rowCount={shown.length} />
        ) : (
          <div className="rounded-md border">
            <Empty icon={Shield} title="Aucun rôle ne correspond" />
          </div>
        )}
      </TabsContent>
      <TabsContent value="tableau" className="grid grid-cols-1">
        <Matrix
          roles={data}
          saved={() => {
            reload();
            return refresh();
          }}
        />
      </TabsContent>
      {form && (
        <RoleDialog
          role={form === "new" ? undefined : form}
          close={() => setForm(null)}
          saved={() => {
            reload();
            return refresh();
          }}
        />
      )}
    </Tabs>
  );
}

const flip = (list: Permission[], p: Permission) => (list.includes(p) ? withoutPermission(list, p) : withNeeded([...list, p]));

/** All the roles side by side; a tick is saved at once. */
function Matrix({ roles, saved }: { roles: Role[]; saved: () => void }) {
  const { can, say } = useApp();
  const change = async (r: Role, p: Permission) => {
    try {
      const next = flip(r.permissions, p);
      await api("PUT", `/api/roles/${r.id}`, { name: r.name, description: r.description, permissions: next });
      const others = Math.abs(next.length - r.permissions.length) - 1;
      say(
        `${r.name} : « ${labels.get(p)} » ${r.permissions.includes(p) ? "retiré" : "donné"}${others > 0 ? `, avec ${count(others, "droit lié", "droits liés")}` : ""}.`,
      );
      saved();
    } catch (e) {
      say(why(e), true);
    }
  };
  return (
    <div className="rounded-md border">
      <Table>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            <TableHead className="pl-3">Droit</TableHead>
            {roles.map((r) => (
              <TableHead key={r.id} className="text-center">
                {roleLabel(r.name)}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        {RIGHTS.map((g) => (
          <TableBody key={g.group} className="border-b last:border-0">
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableCell colSpan={roles.length + 1} className="py-1 pl-3 text-xs font-medium text-muted-foreground">
                {g.group}
              </TableCell>
            </TableRow>
            {g.rows.map(([p, label, hint]) => (
              <TableRow key={p}>
                <TableCell className="py-1.5 pl-3" title={hint || undefined}>
                  {label}
                </TableCell>
                {roles.map((r) => (
                  <TableCell key={r.id} className="py-1.5 text-center">
                    <Checkbox
                      className="align-middle"
                      checked={r.permissions.includes(p)}
                      disabled={r.locked || !can("ROLES_UPDATE")}
                      onCheckedChange={() => change(r, p)}
                      aria-label={`${roleLabel(r.name)} : ${label}`}
                    />
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        ))}
      </Table>
    </div>
  );
}

function RoleDialog({ role, close, saved }: { role?: Role; close: () => void; saved: () => void }) {
  const { say, state } = useApp();
  const mine = state.user?.permissions ?? [];
  const [name, setName] = useState(role?.name ?? "");
  const [description, setDescription] = useState(role?.description ?? "");
  const [perms, setPerms] = useState<Permission[]>(role?.permissions ?? withNeeded(["FILES_VIEW", "FOLDERS_VIEW"]));
  const { busy, error, run } = useWork();
  /** Nobody can give a right they do not have. */
  const barred = (p: Permission) => !mine.includes(p) && !role?.permissions.includes(p);
  const save = async () => {
    if (
      !(await run(() =>
        api(role ? "PUT" : "POST", role ? `/api/roles/${role.id}` : "/api/roles", { name, description, permissions: perms }),
      ))
    )
      return;
    say(role ? "Le rôle est modifié." : "Le rôle est créé.");
    saved();
    close();
  };
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="flex max-h-[92vh] flex-col gap-0 p-0 sm:max-w-3xl">
        <DialogHeader className="px-6 pt-5 pb-3">
          <DialogTitle>{role ? "Modifier le rôle" : "Nouveau rôle"}</DialogTitle>
          <DialogDescription>
            {count(perms.length, "permission sélectionnée", "permissions sélectionnées")} sur {PERMISSIONS.length}. Les droits
            nécessaires à un autre sont cochés automatiquement.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex min-h-0 flex-1 flex-col"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid min-h-0 flex-1 content-start gap-4 overflow-y-auto border-t px-6 py-4">
            <div className="grid grid-cols-[14rem_minmax(0,1fr)] gap-3">
              <Field label="Nom du rôle">
                {(id) => (
                  <Input
                    id={id}
                    autoFocus
                    maxLength={80}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Responsable de structure"
                  />
                )}
              </Field>
              <Field label="Description" optional>
                {(id) => <Input id={id} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} />}
              </Field>
            </div>
            <div className="grid items-start gap-3 md:grid-cols-2">
              {RIGHTS.map((g) => {
                const all = g.rows.map(([p]) => p).filter((p) => !barred(p));
                const on = all.filter((p) => perms.includes(p)).length;
                return (
                  <fieldset key={g.group} className="rounded-lg border">
                    <div className="flex items-center justify-between border-b bg-muted/50 px-3 py-2">
                      <legend className="float-left font-medium">{g.group}</legend>
                      <Label className="cursor-pointer text-xs font-normal">
                        <Checkbox
                          disabled={!all.length}
                          checked={on && on === all.length ? true : on ? "indeterminate" : false}
                          onCheckedChange={() =>
                            setPerms(
                              on === all.length
                                ? all.reduce<Permission[]>(withoutPermission, perms)
                                : withNeeded([...perms, ...all]),
                            )
                          }
                        />
                        Tout sélectionner
                      </Label>
                    </div>
                    <div className="grid gap-0.5 p-1.5">
                      {g.rows.map(([p, label, hint]) => (
                        <Label
                          key={p}
                          title={barred(p) ? "Vous n'avez pas ce droit vous-même" : undefined}
                          className={cn(
                            "rounded px-1.5 py-1 font-normal",
                            barred(p) ? "opacity-50" : "cursor-pointer hover:bg-accent",
                          )}
                        >
                          <Checkbox
                            checked={perms.includes(p)}
                            disabled={barred(p)}
                            onCheckedChange={() => setPerms(flip(perms, p))}
                          />
                          <span className="grid">
                            <span>{label}</span>
                            {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
                          </span>
                        </Label>
                      ))}
                    </div>
                  </fieldset>
                );
              })}
            </div>
            {error && <Note kind="bad">{error}</Note>}
          </div>
          <DialogFooter className="border-t px-6 py-3">
            <Button type="button" variant="outline" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" disabled={busy || !name.trim()}>
              {busy && <Spin />}
              {role ? "Enregistrer" : "Créer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
