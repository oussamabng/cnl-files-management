import { ApiError, codeOf } from "./http/errors.ts";

/** A problem explained to the person, outside a web request (import, backup, command line). */
export class UserError extends Error {}

/** What to tell the person when a long operation fails. The exact cause goes to the technical log. */
export function friendly(e: unknown): string {
  if (e instanceof UserError || e instanceof ApiError) return e.message;
  switch (codeOf(e)) {
    case "ENOSPC":
      return "Il n'y a plus assez de place sur le disque du serveur.";
    case "EACCES":
    case "EPERM":
    case "EROFS":
      return "Le serveur n'a pas le droit d'écrire à cet endroit.";
    case "ENOENT":
    case "ENODEV":
    case "EIO":
      return "Un fichier ou un disque n'est plus accessible sur le serveur.";
    default:
      return "Une erreur inattendue s'est produite. Vos données actuelles n'ont pas été modifiées.";
  }
}
