# Développement

## Commencer

Node.js 22.18 ou plus récent (la version livrée est dans `.nvmrc`).

```sh
npm ci --ignore-scripts
npm run dev                  # le serveur, relancé à chaque changement : http://localhost:8080
npx vite                     # les écrans, dans un autre terminal : http://localhost:5173
```

Les données vont dans `data/`, ignoré par git. Pour partir de documents fictifs : `npm run demo -- essai`, puis lancer avec `CNL_DATA_DIR=essai`.

`--ignore-scripts` empêche les bibliothèques d'exécuter du code pendant l'installation ; aucune n'en a besoin ici.

## Commandes

| Commande                         | Rôle                                                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `npm run check`                  | Types (TypeScript), style et erreurs courantes (Biome), code et bibliothèques inutiles (knip)                            |
| `npm run format`                 | Corrige le style                                                                                                         |
| `npm test`                       | Tests du serveur                                                                                                         |
| `npm run test:e2e`               | Tests dans un navigateur ; `npm run build` d'abord, et `npx playwright install chromium-headless-shell` la première fois |
| `npm run test:load -- 100000 50` | Essai de charge : documents, personnes                                                                                   |
| `npm run build`                  | Construit `dist/`                                                                                                        |
| `npm run package:windows`        | Construit `release/CNL-Drive-<version>-windows-x64.zip` et son empreinte                                                 |

## Tests

| Dossier         | Ce qui est vérifié                                                                                                                                         |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/server`  | Un vrai serveur, avec une vraie base dans un dossier temporaire. Rien n'est simulé                                                                         |
| `tests/e2e`     | Les parcours principaux dans Chromium. Une erreur dans la console, ou un refus de la politique de sécurité, fait échouer le test                           |
| `tests/windows` | Installation, mise à jour, panne et retrait sur un vrai Windows. **Ne pas lancer sur un ordinateur qui sert** : le script installe et retire l'application |

La reprise de l'ancienne version a besoin d'un PostgreSQL ; sans lui, ce test est sauté :

```sh
docker run --rm -d -p 5432:5432 -e POSTGRES_PASSWORD=essai postgres:16-alpine
LEGACY_PG=postgresql://postgres:essai@127.0.0.1:5432/postgres node --test tests/server/legacy.test.ts
```

[tests/fixtures/cnl-drive-schema.sql](../tests/fixtures/cnl-drive-schema.sql) est le schéma de cette version.

## Conventions

- **Code et commentaires en anglais simple, textes à l'écran et documentation en français.** Les messages d'erreur s'adressent à la personne : ce qui s'est passé, et quoi faire.
- Un commentaire dit **pourquoi**, pas ce que le code fait déjà lire.
- Une nouvelle route dit qui peut l'utiliser, contrôle ses données avec `validate.ts`, écrit dans le journal si elle change quelque chose, et figure dans [API.md](API.md) (un test le vérifie).
- Une correction de défaut arrive avec un test qui échouait avant.
- Une nouvelle bibliothèque doit valoir le code extérieur qu'elle ajoute.

**Règles de Biome désactivées**, chacune avec sa raison dans [biome.jsonc](../biome.jsonc) :
`useExhaustiveDependencies` (les effets indiquent volontairement ce qui les relance), `useSemanticElements`, et quelques règles pour `web/src/components/ui`, gardé tel que publié par shadcn/ui.

**Navigateurs anciens** : les écrans doivent fonctionner dans Chrome 109, le dernier pour Windows 7. Vérifier sur [caniuse.com](https://caniuse.com) avant d'utiliser une fonction récente du navigateur ou de CSS. `pdfjs-dist` reste en 4.10.38 pour cette raison.

**Fichiers Windows** : les scripts `.ps1` sont en UTF-8 avec marque (BOM) et fins de ligne CRLF, sinon PowerShell 5 lit mal les accents.

## Publier une version

1. Changer `version` dans `package.json`, compléter [CHANGELOG.md](../CHANGELOG.md).
2. Attendre que toutes les vérifications soient vertes sur GitHub.
3. `npm run package:windows`, ou prendre le ZIP fabriqué par GitHub Actions.
4. Transmettre l'empreinte `.sha256` par un autre moyen que le ZIP.

Pour changer la version de Node.js livrée : modifier `NODE` dans [scripts/package-windows.mjs](../scripts/package-windows.mjs) (version **et** empreinte, prise dans `SHASUMS256.txt` sur nodejs.org) et `.nvmrc`. Node.js reçoit des corrections de sécurité : surveiller <https://nodejs.org/en/blog/vulnerability>.
