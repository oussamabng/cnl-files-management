# API

Les échanges entre les écrans et le serveur. Elle n'est pas prévue pour d'autres programmes et peut changer d'une version à l'autre.

## Règles communes

- Adresses sous `/api/`. Demandes et réponses en JSON, sauf les fichiers.
- Connexion par cookie, donné par `POST /api/login`.
- Toute demande autre que `GET` doit porter l'en-tête `x-cnl-drive: 1` et venir des pages du serveur.
- Une erreur répond `{"error": "phrase à montrer à la personne", "code": "…"}`. `code` n'est présent que si l'écran doit réagir d'une façon particulière.

| Code HTTP | Sens                                                                       |
| --------- | -------------------------------------------------------------------------- |
| 400       | Donnée incorrecte                                                          |
| 401       | Session absente ou terminée                                                |
| 403       | Droit insuffisant, ou mot de passe à changer (`PASSWORD_CHANGE_REQUIRED`)  |
| 404       | N'existe pas ou plus                                                       |
| 409       | Nom déjà pris, ou opération déjà en cours                                  |
| 413       | Trop volumineux                                                            |
| 429       | Trop d'essais de connexion                                                 |
| 500       | Erreur du serveur, avec une référence à chercher dans le journal technique |
| 507       | Plus assez de place                                                        |

« Accès » indique le droit exigé ([liste des droits](../shared/permissions.ts)). « Tous » : sans connexion. « Connecté » : toute personne connectée. « Super » : super administrateurs.

## Connexion

| Route                  | Accès              | Rôle                                                                  |
| ---------------------- | ------------------ | --------------------------------------------------------------------- |
| `GET /api/state`       | Tous               | Personne connectée, nom de la structure, première installation ou non |
| `GET /api/health`      | Tous               | Surveillance : `{"ok":true}`                                          |
| `POST /api/login`      | Tous               | `email`, `password`, `remember`                                       |
| `POST /api/logout`     | Tous               | Ferme la session                                                      |
| `PUT /api/me/password` | Connecté           | `current`, `next`. Ferme les autres sessions                          |
| `POST /api/setup`      | Tous, avec le code | Crée le premier administrateur. Refusé dès qu'il en existe un         |
| `POST /api/setup/code` | Tous               | Vérifie le code d'installation                                        |

## Documents

| Route                            | Accès            | Rôle                                                                                                                             |
| -------------------------------- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/files`                 | `FILES_VIEW`     | Recherche. Paramètres ci-dessous                                                                                                 |
| `GET /api/files/years`           | `FILES_VIEW`     | Années présentes                                                                                                                 |
| `GET /api/files/codes`           | `FILES_UPLOAD`   | Directions et ministères déjà utilisés                                                                                           |
| `GET /api/files/check`           | `FILES_UPLOAD`   | `name` : ce document ou ce numéro existe-t-il déjà ?                                                                             |
| `GET /api/files/seen`            | `FILES_VIEW`     | Derniers documents lus par la personne                                                                                           |
| `POST /api/files/:id/seen`       | `FILES_VIEW`     | Note la lecture                                                                                                                  |
| `GET /api/files/:id/content`     | `FILES_VIEW`     | Le fichier. `?download` pour le télécharger. Accepte `Range`                                                                     |
| `POST /api/files/archive`        | `FILES_VIEW`     | `ids` : prépare un ZIP, répond une adresse valable une fois, une minute                                                          |
| `GET /api/files/archive/:ticket` | `FILES_VIEW`     | Le ZIP                                                                                                                           |
| `POST /api/files`                | `FILES_UPLOAD`   | Un fichier par demande : le corps est le fichier, sa description est dans l'en-tête `x-document` (JSON encodé comme une adresse) |
| `PUT /api/files/:id`             | `FILES_UPDATE`   | `name`, `objet`, `folderId`, `date`, `commentaire`, `keywordIds`, `themeIds`                                                     |
| `POST /api/files/move`           | `FILES_UPDATE`   | `items` : `[{id, folderId}]`. Répond les emplacements d'avant, pour annuler                                                      |
| `POST /api/files/tag`            | `FILES_UPDATE`   | `ids`, `keywordIds`, `themeIds` : ajoute, ne retire rien                                                                         |
| `DELETE /api/files/:id`          | `FILES_DELETE`   | Met à la corbeille                                                                                                               |
| `GET /api/stats`                 | `DASHBOARD_VIEW` | Chiffres de l'accueil                                                                                                            |

Paramètres de `GET /api/files` : `q` (texte), `folder` (avec ses sous-dossiers, sauf si `exact`), `from`, `to` (`AAAA-MM-JJ`), `keywords`, `themes` (listes séparées par des virgules, 50 au plus), `mode` (`or`, sinon tous), `unfiled`, `noKeyword`, `missing`, `sort` (`best`, `recent`, `old`, `name`, `name-desc`, `added`, `folder`, `folder-desc`), `limit` (500 au plus), `offset`.

## Corbeille

| Route                         | Accès          | Rôle                             |
| ----------------------------- | -------------- | -------------------------------- |
| `GET /api/trash`              | `FILES_DELETE` | Contenu, avec les jours restants |
| `POST /api/trash/:id/restore` | `FILES_DELETE` | Remet le document à sa place     |
| `DELETE /api/trash/:id`       | `FILES_DELETE` | Supprime définitivement          |
| `DELETE /api/trash`           | `FILES_DELETE` | Vide la corbeille                |

## Classement

« Groupes » à l'écran s'appelle `themes` dans le code, comme dans la première version.

| Route                      | Accès                          | Rôle                                             |
| -------------------------- | ------------------------------ | ------------------------------------------------ |
| `GET /api/folders`         | `FOLDERS_VIEW` ou `FILES_VIEW` | Tous les dossiers, avec leur nombre de documents |
| `POST /api/folders`        | `FOLDERS_CREATE`               | `name`, `parentId`                               |
| `PUT /api/folders/:id`     | `FOLDERS_UPDATE`               | Renomme ou déplace                               |
| `DELETE /api/folders/:id`  | `FOLDERS_DELETE`               | Seulement s'il est vide                          |
| `GET /api/themes`          | `FILTERS_VIEW`                 | Tous les groupes                                 |
| `POST /api/themes`         | `FILTERS_CREATE`               | `name`, `parentId`                               |
| `PUT /api/themes/:id`      | `FILTERS_UPDATE`               | Renomme ou déplace                               |
| `DELETE /api/themes/:id`   | `FILTERS_DELETE`               | Seulement s'il est vide                          |
| `GET /api/keywords`        | `FILTERS_VIEW`                 | Tous les mots-clés                               |
| `POST /api/keywords`       | `FILTERS_CREATE`               | `name`, `themeIds`                               |
| `PUT /api/keywords/:id`    | `FILTERS_UPDATE`               | Idem                                             |
| `DELETE /api/keywords/:id` | `FILTERS_DELETE`               | Le retire aussi des documents                    |

## Comptes et rôles

| Route                   | Accès                        | Rôle                                                                 |
| ----------------------- | ---------------------------- | -------------------------------------------------------------------- |
| `GET /api/users`        | `USERS_VIEW`                 | Comptes et leurs rôles, sans rien sur les mots de passe              |
| `POST /api/users`       | `USERS_CREATE`               | `email`, `firstName`, `lastName`, `password` (provisoire), `roleIds` |
| `PUT /api/users/:id`    | `USERS_UPDATE`               | Idem ; `password` facultatif, ferme les sessions de la personne      |
| `DELETE /api/users/:id` | `USERS_DELETE`               |                                                                      |
| `GET /api/roles`        | `ROLES_VIEW` ou `USERS_VIEW` | Rôles et leurs droits                                                |
| `POST /api/roles`       | `ROLES_CREATE`               | `name`, `description`, `permissions`                                 |
| `PUT /api/roles/:id`    | `ROLES_UPDATE`               | Idem                                                                 |
| `DELETE /api/roles/:id` | `ROLES_DELETE`               | Seulement si personne ne l'a                                         |

En plus du droit indiqué, personne ne peut donner un droit qu'il n'a pas, ni agir sur quelqu'un qui en a plus que lui.

## Administration

| Route                       | Accès                         | Rôle                                                                             |
| --------------------------- | ----------------------------- | -------------------------------------------------------------------------------- |
| `GET /api/audit`            | `AUDIT_VIEW`                  | Journal. `q`, `kind`, `from`, `to`, `limit`, `offset`                            |
| `GET /api/audit/export`     | `AUDIT_VIEW`                  | Le même en CSV, 100 000 lignes au plus                                           |
| `GET /api/settings`         | `DATA_MANAGE`                 | Adresses du serveur, dossier des données                                         |
| `PUT /api/settings`         | `DATA_MANAGE`                 | `org` : nom de la structure                                                      |
| `GET /api/backups`          | `DATA_MANAGE`                 | Liste et réglages des sauvegardes                                                |
| `POST /api/backups`         | `DATA_MANAGE`                 | Commence une sauvegarde ; répond une opération                                   |
| `PUT /api/backups/settings` | `DATA_MANAGE`                 | `every` : `day`, `week` ou `never`                                               |
| `GET /api/backups/:name`    | `DATA_MANAGE`                 | Télécharge                                                                       |
| `DELETE /api/backups/:name` | Super                         | Supprime                                                                         |
| `POST /api/imports`         | Super, ou code d'installation | Envoie une sauvegarde ; répond son contenu, sans rien changer                    |
| `POST /api/imports/inspect` | Super, ou code d'installation | `backup` ou `upload` : contenu d'une sauvegarde déjà sur le serveur              |
| `POST /api/imports/start`   | Super, ou code d'installation | Idem, avec `mode` : `add` ou `replace`. Répond une opération                     |
| `GET /api/jobs/:id`         | Tous, avec l'identifiant      | Avancement d'une opération : `state`, `step`, `done`, `total`, `result`, `error` |

Pendant la première installation, le code est envoyé dans l'en-tête `x-setup-code`. L'identifiant d'une opération est aléatoire et connu seulement de la personne qui l'a commencée : un import peut fermer sa session avant la fin.
