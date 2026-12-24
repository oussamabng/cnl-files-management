import {
  ChevronsUpDown,
  CircleHelp,
  Database,
  FileText,
  Folder,
  Settings as Gear,
  House,
  KeyRound,
  LogOut,
  type LucideIcon,
  Plus,
  ScrollText,
  Shield,
  Tags,
  Trash2,
  Upload,
  UsersIcon,
  X,
} from "lucide-react";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from "@/components/ui/sidebar";
import { cn } from "@/lib/utils";
import brand from "../../brand.json";
import { type Permission, roleLabel } from "../../shared/permissions.ts";
import { type AppState, api, forget, useLoad, why } from "./api.ts";
import { ChangePassword, ForcedPassword } from "./Password.tsx";
import { Audit } from "./pages/Audit.tsx";
import { Backups } from "./pages/Backups.tsx";
import { Dashboard } from "./pages/Dashboard.tsx";
import { Files as FilesPage } from "./pages/Files.tsx";
import { Filters } from "./pages/Filters.tsx";
import { Folders } from "./pages/Folders.tsx";
import { Help } from "./pages/Help.tsx";
import { Roles } from "./pages/Roles.tsx";
import { Settings } from "./pages/Settings.tsx";
import { Trash } from "./pages/Trash.tsx";
import { Users } from "./pages/Users.tsx";
import { Login, Setup } from "./pages/Welcome.tsx";
import { QuickSearch, type TableSearch } from "./QuickSearch.tsx";
import {
  AppContext,
  Confirm,
  dialogOpen,
  Empty,
  initials,
  Mark,
  type Params,
  type Question,
  type Shared,
  useApp,
  useFilesChanged,
} from "./shared.tsx";
import { UploadDialog } from "./Upload.tsx";
import { loadPdfView } from "./Viewer.tsx";

const Files = memo(FilesPage);

const SIZES = [
  ["normal", "Texte normal"],
  ["grand", "Texte grand"],
  ["tres-grand", "Texte très grand"],
] as const;
const readSize = () => {
  try {
    return localStorage.getItem("texte") ?? "normal";
  } catch {
    return "normal";
  }
};

function parseHash(): { page: string; params: Params; n: number } {
  const [page, qs] = location.hash.replace(/^#\/?/, "").split("?");
  return { page, params: Object.fromEntries(new URLSearchParams(qs ?? "")), n: Date.now() };
}
const toHash = (page: string, params: Params = {}) => {
  const qs = new URLSearchParams(params).toString();
  return `#/${page}${qs && `?${qs}`}`;
};

export function App() {
  const [state, setState] = useState<AppState | null>(null);
  const [route, setRoute] = useState(parseHash);
  const [toast, setToast] = useState<{
    text: string;
    bad: boolean;
    n: number;
    action?: { label: string; run: () => void };
  } | null>(null);
  const [question, setQuestion] = useState<{ q: Question; answer: (y: boolean) => void } | null>(null);
  const [size, setSize] = useState(readSize);
  const [failed, setFailed] = useState("");
  const [adding, setAdding] = useState<{ folder?: string; files?: File[] } | null>(null);

  const unsaved = useRef(false);
  const here = useRef(location.hash);
  const who = useRef<string | undefined>(undefined);
  const ask = useCallback((q: Question) => new Promise<boolean>((answer) => setQuestion({ q, answer })), []);
  const leave = useCallback(async () => {
    if (!unsaved.current) return true;
    const yes = await ask({
      title: "Vous n'avez pas encore enregistré",
      text: "Si vous continuez, ce que vous venez d'écrire sera perdu.",
      yes: "Quitter sans enregistrer",
      no: "Rester ici",
      danger: true,
    });
    if (yes) unsaved.current = false;
    return yes;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const next = await api<AppState>("GET", "/api/state");
      if (next.user?.id !== who.current) forget();
      who.current = next.user?.id;
      if (!next.user) unsaved.current = false;
      setState(next);
      setFailed("");
    } catch (e) {
      setFailed(why(e));
    }
  }, []);
  useEffect(() => {
    refresh();
    const nav = async () => {
      const to = location.hash;
      if (unsaved.current) {
        history.pushState(null, "", here.current); // stay until the person has answered
        if (await leave()) location.hash = to;
        return;
      }
      here.current = to;
      // A message about the previous page has nothing to say here, unless it offers to undo, or is good news that has just appeared.
      setToast((t) => (t && !t.action && (t.bad || Date.now() - t.n > 1500) ? null : t));
      setRoute(parseHash());
      window.scrollTo(0, 0);
    };
    const quit = (e: BeforeUnloadEvent) => {
      if (unsaved.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", quit);
    // The PDF reader is loaded while nothing else happens, so that the first document opens at once.
    const idle = setTimeout(() => loadPdfView().catch(() => {}), 2500);
    const out = () => refresh();
    window.addEventListener("hashchange", nav);
    window.addEventListener("signed-out", out);
    // A file dropped outside the drop area must not replace the application.
    const stop = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", stop);
    window.addEventListener("drop", stop);
    return () => {
      clearTimeout(idle);
      window.removeEventListener("beforeunload", quit);
      window.removeEventListener("hashchange", nav);
      window.removeEventListener("signed-out", out);
      window.removeEventListener("dragover", stop);
      window.removeEventListener("drop", stop);
    };
  }, []);
  useEffect(() => {
    document.documentElement.dataset.size = size;
    try {
      localStorage.setItem("texte", size);
    } catch {}
  }, [size]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), toast.bad || toast.action ? 10_000 : 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const shared = useMemo<Shared | null>(
    () =>
      state && {
        state,
        refresh,
        go: (page, params) => {
          const h = toHash(page, params);
          if (h === location.hash) setRoute(parseHash());
          else location.hash = h;
        },
        say: (text, bad = false, action) => setToast({ text, bad, action, n: Date.now() }),
        ask,
        unsaved,
        leave,
        add: (folder, files) => setAdding({ folder, files }),
      },
    [state, refresh],
  );

  if (failed && !state)
    return (
      <Empty title={failed}>
        <Button onClick={refresh}>Réessayer</Button>
      </Empty>
    );
  if (!shared) return null;
  const { user } = shared.state;
  return (
    <AppContext.Provider value={shared}>
      {shared.state.needsSetup ? (
        <Setup />
      ) : !user ? (
        <Login />
      ) : user.mustChangePassword ? (
        <ForcedPassword />
      ) : (
        <Shell route={route} size={size} setSize={setSize} />
      )}
      {adding && user && !user.mustChangePassword && <UploadDialog {...adding} close={() => setAdding(null)} />}
      {question && (
        <Confirm
          q={question.q}
          answer={(y) => {
            question.answer(y);
            return setQuestion(null);
          }}
        />
      )}
      {toast && (
        <div
          key={toast.n}
          role={toast.bad ? "alert" : "status"}
          data-toast={toast.bad ? "bad" : "ok"}
          className={cn(
            "fixed top-1.5 left-1/2 z-[60] flex max-w-[calc(100vw-2rem)] -translate-x-1/2 items-center gap-3 rounded-lg border bg-popover py-1 pr-1.5 pl-4 shadow-lg animate-in fade-in-0 slide-in-from-top-2",
            toast.bad && "border-destructive/40 text-destructive",
          )}
        >
          <span className="font-medium">{toast.text}</span>
          {toast.action && (
            <Button
              size="sm"
              onClick={() => {
                setToast(null);
                toast.action?.run();
              }}
            >
              {toast.action.label}
            </Button>
          )}
          <Button variant="ghost" className="size-7 p-0" onClick={() => setToast(null)} aria-label="Fermer le message">
            <X />
          </Button>
        </div>
      )}
    </AppContext.Provider>
  );
}

type Item = [id: string, icon: LucideIcon, label: string, need: Permission[]];
const MENU: [string, Item[]][] = [
  [
    "",
    [
      ["accueil", House, "Accueil", ["DASHBOARD_VIEW"]],
      ["fichiers", FileText, "Fichiers", ["FILES_VIEW"]],
      ["dossiers", Folder, "Dossiers", ["FOLDERS_VIEW"]],
      ["mots-cles", Tags, "Mots-clés et groupes", ["FILTERS_CREATE", "FILTERS_UPDATE", "FILTERS_DELETE"]],
      ["corbeille", Trash2, "Corbeille", ["FILES_DELETE"]],
    ],
  ],
  [
    "Administration",
    [
      ["utilisateurs", UsersIcon, "Utilisateurs", ["USERS_VIEW"]],
      ["roles", Shield, "Rôles et droits", ["ROLES_VIEW"]],
      ["journal", ScrollText, "Journal d'activité", ["AUDIT_VIEW"]],
      ["sauvegarde", Database, "Sauvegardes", ["DATA_MANAGE"]],
      ["parametres", Gear, "Paramètres", ["DATA_MANAGE"]],
    ],
  ],
  ["", [["aide", CircleHelp, "Aide", []]]],
];

function Shell({ route, size, setSize }: { route: ReturnType<typeof parseHash>; size: string; setSize: (s: string) => void }) {
  const { state, add } = useApp();
  if (!state.user) throw new Error("not signed in");
  const { user } = state;
  const can = (p: Permission) => user.permissions.includes(p);
  const menu = MENU.map(
    ([title, items]) => [title, items.filter(([, , , need]) => !need.length || need.some(can))] as const,
  ).filter(([, items]) => items.length);
  const all = menu.flatMap(([, items]) => items);
  const { params } = route;
  const page = !route.page || (route.page === "accueil" && !can("DASHBOARD_VIEW")) ? all[0][0] : route.page;
  const current = all.find(([id]) => id === page);
  // Remembers the last search, so that coming back to the files finds them as they were left.
  const last = useRef<Params>({});
  const remember = useCallback((p: Params) => {
    last.current = p;
    history.replaceState(history.state, "", toHash("fichiers", p));
  }, []);
  const known = useMemo(() => (page === "fichiers" ? route.n : 0), [route]);
  const [password, setPassword] = useState(false);
  const [table, setTable] = useState<TableSearch>(null);
  const trash = useLoad<unknown[]>(can("FILES_DELETE") ? "/api/trash" : null);
  useFilesChanged(trash.reload);
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    const k = e.key.toLowerCase();
    if (e.key === "F1") {
      e.preventDefault();
      location.hash = "#/aide";
    } else if (!e.ctrlKey || e.altKey) return;
    else if (k === "f" && can("FILES_VIEW") && !document.querySelector(".reader") && !dialogOpen()) {
      e.preventDefault();
      const box = document.querySelector<HTMLInputElement>("#search");
      box?.focus();
      box?.select();
    }
  };
  useEffect(() => {
    const down = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener("keydown", down);
    return () => window.removeEventListener("keydown", down);
  }, []);
  const roles = user.roles.map((r) => roleLabel(r.name)).join(", ");

  return (
    <SidebarProvider className="app">
      <Sidebar>
        <SidebarHeader className="h-12 justify-center border-b px-4">
          <a href="#/" className="flex items-center gap-2.5">
            <Mark />
            <span className="grid min-w-0 leading-tight">
              <b className="font-semibold">{brand.name}</b>
              {state.org && (
                <span className="truncate text-xs text-muted-foreground" title={state.org}>
                  {state.org}
                </span>
              )}
            </span>
          </a>
        </SidebarHeader>
        <SidebarContent className="gap-0">
          {can("FILES_UPLOAD") && (
            <div className="px-2 pt-3 pb-1">
              <Button className="w-full" onClick={() => add(page === "dossiers" ? params.id : undefined)}>
                <Plus />
                Ajouter des fichiers
              </Button>
            </div>
          )}
          {menu.map(([title, items]) => (
            <SidebarGroup key={items[0][0]}>
              {title && <SidebarGroupLabel>{title}</SidebarGroupLabel>}
              <SidebarGroupContent>
                <SidebarMenu>
                  {items.map(([id, Icon, label]) => (
                    <SidebarMenuItem key={id}>
                      <SidebarMenuButton asChild isActive={id === page} className="data-[active=true]:text-primary">
                        <a
                          href={id === "fichiers" ? toHash(id, last.current) : `#/${id}`}
                          aria-current={id === page ? "page" : undefined}
                        >
                          <Icon />
                          <span>{label}</span>
                        </a>
                      </SidebarMenuButton>
                      {id === "corbeille" && !!trash.data?.length && (
                        <SidebarMenuBadge className="text-muted-foreground">{trash.data.length}</SidebarMenuBadge>
                      )}
                    </SidebarMenuItem>
                  ))}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          ))}
        </SidebarContent>
        <SidebarFooter className="border-t">
          <SidebarMenu>
            <SidebarMenuItem>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <SidebarMenuButton size="lg" aria-label="Mon compte">
                    <Avatar>
                      <AvatarFallback className="bg-primary/10 text-xs font-medium text-blue-700">
                        {initials(user.firstName, user.lastName)}
                      </AvatarFallback>
                    </Avatar>
                    <span className="grid min-w-0 flex-1 text-left leading-tight">
                      <span className="truncate font-medium">
                        {user.firstName} {user.lastName}
                      </span>
                      <span className="truncate text-xs text-muted-foreground">{roles}</span>
                    </span>
                    <ChevronsUpDown className="ml-auto" />
                  </SidebarMenuButton>
                </DropdownMenuTrigger>
                <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width)">
                  <DropdownMenuLabel className="font-normal text-muted-foreground">Identifiant : {user.email}</DropdownMenuLabel>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => setPassword(true)}>
                    <KeyRound />
                    Changer mon mot de passe
                  </DropdownMenuItem>
                  <SignOut />
                </DropdownMenuContent>
              </DropdownMenu>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarFooter>
        <SidebarRail title="Réduire ou montrer le menu" aria-label="Réduire ou montrer le menu" />
      </Sidebar>
      <SidebarInset className="min-w-0">
        <header className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-2 border-b bg-background px-4">
          <SidebarTrigger className="-ml-1" title="Réduire ou montrer le menu" />
          <h1 className="shrink-0 truncate font-semibold max-lg:sr-only xl:w-44">{current?.[2] ?? "Page introuvable"}</h1>
          {can("FILES_VIEW") && <QuickSearch table={page === "fichiers" ? table : null} />}
          <div className="ml-auto flex items-center gap-0.5" role="group" aria-label="Taille du texte">
            {SIZES.map(([k, l], i) => (
              <Button
                key={k}
                variant={size === k ? "secondary" : "ghost"}
                className={cn("size-8 p-0 leading-none", ["text-xs", "text-base", "text-xl"][i])}
                aria-label={l}
                title={l}
                aria-pressed={size === k}
                onClick={() => setSize(k)}
              >
                A
              </Button>
            ))}
          </div>
        </header>
        <main className="flex min-w-0 flex-1 flex-col gap-4 p-4">
          {!current ? (
            <Empty title="Cette page n'est pas disponible">
              <Button asChild>
                <a href="#/">Retour</a>
              </Button>
            </Empty>
          ) : page === "accueil" ? (
            <Dashboard />
          ) : page === "fichiers" ? (
            <Files key={known} params={params} remember={remember} publish={setTable} />
          ) : page === "dossiers" ? (
            <Folders key={params.id ?? ""} id={params.id} />
          ) : page === "mots-cles" ? (
            <Filters tab={params.onglet} group={params.groupe} />
          ) : page === "utilisateurs" ? (
            <Users />
          ) : page === "roles" ? (
            <Roles />
          ) : page === "corbeille" ? (
            <Trash />
          ) : page === "sauvegarde" ? (
            <Backups />
          ) : page === "journal" ? (
            <Audit />
          ) : page === "parametres" ? (
            <Settings />
          ) : (
            <Help />
          )}
        </main>
      </SidebarInset>
      {can("FILES_UPLOAD") && <DropAnywhere onFiles={(files) => add(page === "dossiers" ? params.id : undefined, files)} />}
      {password && <ChangePassword close={() => setPassword(false)} />}
    </SidebarProvider>
  );
}

function SignOut() {
  const { refresh, leave } = useApp();
  const out = async () => {
    if (!(await leave())) return;
    await api("POST", "/api/logout");
    location.hash = "#/";
    refresh();
  };
  return (
    <DropdownMenuItem onSelect={out}>
      <LogOut />
      Se déconnecter
    </DropdownMenuItem>
  );
}

/** Files dragged from the computer onto any page. */
function DropAnywhere({ onFiles }: { onFiles: (files: File[]) => void }) {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const ours = (e: DragEvent) =>
      !!e.dataTransfer?.types.includes("Files") && !dialogOpen() && !document.querySelector(".reader");
    const enter = (e: DragEvent) => ours(e) && ++depth === 1 && setOver(true);
    const leave = (e: DragEvent) => ours(e) && depth > 0 && --depth === 0 && setOver(false);
    const drop = (e: DragEvent) => {
      const ok = ours(e);
      depth = 0;
      setOver(false);
      if (ok && e.dataTransfer?.files.length) onFiles([...e.dataTransfer.files]);
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", drop);
    };
  }, [onFiles]);
  return (
    over && (
      <div className="pointer-events-none fixed inset-0 z-40 flex items-center justify-center bg-background/80 p-6">
        <div className="flex flex-col items-center gap-3 rounded-xl border-2 border-dashed border-primary bg-blue-50 px-16 py-12 text-blue-800">
          <Upload className="size-9" />
          <p className="text-lg font-semibold">Déposez les fichiers pour les ajouter</p>
        </div>
      </div>
    )
  );
}
