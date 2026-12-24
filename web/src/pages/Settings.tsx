import { Building2, HardDrive, Network } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api, useLoad } from "../api.ts";
import { Note, Panel, useApp, useWork } from "../shared.tsx";

type Data = { org: string; dataDir: string; addresses: string[]; secure: boolean };

export function Settings() {
  const { say, refresh, state } = useApp();
  const { data, error, reload } = useLoad<Data>("/api/settings");
  const [typed, setTyped] = useState<string | null>(null);
  const work = useWork();
  if (error) return <Note kind="bad">{error}</Note>;
  if (!data) return null;
  const org = typed ?? data.org;
  const save = async () => {
    if (!(await work.run(() => api("PUT", "/api/settings", { org })))) return;
    say("Le nom est enregistré.");
    reload();
    refresh();
  };
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Panel icon={Building2} title="Nom de votre structure" text="Il s'affiche en haut du menu et sur la page de connexion.">
        <form
          className="flex w-full gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <Input aria-label="Nom de votre structure" value={org} maxLength={120} onChange={(e) => setTyped(e.target.value)} />
          <Button type="submit" disabled={work.busy || org === data.org}>
            Enregistrer
          </Button>
        </form>
        {work.error && <Note kind="bad">{work.error}</Note>}
      </Panel>
      <Panel
        icon={Network}
        title="Adresse pour vos collègues"
        text="Sur les autres ordinateurs du bureau, ouvrez le navigateur et tapez cette adresse. Il n'y a rien à installer."
      >
        {data.addresses.length ? (
          data.addresses.map((a) => (
            <p key={a} className="font-mono text-base font-semibold">
              {a}
            </p>
          ))
        ) : (
          <Note kind="warn">L'ordinateur principal n'est relié à aucun réseau pour le moment.</Note>
        )}
        <p className="text-xs text-muted-foreground">
          L'ordinateur principal doit rester allumé.{" "}
          {data.secure
            ? "Les échanges sont chiffrés (HTTPS)."
            : "Les échanges sur le réseau ne sont pas chiffrés : voir « HTTPS » dans le guide d'installation."}
        </p>
      </Panel>
      <Panel
        icon={HardDrive}
        title="Où sont les données ?"
        text="Tout est gardé sur l'ordinateur principal, dans ce dossier. Rien n'est envoyé sur internet."
      >
        <p className="w-full rounded-md bg-muted px-3 py-2 font-mono text-xs break-all">{data.dataDir}</p>
        <p className="text-xs text-muted-foreground">Version {state.version}</p>
      </Panel>
    </div>
  );
}
