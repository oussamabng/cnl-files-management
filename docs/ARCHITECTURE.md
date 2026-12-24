# Architecture

## Vue d'ensemble

```mermaid
flowchart LR
  subgraph bureau["Réseau local du bureau"]
    n1["Navigateur<br/>Windows 7 à 11"] & n2["Navigateur"] -->|HTTP ou HTTPS| s
    subgraph pc["Ordinateur principal"]
      s["Serveur CNL Drive<br/>un seul programme Node.js"]
      s --> db[("cnl-drive.db<br/>SQLite")]
      s --> d["documents/<br/>les fichiers"]
      s --> b["Sauvegardes<br/>de préférence sur un autre disque"]
      s --> j["journaux/<br/>journal technique"]
    end
  end
```

Un seul programme, un seul dossier de données, aucun service à installer à côté. Le serveur donne les pages et répond à une API JSON. Aucune partie ne contacte internet : ni statistiques, ni polices, ni mises à jour automatiques.

## Les choix, et pourquoi

| Choix                                                     | Raison                                                                                                                                                | Ce qu'il coûte                                                                                 |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| **Application web**, sans programme sur chaque ordinateur | Une seule installation et une seule mise à jour par bureau ; fonctionne sur les anciens Windows                                                       | L'ordinateur principal doit rester allumé                                                      |
| **SQLite**, une base par wilaya                           | Aucun service à administrer, sauvegarde simple, transactions complètes. L'ancienne version dépendait d'un PostgreSQL que personne ne savait retrouver | Un seul serveur écrit dans la base : pas de répartition sur plusieurs machines                 |
| **Un serveur par wilaya**, sans lien entre eux            | Une panne ou une intrusion reste dans un bureau ; aucun réseau national nécessaire                                                                    | Pas de recherche commune à toutes les wilayas                                                  |
| **Peu de bibliothèques** : 5 pour le serveur              | Moins de code extérieur à surveiller et à examiner                                                                                                    | Le routage HTTP et la gestion des sessions sont écrits ici, donc couverts par des tests dédiés |
| **TypeScript exécuté directement** par Node.js            | Le code lu est le code exécuté en développement                                                                                                       | Node.js 22.18 au minimum                                                                       |
| **Recherche en mémoire**                                  | Accents, fautes de frappe et classement des résultats, sans autre service                                                                             | Environ 290 Mo de mémoire pour 100 000 documents                                               |
| **Documents dans des fichiers**, pas dans la base         | Base légère, documents lisibles même sans l'application                                                                                               | La base et le dossier se sauvegardent ensemble : c'est ce que fait l'application               |

Les bibliothèques du serveur : `better-sqlite3` (base), `bcryptjs` (mots de passe de l'ancienne version), `pg` (lecture de l'ancienne base), `yauzl` et `yazl` (lire et écrire des ZIP).

Les écrans utilisent React, Tailwind CSS et shadcn/ui, le système de composants de la première version. `pdfjs-dist` est fixé à la version 4.10.38 : les suivantes demandent un navigateur plus récent que ceux de Windows 7.

## Les dossiers

```
server/            Le serveur
  main.ts          Point d'entrée ; lit la commande et les réglages
  app.ts           Assemble les éléments
  config.ts        Réglages, vérifiés au démarrage
  cli.ts           Commandes de l'administrateur (sauvegarde, reprise, mot de passe)
  validate.ts      Contrôle de tout ce qui vient du réseau
  audit.ts         Journal d'activité
  jobs.ts          Opérations longues, une à la fois
  maintenance.ts   Ce que le serveur fait seul : sauvegarde, nettoyage
  http/            Porte d'entrée : protections générales, droits, réponses
  security/        Mots de passe, sessions, essais de connexion, code d'installation
  routes/          Une fonction par sujet : fichiers, dossiers, comptes…
  db/              Schéma, requêtes, arbres
  search/          Index et compréhension des questions
  storage/         Les fichiers sur le disque
  backup/          Export, import, liste des sauvegardes
  legacy/          Trouver et lire l'ancienne version
shared/            Règles utilisées des deux côtés : droits, mots de passe, codification
web/src/           Les écrans
  components/ui/   Système de composants (shadcn/ui), gardé tel que publié
  pages/           Un fichier par page
deploy/            Installation Windows, service Linux
scripts/           Construction, données de démonstration, essai de charge
tests/             Serveur, navigateur, installation Windows
```

`shared/` ne dépend de rien. `server/` et `web/` ne se connaissent pas : ils ne partagent que `shared/` et l'API.

## Le chemin d'une demande

Toutes les demandes passent par [server/http/server.ts](../server/http/server.ts), dans cet ordre :

1. le nom demandé est-il celui de ce serveur ? sinon, refus ;
2. l'adresse correspond-elle à une route ? sinon, page introuvable ;
3. pour toute modification : la demande vient-elle bien de nos pages ? sinon, refus ;
4. la session est-elle valable ? Les droits sont relus dans la base **à chaque demande** ;
5. la personne a-t-elle le droit exigé par la route ?
6. la route contrôle les données reçues, puis agit.

Une route ne peut pas être ajoutée sans dire qui peut l'utiliser : c'est un paramètre obligatoire de `Router.on`.

## Ajouter un document sans jamais le perdre

1. Le fichier est écrit sous un nom provisoire, et son empreinte SHA-256 calculée au passage.
2. Il est réellement écrit sur le disque (`fsync`), puis prend son nom définitif.
3. La base est mise à jour dans une transaction, qui comprend la ligne du journal d'activité.
4. Si l'étape 3 échoue, le fichier est effacé.

Une coupure de courant laisse au pire un fichier provisoire, effacé au démarrage suivant, ou un fichier que rien n'utilise. Jamais un document à moitié écrit dans la liste. La base est en mode `WAL` avec `synchronous = FULL` : une modification confirmée à l'écran est sur le disque.

Un **import** suit le même principe : les documents sont copiés à côté, la base change en une seule transaction, et les documents remplacés ne sont effacés qu'à la fin.

## Montée en charge

Mesures faites avec `npm run test:load`, sur un ordinateur de développement (Mac), avec 100 000 documents, 500 dossiers et 50 personnes qui envoient chacune une demande toutes les 2 secondes :

| Mesure                                   | Résultat                          |
| ---------------------------------------- | --------------------------------- |
| Demandes en échec                        | 0 sur 371                         |
| Temps de réponse médian                  | 20 ms                             |
| 95 % des réponses                        | moins de 54 ms                    |
| 99 % des réponses                        | moins de 170 ms                   |
| Préparation de la recherche au démarrage | 3,7 s, sans bloquer l'application |
| Mémoire                                  | 286 Mo                            |

Un ordinateur de bureau ordinaire sera plus lent. `npm run test:load -- 50000 30` permet de mesurer sur le matériel réel avant de décider.

**Au-delà** de quelques centaines de milliers de documents par bureau, la première limite sera la recherche, faite dans le même programme que le reste. Elle est isolée dans `server/search/` et peut être déplacée ou remplacée (par exemple par SQLite FTS5) sans toucher aux routes. **Pour tout le pays**, le modèle est d'ajouter des serveurs, un par wilaya, et non d'en agrandir un seul.
