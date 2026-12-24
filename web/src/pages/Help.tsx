import { ChevronRight } from "lucide-react";
import { useApp } from "../shared.tsx";

export function Help() {
  const { can, state } = useApp();
  const topics: [boolean, string, string[]][] = [
    [
      can("FILES_VIEW"),
      "Retrouver un fichier",
      [
        "Tapez dans la barre de recherche, en haut de chaque page : un numéro (0142), un mot (mainlevée), une direction (DGAJ) ou une date (12/03/2025 ou mars 2025). Les accents ne comptent pas.",
        "Cliquez sur un résultat pour le lire, ou appuyez sur Entrée pour les voir tous.",
        "Dans « Fichiers », vous pouvez aussi choisir un dossier, des dates, des mots-clés ou des groupes.",
        "« Suivant » et « Précédent » passent d'un fichier à l'autre.",
      ],
    ],
    [
      can("FILES_UPLOAD"),
      "Ajouter des fichiers",
      [
        "Glissez les fichiers n'importe où dans la fenêtre, ou cliquez sur le bouton bleu « Ajouter des fichiers ».",
        "L'aperçu s'affiche à gauche. Écrivez l'objet, choisissez l'emplacement et les mots-clés.",
        "« Codification » compose le nom avec le numéro, la date, la direction et le ministère.",
        "Cliquez sur « Ajouter ».",
      ],
    ],
    [
      can("FILES_VIEW"),
      "Imprimer ou télécharger",
      [
        "Ouvrez le fichier, puis cliquez sur « Imprimer » ou « Télécharger ».",
        "Pour un fichier Word ou Excel, téléchargez-le, puis imprimez-le depuis son programme.",
      ],
    ],
    [
      can("FILES_UPDATE"),
      "Ranger ou étiqueter plusieurs fichiers",
      [
        "Cochez les fichiers, même sur plusieurs pages.",
        "En bas de l'écran, choisissez « Déplacer » ou « Ajouter des mots-clés ».",
        "Dans « Dossiers », vous pouvez aussi glisser les fichiers sur un dossier.",
        "Une erreur ? Cliquez sur « Annuler » en haut de l'écran.",
      ],
    ],
    [
      can("FILES_UPDATE"),
      "Compléter les fichiers à la suite",
      [
        "Sur l'accueil, dans « À vérifier », cliquez sur « Compléter » ou « Ranger ».",
        "Cliquez sur « Compléter un par un » : le fichier s'affiche avec ses informations à droite.",
        "« Enregistrer et suivant » passe au prochain.",
      ],
    ],
    [
      can("FILES_DELETE"),
      "J'ai supprimé un fichier par erreur",
      [
        "Juste après, cliquez sur « Annuler la suppression » en haut de l'écran.",
        "Plus tard, ouvrez « Corbeille » et cliquez sur « Restaurer ». Le fichier y reste 30 jours.",
      ],
    ],
    [
      can("FILTERS_UPDATE"),
      "Assigner plusieurs mots-clés à un groupe",
      ["Ouvrez « Mots-clés et groupes ».", "Cochez les mots-clés, puis cliquez sur « Assigner au groupe »."],
    ],
    [
      can("DATA_MANAGE"),
      "Garder une sauvegarde ailleurs",
      [
        "Ouvrez « Sauvegardes », puis cliquez sur « Sauvegarder maintenant ».",
        "Attendez « La sauvegarde est terminée et vérifiée », puis cliquez sur « Télécharger la sauvegarde ».",
        "Copiez le fichier sur un disque externe et rangez-le dans un endroit fermé : il contient tous les documents.",
      ],
    ],
    [
      !!state.user?.superAdmin,
      "Récupérer les données de l'ancien CNL Drive",
      [
        "Allez sur l'ordinateur principal, celui où l'ancienne version est installée.",
        "Dans le menu Démarrer, ouvrez « CNL Drive », puis « Reprendre l'ancien CNL Drive ». Il cherche les données tout seul.",
        "Vérifiez le nombre de fichiers, puis répondez « O ».",
        "Les identifiants et les mots de passe restent les mêmes. L'ancienne version n'est pas modifiée.",
      ],
    ],
    [
      !!state.user?.superAdmin,
      "Changer d'ordinateur principal",
      [
        "Téléchargez une sauvegarde.",
        "Installez CNL Drive sur le nouvel ordinateur.",
        "À la première ouverture, choisissez « J'ai une sauvegarde ».",
        "Connectez-vous avec le même identifiant et le même mot de passe.",
      ],
    ],
    [
      can("AUDIT_VIEW"),
      "Savoir qui a fait quoi",
      [
        "Ouvrez « Journal d'activité ».",
        "Cherchez une personne ou un fichier, ou choisissez des dates.",
        "« Exporter pour Excel » donne la liste dans un fichier.",
      ],
    ],
    [
      can("USERS_CREATE"),
      "Donner un accès à un collègue",
      [
        "Ouvrez « Utilisateurs », puis « Nouvel utilisateur ».",
        "Écrivez son nom et un identifiant, puis cliquez sur la flèche ronde pour générer un mot de passe provisoire.",
        "Donnez-lui ce mot de passe : il devra en choisir un autre à sa première connexion.",
        "Choisissez un ou plusieurs rôles : ils décident de ce que la personne peut faire.",
      ],
    ],
    [true, "Agrandir le texte", ["Cliquez sur le grand A, en haut à droite. Ce choix est gardé."]],
    [
      true,
      "Aller plus vite avec le clavier",
      [
        "Ctrl + F : rechercher, depuis n'importe quelle page.",
        "Flèches gauche et droite : fichier précédent ou suivant.",
        "Échap : fermer le fichier.",
        "Ctrl + P : imprimer le fichier ouvert.",
        "Ctrl + B : réduire ou montrer le menu.",
        "F1 : cette page.",
      ],
    ],
    [
      true,
      "Mot de passe oublié",
      [
        "Demandez-en un nouveau à votre administrateur. Il le crée dans « Utilisateurs », puis vous choisissez le vôtre en vous connectant.",
      ],
    ],
  ];
  return (
    <div className="max-w-3xl divide-y rounded-lg border">
      {topics
        .filter(([ok]) => ok)
        .map(([, q, steps], i) => (
          <details key={q} open={i === 0} className="group">
            <summary className="flex items-center gap-2 px-4 py-3 font-medium hover:bg-accent [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 text-muted-foreground transition-transform group-open:rotate-90" />
              {q}
            </summary>
            <ol className="list-decimal space-y-1 pr-4 pb-4 pl-14 text-muted-foreground">
              {steps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </details>
        ))}
    </div>
  );
}
