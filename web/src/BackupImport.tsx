// Bringing a backup back: choose it, see what is inside, decide, done. Used on the backups page and on the first screen.

import { FolderOpen } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { api, bytes, count, forget, type Job, longDate, runJob, sendFile } from "./api.ts";
import { Note, useApp, useWork } from "./shared.tsx";

type Info = {
  org: string | null;
  files: number;
  folders: number;
  themes: number;
  keywords: number;
  users: number;
  size: number;
  missing: number;
  hasAdmin: boolean;
  createdAt: string | null;
};
/** Either a file just sent, or a backup kept on the server. */
type Source = { upload: string } | { backup: string };
type Result = { added: number; already: number; renamed: string[]; missing: string[]; users: number; safety: string | null };
/** On a new installation: the code that proves the person is in charge of the server. */
type First = { code: string; finished: () => void };

export function Working({ title, step, value }: { title: string; step: string; value: number }) {
  return (
    <Dialog open>
      <DialogContent className="sm:max-w-md [&>button:last-child]:hidden">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>Ne fermez pas cette page et n'éteignez pas l'ordinateur principal.</DialogDescription>
        </DialogHeader>
        <p>{step}</p>
        <Progress value={Math.max(3, value * 100)} />
      </DialogContent>
    </Dialog>
  );
}
export const workingOn = (job: Job) => ({
  step:
    job.total > 1 ? `${job.step} : ${job.done.toLocaleString("fr-FR")} sur ${job.total.toLocaleString("fr-FR")}` : `${job.step}…`,
  value: job.total ? job.done / job.total : 0,
});

/** `backup`: one that is already on the server, chosen in the list. */
export function BackupImport({
  first,
  backup,
  clear,
  done: changed,
}: {
  first?: First;
  backup?: string;
  clear?: () => void;
  done?: () => void;
}) {
  const { busy, error, run } = useWork();
  const [found, setFound] = useState<{ source: Source; info: Info } | null>(null);
  const [sending, setSending] = useState<number | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const headers: Record<string, string> = first ? { "x-setup-code": first.code } : {};

  const send = async (file: File | undefined) => {
    if (!file) return;
    setFound(null);
    setSending(0);
    await run(async () => {
      const { upload, info } = await sendFile<{ upload: string; info: Info }>("/api/imports", file, headers, setSending);
      setFound({ source: { upload }, info });
    });
    setSending(null);
  };
  const look = (name: string) =>
    run(async () =>
      setFound({ source: { backup: name }, info: (await api("POST", "/api/imports/inspect", { backup: name }, headers)).info }),
    );
  const cancel = () => {
    setFound(null);
    clear?.();
  };

  if (result)
    return (
      <Imported
        result={result}
        first={first}
        again={() => {
          setResult(null);
          return clear?.();
        }}
      />
    );
  if (found)
    return (
      <Decide
        {...found}
        first={first}
        headers={headers}
        cancel={cancel}
        done={(r) => {
          setFound(null);
          setResult(r);
          return changed?.();
        }}
      />
    );
  return (
    <>
      {error && (
        <Note kind="bad" title="Cette sauvegarde ne peut pas être reprise">
          {error}
        </Note>
      )}
      <input
        ref={input}
        type="file"
        accept=".zip"
        hidden
        aria-label="Fichier de sauvegarde"
        onChange={(e) => {
          send(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {backup ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button disabled={busy} onClick={() => look(backup)}>
            Voir le contenu
          </Button>
          <Button variant="outline" onClick={cancel}>
            Annuler
          </Button>
          <span className="w-full text-muted-foreground">{backup}</span>
        </div>
      ) : (
        <Button variant={first ? "default" : "outline"} disabled={busy} onClick={() => input.current?.click()}>
          <FolderOpen />
          Choisir le fichier
        </Button>
      )}
      {sending !== null && (
        <Working
          title="Envoi de la sauvegarde"
          step={sending < 1 ? `${Math.round(sending * 100)} %` : "Lecture du contenu…"}
          value={sending}
        />
      )}
    </>
  );
}

function Decide({
  source,
  info,
  first,
  headers,
  cancel,
  done,
}: {
  source: Source;
  info: Info;
  first?: First;
  headers: Record<string, string>;
  cancel: () => void;
  done: (r: Result) => void;
}) {
  const { ask, refresh } = useApp();
  const [mode, setMode] = useState("add");
  const [job, setJob] = useState<Job | null>(null);
  const { error, run } = useWork();
  const start = async () => {
    const text = (
      <>
        <p>Les documents, dossiers, mots-clés et comptes actuels seront remplacés par ceux de la sauvegarde.</p>
        <p>
          Une <b>copie de sécurité</b> est faite juste avant. Vous gardez votre compte et votre mot de passe.
        </p>
      </>
    );
    if (
      !first &&
      mode === "replace" &&
      !(await ask({ title: "Remplacer toutes les données ?", danger: true, yes: "Tout remplacer", text }))
    )
      return;
    await run(async () => {
      const result = await runJob<Result>("/api/imports/start", { ...source, mode }, setJob, headers);
      forget();
      if (!first) await refresh();
      done(result);
    });
    setJob(null);
  };
  const choice = (value: string, title: string, text: string) => (
    <Label className="cursor-pointer items-start font-normal">
      <RadioGroupItem value={value} className="mt-0.5" />
      <span className="grid gap-0.5">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{text}</span>
      </span>
    </Label>
  );
  return (
    <div className="grid w-full gap-3 rounded-lg border p-4">
      <div>
        <p className="font-medium">{info.createdAt ? `Sauvegarde du ${longDate(info.createdAt)}` : "Contenu de la sauvegarde"}</p>
        {info.org && <p className="text-muted-foreground">{info.org}</p>}
      </div>
      <p>
        {count(info.files, "fichier")}, {count(info.folders, "dossier")}, {count(info.keywords, "mot-clé", "mots-clés")},{" "}
        {count(info.themes, "groupe")}, {count(info.users, "compte")}
        {info.size > 0 && `, environ ${bytes(info.size)}`}
      </p>
      {info.missing > 0 && (
        <Note kind="warn">
          {count(info.missing, "document n'a", "documents n'ont")} plus de fichier. Leurs informations seront quand même reprises.
        </Note>
      )}
      {info.users > 0 && (
        <Note kind="info">
          Les comptes de la sauvegarde pourront se connecter ici{info.hasAdmin && ", y compris ses administrateurs"}. N'importez
          qu'une sauvegarde dont vous connaissez l'origine.
        </Note>
      )}
      {!first && (
        <RadioGroup value={mode} onValueChange={setMode}>
          {choice(
            "add",
            "Ajouter aux données actuelles",
            "Rien n'est effacé. Les documents déjà présents ne sont pas copiés deux fois.",
          )}
          {choice(
            "replace",
            "Remplacer toutes les données",
            "Pour retrouver exactement le contenu de la sauvegarde. Une copie de sécurité est faite avant.",
          )}
        </RadioGroup>
      )}
      {error && (
        <Note kind="bad" title="L'import n'a pas réussi">
          {error}
        </Note>
      )}
      <div className="flex flex-wrap gap-2">
        <Button onClick={start}>{first || mode === "add" ? "Importer ces données" : "Remplacer les données"}</Button>
        <Button variant="outline" onClick={cancel}>
          Annuler
        </Button>
      </div>
      {job && <Working title="Import en cours" {...workingOn(job)} />}
    </div>
  );
}

const some = (list: string[]) => list.slice(0, 8).join(", ") + (list.length > 8 ? `… (${list.length} en tout)` : "");

function Imported({ result: r, first, again }: { result: Result; first?: First; again: () => void }) {
  return (
    <>
      <Note kind="ok" title="L'import est terminé">
        {r.added ? count(r.added, "fichier ajouté", "fichiers ajoutés") : "Aucun nouveau fichier"}
        {r.already > 0 && `, ${count(r.already, "déjà présent", "déjà présents")}`}
        {r.users > 0 && `, ${count(r.users, "compte ajouté", "comptes ajoutés")}`}.
        {r.renamed.length > 0 && <p>Même nom mais contenu différent, donc renommés pour garder les deux : {some(r.renamed)}</p>}
        {r.missing.length > 0 && <p>Fichier introuvable pour : {some(r.missing)}</p>}
        {r.safety && <p>Les données d'avant sont dans « {r.safety} », dans la liste des sauvegardes.</p>}
      </Note>
      {first ? (
        <Button onClick={first.finished}>Continuer vers la connexion</Button>
      ) : (
        <Button variant="outline" onClick={again}>
          Terminé
        </Button>
      )}
    </>
  );
}
