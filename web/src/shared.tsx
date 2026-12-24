// What every screen uses: the application state, messages, questions, and a few pieces built on the design system.

import { AlertTriangle, Archive, CheckCircle2, Eye, EyeOff, Info, Loader2, type LucideIcon, XCircle } from "lucide-react";
import { createContext, type ReactNode, useContext, useEffect, useId, useRef, useState } from "react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import type { Permission } from "../../shared/permissions.ts";
import { type AppState, why } from "./api.ts";

export type Params = Record<string, string>;
export type Question = { title: string; text?: ReactNode; yes: string; no?: string; danger?: boolean };
export type Shared = {
  state: AppState;
  refresh: () => Promise<void>;
  go: (page: string, params?: Params) => void;
  say: (message: string, bad?: boolean, action?: { label: string; run: () => void }) => void;
  ask: (q: Question) => Promise<boolean>;
  /** True while something typed is not saved yet. */
  unsaved: { current: boolean };
  /** Asks before losing what is not saved. */
  leave: () => Promise<boolean>;
  /** Opens the window that adds files, from any page. */
  add: (folder?: string, files?: File[]) => void;
};
export const AppContext = createContext<Shared | null>(null);
export const useApp = () => {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp needs AppContext");
  return { ...app, can: (p: Permission) => !!app.state.user?.permissions.includes(p) };
};

/** Tells the application that leaving now would lose what the person typed. */
export function useUnsaved(dirty: boolean) {
  const { unsaved } = useApp();
  useEffect(() => {
    unsaved.current = dirty;
    return () => {
      unsaved.current = false;
    };
  }, [dirty]);
}

/** Runs a save, shows what went wrong, and keeps the button busy meanwhile. */
export function useWork() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (e) {
      setError(why(e));
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, run, setError };
}

const NOTES: Record<string, [LucideIcon, string]> = {
  ok: [CheckCircle2, "border-green-200 bg-green-50 text-green-800 *:data-[slot=alert-description]:text-green-800"],
  warn: [AlertTriangle, "border-amber-200 bg-amber-50 text-amber-900 *:data-[slot=alert-description]:text-amber-900"],
  bad: [XCircle, "border-destructive/30"],
  info: [Info, "border-blue-200 bg-blue-50 text-blue-900 *:data-[slot=alert-description]:text-blue-900"],
};
export function Note({
  kind,
  title,
  children,
  className,
}: {
  kind: "ok" | "warn" | "bad" | "info";
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  const [Icon, look] = NOTES[kind];
  return (
    <Alert
      variant={kind === "bad" ? "destructive" : "default"}
      role={kind === "bad" ? "alert" : "status"}
      className={cn("py-2.5", look, className)}
    >
      <Icon />
      {title && <AlertTitle className="line-clamp-none">{title}</AlertTitle>}
      {children && (
        <AlertDescription>
          <div>{children}</div>
        </AlertDescription>
      )}
    </Alert>
  );
}

export function Field({
  label,
  optional,
  hint,
  className,
  children,
}: {
  label: ReactNode;
  optional?: boolean;
  hint?: ReactNode;
  className?: string;
  children: ReactNode | ((id: string) => ReactNode);
}) {
  const id = useId();
  return (
    <div className={cn("grid content-start gap-1.5", className)}>
      <Label htmlFor={id}>
        {label}
        {optional && <span className="font-normal text-muted-foreground">(optionnel)</span>}
      </Label>
      {typeof children === "function" ? children(id) : children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

export function PasswordInput({
  value,
  onChange,
  className,
  children,
  ...p
}: { value: string; onChange: (v: string) => void; children?: ReactNode } & Omit<
  React.ComponentProps<"input">,
  "value" | "onChange"
>) {
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const look = (e: { getModifierState: (k: "CapsLock") => boolean }) => setCaps(e.getModifierState("CapsLock"));
  return (
    <div className="space-y-1">
      <div className="relative">
        <Input
          {...p}
          type={show ? "text" : "password"}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={look}
          onKeyUp={look}
          onBlur={() => setCaps(false)}
          className={cn(children ? "pr-24" : "pr-10", className)}
        />
        <div className="absolute inset-y-0 right-1 flex items-center">
          {children}
          <Button
            variant="ghost"
            type="button"
            className="size-7 p-0"
            onClick={() => setShow(!show)}
            aria-label={show ? "Cacher le mot de passe" : "Afficher le mot de passe"}
            title={show ? "Cacher" : "Afficher"}
          >
            {show ? <EyeOff /> : <Eye />}
          </Button>
        </div>
      </div>
      {caps && (
        <p className="text-xs text-amber-900">La touche « Verr. Maj » est activée : les lettres s'écrivent en majuscules.</p>
      )}
    </div>
  );
}

/** A titled block of the administration pages. */
export const Panel = ({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: ReactNode;
  children: ReactNode;
}) => (
  <Card className="gap-4 py-5">
    <CardHeader className="px-5">
      <CardTitle className="flex items-center gap-2">
        <Icon className="size-4 text-primary" />
        {title}
      </CardTitle>
      <CardDescription>{text}</CardDescription>
    </CardHeader>
    <CardContent className="grid grid-cols-1 justify-items-start gap-3 px-5">{children}</CardContent>
  </Card>
);

export function Empty({ icon: Icon, title, children }: { icon?: LucideIcon; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center text-muted-foreground">
      {Icon && <Icon className="size-9 opacity-50" />}
      <p className="font-medium text-foreground">{title}</p>
      {children}
    </div>
  );
}

export const Spin = () => <Loader2 className="animate-spin" />;

/** "Lignes par page", the range shown and the page buttons, as in the files table. */
export function Pager({
  page,
  size,
  total,
  unit,
  setPage,
  setSize,
}: {
  page: number;
  size: number;
  total: number;
  unit: string;
  setPage: (p: number) => void;
  setSize: (s: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  const first = Math.max(0, Math.min(page - 2, pages - 5));
  const n = (x: number) => x.toLocaleString("fr-FR");
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
      <div className="flex items-center gap-2 text-muted-foreground">
        <span>Lignes par page</span>
        <Select value={String(size)} onValueChange={(v) => setSize(Number(v))}>
          <SelectTrigger size="sm" className="w-[4.5rem]" aria-label="Lignes par page">
            <SelectValue />
          </SelectTrigger>
          <SelectContent side="top">
            {[10, 20, 50, 100].map((s) => (
              <SelectItem key={s} value={String(s)}>
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span className="text-muted-foreground tabular-nums">
          {total ? `${n(page * size + 1)} à ${n(Math.min(total, (page + 1) * size))} sur ${n(total)} ${unit}` : `0 ${unit}`}
        </span>
        <nav className="flex items-center gap-1" aria-label="Pages">
          <Button variant="outline" size="sm" onClick={() => setPage(page - 1)} disabled={page === 0}>
            Précédent
          </Button>
          {Array.from({ length: Math.min(5, pages) }, (_, i) => first + i).map((p) => (
            <Button
              key={p}
              variant={p === page ? "default" : "outline"}
              size="sm"
              className="min-w-8 px-2 tabular-nums"
              aria-current={p === page ? "page" : undefined}
              onClick={() => setPage(p)}
            >
              {n(p + 1)}
            </Button>
          ))}
          <Button variant="outline" size="sm" onClick={() => setPage(page + 1)} disabled={page >= pages - 1}>
            Suivant
          </Button>
        </nav>
      </div>
    </div>
  );
}

export function Confirm({ q, answer }: { q: Question; answer: (yes: boolean) => void }) {
  return (
    <AlertDialog open onOpenChange={(open) => !open && answer(false)}>
      <AlertDialogContent className="sm:max-w-md">
        <AlertDialogHeader>
          <AlertDialogTitle>{q.title}</AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-2">{q.text}</div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel autoFocus>{q.no ?? "Annuler"}</AlertDialogCancel>
          <Button variant={q.danger ? "destructive" : "default"} onClick={() => answer(true)}>
            {q.yes}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const initials = (first: string, last: string) => ((first[0] ?? "") + (last[0] ?? "")).toUpperCase() || "?";
/** 23/12/2026 */
export const shortDate = (iso: string) => new Date(iso.length > 10 ? iso : `${iso}T12:00:00`).toLocaleDateString("fr-FR");
/** A window of the design system is open above the page. */
export const dialogOpen = () =>
  !!document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]');

export const Mark = ({ className }: { className?: string }) => (
  <span
    className={cn("flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground", className)}
  >
    <Archive className="size-[55%]" />
  </span>
);

/** Over plain HTTP, browsers refuse the modern way (navigator.clipboard). */
export function copyText(text: string): boolean {
  const area = document.createElement("textarea");
  area.value = text;
  area.style.cssText = "position: fixed; opacity: 0";
  const before = document.activeElement as HTMLElement | null;
  (before?.closest('[role="dialog"]') ?? document.body).append(area); // an open window keeps the focus inside itself
  area.select();
  const done = document.execCommand("copy");
  area.remove();
  before?.focus();
  return done;
}

/** Files were added, moved or tagged from somewhere else than this page: read it again. */
export const filesChanged = () => window.dispatchEvent(new Event("files-changed"));
export function useFilesChanged(reload: () => void) {
  const now = useRef(reload);
  now.current = reload;
  useEffect(() => {
    const f = () => now.current();
    window.addEventListener("files-changed", f);
    return () => window.removeEventListener("files-changed", f);
  }, []);
}
