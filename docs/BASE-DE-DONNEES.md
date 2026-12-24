# Base de données

SQLite, un fichier : `cnl-drive.db`. Le schéma est dans [server/db/migrations.ts](../server/db/migrations.ts), seule référence en cas de différence avec ce document.

```mermaid
erDiagram
  users ||--o{ user_roles : a
  roles ||--o{ user_roles : ""
  roles ||--o{ role_permissions : donne
  users ||--o{ sessions : ouvre
  folders |o--o{ folders : contient
  folders |o--o{ files : contient
  files ||--o{ file_keywords : ""
  keywords ||--o{ file_keywords : ""
  files ||--o{ file_themes : ""
  themes ||--o{ file_themes : ""
  themes |o--o{ themes : contient
  keywords ||--o{ keyword_themes : ""
  themes ||--o{ keyword_themes : ""
  users ||--o{ views : ""
  files ||--o{ views : ""
```

## Tables

| Table                                     | Contenu                                                                                                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `users`                                   | Comptes. `email` est l'identifiant (pas forcément une adresse), unique sans tenir compte des majuscules. `password` est une empreinte. `must_change_password` : à changer avant toute action |
| `roles`, `role_permissions`, `user_roles` | Rôles, leurs droits, et qui les a. Le rôle `SUPERADMIN` a toujours tous les droits                                                                                                           |
| `sessions`                                | Connexions en cours. `token_hash` : empreinte SHA-256 de la clé, jamais la clé                                                                                                               |
| `folders`                                 | Dossiers, en arbre (`parent_id`). Un nom est unique dans son dossier                                                                                                                         |
| `themes`                                  | « Groupes » à l'écran, en arbre                                                                                                                                                              |
| `keywords`, `keyword_themes`              | Mots-clés, et les groupes auxquels ils appartiennent                                                                                                                                         |
| `files`                                   | Documents : nom, objet, dossier, date du texte, commentaire, taille, empreinte SHA-256. `stored_name` : nom sur le disque, vide si le fichier a disparu                                      |
| `file_keywords`, `file_themes`            | Mots-clés et groupes de chaque document                                                                                                                                                      |
| `trash`                                   | Corbeille. `data` garde tout ce qu'il faut pour remettre le document à sa place                                                                                                              |
| `views`                                   | Derniers documents lus par chaque personne (30 au plus)                                                                                                                                      |
| `audit_log`                               | Journal d'activité. Aucun lien vers `users` : une ligne reste même si le compte est supprimé                                                                                                 |
| `settings`                                | Réglages faits à l'écran et dates des sauvegardes                                                                                                                                            |

## Règles

- **Dates** : `date_texte` est un jour (`AAAA-MM-JJ`) ; les autres sont des instants en UTC, au format ISO 8601. L'écran les montre à l'heure de l'ordinateur.
- **Identifiants** : aléatoires (UUID), jamais des numéros qui se suivent.
- **Liens** : clés étrangères actives. Supprimer un document retire ses mots-clés ; un dossier qui contient quelque chose ne peut pas être supprimé.
- **Journal** : deux déclencheurs, `audit_no_update` et `audit_no_delete`, refusent toute modification, et tout effacement avant un an.
- **Solidité** : `journal_mode = WAL`, `synchronous = FULL`. Tout changement en plusieurs étapes est dans une transaction.

## Faire évoluer le schéma

Ajouter une entrée **à la fin** de `MIGRATIONS`, sans jamais modifier les précédentes : elles ont déjà été appliquées chez les utilisateurs. Au démarrage, chaque étape manquante est appliquée une fois, dans une transaction ; `PRAGMA user_version` en garde le compte. L'installation fait une sauvegarde avant.

Si une nouvelle information doit survivre à une sauvegarde, l'ajouter aussi à `Snapshot` ([snapshot.ts](../server/backup/snapshot.ts)), à l'export et à l'import. Augmenter `FORMAT_VERSION` si une ancienne application ne peut plus lire le fichier.

## Consulter la base

En lecture seule, et de préférence sur une copie extraite d'une sauvegarde de l'ordinateur :

```sh
sqlite3 -readonly cnl-drive.db "SELECT at, user_name, action, target FROM audit_log ORDER BY id DESC LIMIT 20"
```

La recherche utilise des fonctions et des tables temporaires créées par l'application : elles n'apparaissent pas ici.
