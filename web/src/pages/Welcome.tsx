import { ArrowLeft, ChevronRight, Database, FolderOpen, Plus, User } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import brand from "../../../brand.json";
import { passwordProblem } from "../../../shared/password-policy.ts";
import { api } from "../api.ts";
import { BackupImport } from "../BackupImport.tsx";
import { PASSWORD_HINT } from "../Password.tsx";
import { Field, Mark, Note, PasswordInput, Spin, useApp, useWork } from "../shared.tsx";

/** The screens shown before entering the application. */
export function Frame({
  title,
  text,
  wide,
  back,
  children,
}: {
  title: string;
  text?: ReactNode;
  wide?: boolean;
  back?: () => void;
  children: ReactNode;
}) {
  const { state } = useApp();
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-5 bg-muted/50 px-4 py-10">
      <div className="flex items-center gap-3">
        <Mark className="size-10" />
        <div className="leading-tight">
          <b className="text-lg font-semibold">{brand.name}</b>
          <p className="text-muted-foreground">{state.org || brand.tagline}</p>
        </div>
      </div>
      <Card className={cn("w-full gap-5", wide ? "max-w-lg" : "max-w-sm")}>
        <CardHeader>
          {back && (
            <Button variant="ghost" size="sm" className="mb-1 -ml-2.5 justify-self-start" onClick={back}>
              <ArrowLeft />
              Retour
            </Button>
          )}
          <CardTitle className="text-xl">
            <h1>{title}</h1>
          </CardTitle>
          {text && <CardDescription>{text}</CardDescription>}
        </CardHeader>
        <CardContent className="grid gap-3">{children}</CardContent>
      </Card>
    </main>
  );
}

export function Login() {
  const { refresh } = useApp();
  // Most computers have one user: no need to write the name every time.
  const [known] = useState(() => {
    try {
      return localStorage.getItem("identifiant") ?? "";
    } catch {
      return "";
    }
  });
  const [f, setF] = useState({ email: known, password: "", remember: false });
  const { busy, error, run } = useWork();
  const enter = () =>
    run(async () => {
      await api("POST", "/api/login", f);
      try {
        localStorage.setItem("identifiant", f.remember ? f.email.trim() : "");
      } catch {}
      await refresh();
    });
  return (
    <Frame title="Se connecter">
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          enter();
        }}
      >
        <Field label="Identifiant ou adresse e-mail">
          {(id) => (
            <Input
              id={id}
              autoFocus={!known}
              value={f.email}
              onChange={(e) => setF({ ...f, email: e.target.value })}
              autoComplete="username"
            />
          )}
        </Field>
        <Field label="Mot de passe">
          {() => (
            <PasswordInput
              id="pw"
              aria-label="Mot de passe"
              autoFocus={!!known}
              autoComplete="current-password"
              value={f.password}
              onChange={(password) => setF({ ...f, password })}
            />
          )}
        </Field>
        <Label className="cursor-pointer font-normal">
          <Checkbox checked={f.remember} onCheckedChange={(v) => setF({ ...f, remember: !!v })} />
          Rester connecté sur cet ordinateur
        </Label>
        {error && <Note kind="bad">{error}</Note>}
        <Button type="submit" disabled={busy || !f.email.trim() || !f.password}>
          {busy ? <Spin /> : <User />}Se connecter
        </Button>
        <p className="text-xs text-muted-foreground">Mot de passe oublié ? Demandez-en un nouveau à votre administrateur.</p>
      </form>
    </Frame>
  );
}

type Step = "code" | "choice" | "new" | "backup" | "legacy";
const CHOICES = [
  ["new", Plus, "Je commence", "Première utilisation, sans données à reprendre"],
  ["backup", FolderOpen, "J'ai une sauvegarde", "Un fichier fait avec « Sauvegarder maintenant »"],
  ["legacy", Database, `J'utilisais ${brand.previousName}`, "Reprendre tous les documents et les comptes"],
] as const;

/** The first opening. The installation code proves that the person has access to the server itself. */
export function Setup() {
  const { refresh } = useApp();
  const [step, setStep] = useState<Step>("code");
  const [code, setCode] = useState("");
  const { busy, error, run } = useWork();
  const check = (value: string) =>
    run(async () => {
      await api("POST", "/api/setup/code", { code: value });
      setCode(value);
      setStep("choice");
    });
  // The installer opens the page with the code in its address: nothing to type.
  useEffect(() => {
    const given = new URLSearchParams(location.hash.split("?")[1]).get("code");
    if (!given) return;
    location.replace("#/"); // it must not stay in the history of the browser
    void check(given);
  }, []);
  const back = () => setStep("choice");
  // Data without an administrator: someone must become one.
  const finished = async () => {
    await refresh();
    setStep("new");
  };

  if (step === "code")
    return (
      <Frame
        title="Bienvenue"
        text="Écrivez le code d'installation. Il est affiché à la fin de l'installation, et gardé dans le fichier « code-installation.txt » du dossier des données, sur l'ordinateur principal."
      >
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            check(code);
          }}
        >
          <Field label="Code d'installation">
            {(id) => (
              <Input
                id={id}
                autoFocus
                autoComplete="off"
                className="font-mono uppercase"
                placeholder="XXXX-XXXX-XXXX"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          {error && <Note kind="bad">{error}</Note>}
          <Button type="submit" disabled={busy || !code.trim()}>
            {busy && <Spin />}Continuer
          </Button>
        </form>
      </Frame>
    );
  if (step === "new")
    return (
      <Frame
        wide
        back={back}
        title="Créer votre compte"
        text="Vous serez l'administrateur. Vous pourrez ensuite ajouter vos collègues."
      >
        <NewAccount code={code} />
      </Frame>
    );
  if (step === "backup")
    return (
      <Frame
        wide
        back={back}
        title="Reprendre une sauvegarde"
        text="Choisissez le fichier de sauvegarde, par exemple sur votre clé USB. Vous vous connecterez ensuite avec le même mot de passe qu'avant."
      >
        <div className="grid justify-items-start gap-3">
          <BackupImport first={{ code, finished }} />
        </div>
      </Frame>
    );
  if (step === "legacy")
    return (
      <Frame
        wide
        back={back}
        title={`Reprendre ${brand.previousName}`}
        text="La reprise se fait sur l'ordinateur principal, celui où l'ancienne version est installée."
      >
        <ol className="list-decimal space-y-1 pl-5">
          <li>Sur cet ordinateur, ouvrez le menu Démarrer, puis « CNL Drive ».</li>
          <li>Cliquez sur « Reprendre l'ancien CNL Drive ». Il cherche les données tout seul.</li>
          <li>Vérifiez le nombre de fichiers, puis répondez « O ».</li>
        </ol>
        <Note kind="info">
          Rien n'est modifié dans l'ancienne version. Les identifiants et les mots de passe restent les mêmes.
        </Note>
        <Button onClick={refresh}>C'est fait, me connecter</Button>
      </Frame>
    );
  return (
    <Frame
      wide
      title="Bienvenue"
      text="Tout reste sur cet ordinateur. Internet n'est pas nécessaire. Quelle est votre situation ?"
    >
      {CHOICES.map(([id, Icon, title, text]) => (
        <button
          type="button"
          key={id}
          onClick={() => setStep(id)}
          className="flex items-center gap-3 rounded-lg border p-3.5 text-left hover:border-primary/50 hover:bg-accent"
        >
          <Icon className="size-5 shrink-0 text-primary" />
          <span className="min-w-0 flex-1">
            <b className="block font-medium">{title}</b>
            <span className="text-muted-foreground">{text}</span>
          </span>
          <ChevronRight className="size-4 text-muted-foreground" />
        </button>
      ))}
    </Frame>
  );
}

function NewAccount({ code }: { code: string }) {
  const { refresh } = useApp();
  const [f, setF] = useState({ org: "", firstName: "", lastName: "", email: "", password: "", again: "" });
  const { busy, error, run, setError } = useWork();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    const wrong =
      passwordProblem(f.password, [f.email, f.firstName, f.lastName]) ??
      (f.password === f.again ? null : "Les deux mots de passe ne sont pas les mêmes.");
    if (wrong) return setError(wrong);
    const { again, ...account } = f;
    await run(async () => {
      await api("POST", "/api/setup", { ...account, code });
      await refresh();
    });
  };
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <Field label="Nom de votre structure" optional>
        {(id) => <Input id={id} autoFocus value={f.org} onChange={set("org")} placeholder="Direction des affaires juridiques" />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Prénom">{(id) => <Input id={id} required value={f.firstName} onChange={set("firstName")} />}</Field>
        <Field label="Nom">{(id) => <Input id={id} required value={f.lastName} onChange={set("lastName")} />}</Field>
      </div>
      <Field label="Identifiant" hint="Une adresse e-mail ou un nom simple, par exemple a.benali">
        {(id) => <Input id={id} required autoComplete="off" value={f.email} onChange={set("email")} />}
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Mot de passe" hint={PASSWORD_HINT}>
          {(id) => (
            <PasswordInput
              id={id}
              autoComplete="new-password"
              value={f.password}
              onChange={(password) => setF({ ...f, password })}
            />
          )}
        </Field>
        <Field label="Confirmer">
          {(id) => (
            <PasswordInput id={id} autoComplete="new-password" value={f.again} onChange={(again) => setF({ ...f, again })} />
          )}
        </Field>
      </div>
      <Note kind="info">Notez votre mot de passe et gardez-le en lieu sûr.</Note>
      {error && <Note kind="bad">{error}</Note>}
      <Button
        type="submit"
        disabled={busy || !f.firstName.trim() || !f.lastName.trim() || !f.email.trim() || !f.password || !f.again}
      >
        {busy && <Spin />}Commencer
      </Button>
    </form>
  );
}
