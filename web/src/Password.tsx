// Changing one's own password, by choice or because someone else chose the current one.
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PASSWORD_MIN, passwordProblem } from "../../shared/password-policy.ts";
import { api } from "./api.ts";
import { Frame } from "./pages/Welcome.tsx";
import { Field, Note, PasswordInput, Spin, useApp, useWork } from "./shared.tsx";

export const PASSWORD_HINT = `${PASSWORD_MIN} caractères au minimum, par exemple trois mots.`;
const DIFFERENT = "Les deux nouveaux mots de passe ne sont pas les mêmes.";

function useNewPassword(done: () => unknown) {
  const { state } = useApp();
  const [f, setF] = useState({ current: "", next: "", again: "" });
  const { busy, error, run, setError } = useWork();
  const me = state.user;
  const save = async () => {
    const wrong =
      passwordProblem(f.next, me ? [me.email, me.firstName, me.lastName] : []) ?? (f.next === f.again ? null : DIFFERENT);
    if (wrong) return setError(wrong);
    if (await run(() => api("PUT", "/api/me/password", { current: f.current, next: f.next }))) await done();
  };
  const fields = (
    <>
      <Field label="Mot de passe actuel">
        {(id) => (
          <PasswordInput
            id={id}
            autoFocus
            autoComplete="current-password"
            value={f.current}
            onChange={(current) => setF({ ...f, current })}
          />
        )}
      </Field>
      <Field label="Nouveau mot de passe" hint={PASSWORD_HINT}>
        {(id) => <PasswordInput id={id} autoComplete="new-password" value={f.next} onChange={(next) => setF({ ...f, next })} />}
      </Field>
      <Field label="Confirmer le nouveau mot de passe">
        {(id) => (
          <PasswordInput id={id} autoComplete="new-password" value={f.again} onChange={(again) => setF({ ...f, again })} />
        )}
      </Field>
      {error && <Note kind="bad">{error}</Note>}
    </>
  );
  return { fields, busy, ready: !busy && !!f.current && !!f.next && !!f.again, save };
}

export function ChangePassword({ close }: { close: () => void }) {
  const { say } = useApp();
  const { fields, busy, ready, save } = useNewPassword(() => {
    say("Votre mot de passe est changé. Vos autres ordinateurs devront se reconnecter.");
    close();
  });
  return (
    <Dialog open onOpenChange={close}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Changer mon mot de passe</DialogTitle>
          <DialogDescription>Ne le donnez à personne, même à un collègue.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          {fields}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Annuler
            </Button>
            <Button type="submit" disabled={!ready}>
              {busy && <Spin />}Enregistrer
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Nothing else is possible before: the server refuses everything until it is done. */
export function ForcedPassword() {
  const { say, refresh } = useApp();
  const { fields, busy, ready, save } = useNewPassword(async () => {
    await refresh();
    say("Votre mot de passe est changé.");
  });
  const out = async () => {
    await api("POST", "/api/logout");
    await refresh();
  };
  return (
    <Frame
      title="Choisissez votre mot de passe"
      text="Le mot de passe actuel est provisoire ou trop facile à deviner. Choisissez-en un que vous seul connaissez."
    >
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        {fields}
        <Button type="submit" disabled={!ready}>
          {busy && <Spin />}Enregistrer et continuer
        </Button>
        <Button type="button" variant="ghost" onClick={out}>
          Se déconnecter
        </Button>
      </form>
    </Frame>
  );
}
