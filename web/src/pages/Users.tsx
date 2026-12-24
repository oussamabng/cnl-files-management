import type { ColumnDef, Row } from "@tanstack/react-table";
import { Check, Copy, Edit, Mail, MoreHorizontal, Plus, RefreshCw, Search, Shield, Trash2, UsersIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { passwordProblem } from "../../../shared/password-policy.ts";
import { roleLabel } from "../../../shared/permissions.ts";
import { api, plain, type Role, type User, useLoad, why } from "../api.ts";
import { PASSWORD_HINT } from "../Password.tsx";
import { MultiSelect } from "../pickers.tsx";
import { copyText, Empty, Field, initials, Note, PasswordInput, Spin, shortDate, useApp, useWork } from "../shared.tsx";

type Person = Omit<User, "permissions"> & { createdAt: string };
const roleChoices = (roles: Role[]) =>
  roles.map((r) => ({ id: r.id, label: roleLabel(r.name), hint: `${r.permissions.length} droits` }));

export function Users() {
  const { can, state, say, ask } = useApp();
  const users = useLoad<Person[]>("/api/users");
  const roles = useLoad<Role[]>("/api/roles").data ?? [];
  const [q, setQ] = useState("");
  const [only, setOnly] = useState<string[]>([]);
  const [form, setForm] = useState<Person | "new" | null>(null);
  const shown = useMemo(
    () =>
      (users.data ?? []).filter(
        (u) =>
          plain(`${u.firstName} ${u.lastName} ${u.firstName} ${u.email}`).includes(plain(q.trim())) &&
          (!only.length || u.roles.some((r) => only.includes(r.id))),
      ),
    [users.data, q, only],
  );
  const remove = async (u: Person) => {
    if (
      !(await ask({
        title: "Supprimer l'utilisateur ?",
        text: (
          <>
            <p className="font-medium text-foreground">
              {u.firstName} {u.lastName}
            </p>
            <p>Cette personne ne pourra plus se connecter. Ses fichiers restent en place.</p>
          </>
        ),
        yes: "Supprimer",
        danger: true,
      }))
    )
      return;
    try {
      await api("DELETE", `/api/users/${u.id}`);
      say("L'utilisateur est supprimé.");
      users.reload();
    } catch (e) {
      say(why(e), true);
    }
  };
  const columns = useMemo<ColumnDef<Person>[]>(
    () => [
      {
        id: "user",
        accessorFn: (u) => `${u.lastName} ${u.firstName}`,
        header: "Utilisateur",
        cell: ({ row: { original: u } }) => (
          <div className="flex items-center gap-2.5">
            <Avatar>
              <AvatarFallback className="bg-primary/10 text-xs font-medium text-blue-700">
                {initials(u.firstName, u.lastName)}
              </AvatarFallback>
            </Avatar>
            <span className="font-medium">
              {u.firstName} {u.lastName}
            </span>
            {u.id === state.user?.id && <span className="text-xs text-muted-foreground">(vous)</span>}
          </div>
        ),
      },
      {
        accessorKey: "email",
        header: "Identifiant",
        cell: ({ getValue }) => (
          <span className="flex items-center gap-2">
            <Mail className="size-4 text-muted-foreground" />
            {getValue() as string}
          </span>
        ),
      },
      {
        id: "roles",
        header: "Rôles",
        enableSorting: false,
        cell: ({ row: { original: u } }) => (
          <span className="flex flex-wrap gap-1">
            {u.roles.length ? (
              u.roles.map((r) => (
                <Badge key={r.id} variant="outline">
                  <Shield />
                  {roleLabel(r.name)}
                </Badge>
              ))
            ) : (
              <Badge variant="secondary">Aucun rôle</Badge>
            )}
          </span>
        ),
      },
      {
        accessorKey: "createdAt",
        header: "Créé le",
        cell: ({ getValue }) => <span className="tabular-nums">{shortDate(getValue() as string)}</span>,
      },
      ...(can("USERS_UPDATE") || can("USERS_DELETE")
        ? [
            {
              id: "actions",
              header: "",
              enableSorting: false,
              cell: ({ row: { original: u } }: { row: Row<Person> }) => (
                <div className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" className="size-8 p-0" aria-label={`Actions : ${u.firstName} ${u.lastName}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {can("USERS_UPDATE") && (
                        <DropdownMenuItem onSelect={() => setForm(u)}>
                          <Edit />
                          Modifier
                        </DropdownMenuItem>
                      )}
                      {can("USERS_DELETE") && (
                        <DropdownMenuItem variant="destructive" disabled={u.id === state.user?.id} onSelect={() => remove(u)}>
                          <Trash2 />
                          Supprimer
                        </DropdownMenuItem>
                      )}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ),
            } as ColumnDef<Person>,
          ]
        : []),
    ],
    [state.user],
  );
  if (users.error) return <Note kind="bad">{users.error}</Note>;
  if (!users.data) return null;
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative w-72">
          <Search className="absolute top-2.5 left-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-8"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Nom, prénom ou identifiant"
            aria-label="Rechercher un utilisateur"
          />
        </div>
        <MultiSelect
          className="w-52"
          icon={Shield}
          items={roleChoices(roles)}
          value={only}
          onChange={setOnly}
          placeholder="Tous les rôles"
          words={["rôle", "rôles"]}
        />
        {can("USERS_CREATE") && (
          <Button className="ml-auto" onClick={() => setForm("new")}>
            <Plus />
            Nouvel utilisateur
          </Button>
        )}
      </div>
      {shown.length ? (
        <DataTable columns={columns} data={shown} rowCount={shown.length} />
      ) : (
        <div className="rounded-md border">
          <Empty icon={UsersIcon} title="Aucun utilisateur ne correspond">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setQ("");
                setOnly([]);
              }}
            >
              Réinitialiser
            </Button>
          </Empty>
        </div>
      )}
      {form && (
        <UserDialog person={form === "new" ? undefined : form} roles={roles} close={() => setForm(null)} saved={users.reload} />
      )}
    </>
  );
}

/** Easy to read aloud and to copy by hand: no 0/O, 1/l/I. The person changes it when signing in. */
function newPassword() {
  const letters = "abcdefghjkmnpqrstuvwxyz23456789";
  const limit = 256 - (256 % letters.length); // above it, the first letters would come out more often
  let out = "";
  while (out.length < 12)
    for (const n of crypto.getRandomValues(new Uint8Array(16)))
      if (n < limit && out.length < 12) out += letters[n % letters.length];
  return out.replace(/(.{4})(?=.)/g, "$1-");
}

function UserDialog({ person, roles, close, saved }: { person?: Person; roles: Role[]; close: () => void; saved: () => void }) {
  const { say, state, refresh } = useApp();
  const [f, setF] = useState({
    firstName: person?.firstName ?? "",
    lastName: person?.lastName ?? "",
    email: person?.email ?? "",
    password: "",
    again: "",
    roleIds: person?.roles.map((r) => r.id) ?? [],
  });
  const [copied, setCopied] = useState(false);
  const { busy, error, run, setError } = useWork();
  const set = (k: "firstName" | "lastName" | "email") => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const generate = () => {
    const p = newPassword();
    setF({ ...f, password: p, again: p });
  };
  const copy = () => {
    if (!copyText(f.password)) return say("La copie n'est pas possible ici : affichez le mot de passe et notez-le.", true);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const mine = person?.id === state.user?.id;
  const weak = f.password ? passwordProblem(f.password, [f.email, f.firstName, f.lastName]) : null;
  const save = async () => {
    if (weak) return setError(weak);
    if (f.password !== f.again) return setError("Les deux mots de passe ne sont pas les mêmes.");
    if (!f.roleIds.length) return setError("Choisissez au moins un rôle.");
    const { again, ...body } = f;
    if (
      !(await run(() =>
        api(person ? "PUT" : "POST", person ? `/api/users/${person.id}` : "/api/users", {
          ...body,
          password: f.password || undefined,
        }),
      ))
    )
      return;
    say(person ? "L'utilisateur est modifié." : `${f.firstName} peut maintenant se connecter.`);
    if (mine) await refresh();
    saved();
    close();
  };
  const allowed = roles.filter((r) => !r.locked || state.user?.superAdmin);
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{person ? "Modifier l'utilisateur" : "Nouvel utilisateur"}</DialogTitle>
          <DialogDescription>
            {person
              ? mine
                ? "Pour changer votre mot de passe, cliquez sur votre nom, en bas du menu."
                : "Laissez le mot de passe vide pour garder l'actuel."
              : "La personne choisira son propre mot de passe à sa première connexion."}
          </DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <div className="grid grid-cols-2 gap-3">
            <Field label="Prénom">
              {(id) => <Input id={id} autoFocus required value={f.firstName} onChange={set("firstName")} />}
            </Field>
            <Field label="Nom">{(id) => <Input id={id} required value={f.lastName} onChange={set("lastName")} />}</Field>
          </div>
          <Field label="Identifiant" hint="Une adresse e-mail ou un nom simple, par exemple k.benali">
            {(id) => <Input id={id} required autoComplete="off" value={f.email} onChange={set("email")} />}
          </Field>
          {!mine && (
            <div className="grid grid-cols-2 gap-3">
              <Field label={person ? "Nouveau mot de passe" : "Mot de passe"} optional={!!person} hint={PASSWORD_HINT}>
                {(id) => (
                  <PasswordInput
                    id={id}
                    autoComplete="new-password"
                    value={f.password}
                    onChange={(password) => setF({ ...f, password })}
                  >
                    {f.password && (
                      <Button
                        type="button"
                        variant="ghost"
                        className="size-7 p-0"
                        onClick={copy}
                        title="Copier"
                        aria-label="Copier le mot de passe"
                      >
                        {copied ? <Check className="text-green-600" /> : <Copy />}
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      className="size-7 p-0"
                      onClick={generate}
                      title="Générer un mot de passe"
                      aria-label="Générer un mot de passe"
                    >
                      <RefreshCw />
                    </Button>
                  </PasswordInput>
                )}
              </Field>
              {(!person || f.password) && (
                <Field label="Confirmer le mot de passe">
                  {(id) => (
                    <PasswordInput
                      id={id}
                      autoComplete="new-password"
                      value={f.again}
                      onChange={(again) => setF({ ...f, again })}
                    />
                  )}
                </Field>
              )}
            </div>
          )}
          <Field label="Rôles" hint="Un ou plusieurs rôles : leurs droits s'ajoutent.">
            {(id) => (
              <MultiSelect
                id={id}
                chips
                icon={Shield}
                items={roleChoices(allowed)}
                value={f.roleIds}
                onChange={(roleIds) => setF({ ...f, roleIds })}
                placeholder="Sélectionner des rôles"
                words={["rôle", "rôles"]}
              />
            )}
          </Field>
          {error && <Note kind="bad">{error}</Note>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Annuler
            </Button>
            <Button
              type="submit"
              disabled={busy || !f.firstName.trim() || !f.lastName.trim() || !f.email.trim() || (!person && !f.password)}
            >
              {busy && <Spin />}
              {person ? "Enregistrer" : "Créer"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
