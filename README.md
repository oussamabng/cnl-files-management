# CNL Drive

Classer, retrouver et consulter les documents d'un bureau, **sur son réseau local et sans internet**.

Un ordinateur du bureau (« l'ordinateur principal ») garde les documents. Les autres n'installent rien : ils ouvrent CNL Drive dans leur navigateur, de Windows 7 à Windows 11.

![Recherche d'un document](docs/images/recherche.png)

## Ce que fait l'application

- **Retrouver** un document en quelques lettres : numéro, objet, direction, date, mot-clé. Les accents et les fautes de frappe ne bloquent pas.
- **Classer** dans des dossiers, avec des mots-clés, des groupes et la codification `N°.JJ.MM.AAAA.Direction.Ministère`.
- **Lire et imprimer** les PDF, images et textes sans autre logiciel.
- **Donner à chacun ses droits** : 23 droits, réunis en rôles.
- **Savoir qui a fait quoi** : un journal d'activité que l'application ne peut pas modifier, gardé un an au minimum.
- **Ne rien perdre** : corbeille de 30 jours, sauvegarde automatique vérifiée, import et export complets.
- **Reprendre l'ancienne version** (Next.js et PostgreSQL) : documents, comptes et mots de passe.

## Installer

Sur l'ordinateur principal (Windows 10, 11 ou Windows Server 2016 et plus, 64 bits) :

1. Extraire `CNL-Drive-<version>-windows-x64.zip`.
2. Double-cliquer sur `Installer.cmd` et accepter la demande de Windows.
3. Taper l'adresse affichée dans le navigateur des autres ordinateurs.

Le guide complet, avec la vérification du fichier, HTTPS et Linux : [docs/INSTALLATION.md](docs/INSTALLATION.md).

## Documentation

| Pour                                                   | Document                                         |
| ------------------------------------------------------ | ------------------------------------------------ |
| Les personnes du bureau                                | [Guide d'utilisation](docs/GUIDE-UTILISATEUR.md) |
| Installer, mettre à jour, reprendre l'ancienne version | [Installation](docs/INSTALLATION.md)             |
| Faire vivre le serveur : sauvegardes, pannes, journaux | [Exploitation](docs/EXPLOITATION.md)             |
| Examiner la sécurité                                   | [Sécurité](docs/SECURITE.md)                     |
| Comprendre les choix et la structure du code           | [Architecture](docs/ARCHITECTURE.md)             |
| Les tables et leurs règles                             | [Base de données](docs/BASE-DE-DONNEES.md)       |
| Les échanges entre le navigateur et le serveur         | [API](docs/API.md)                               |
| Modifier le code                                       | [Développement](docs/DEVELOPPEMENT.md)           |
| Signaler une faille                                    | [SECURITY.md](SECURITY.md)                       |
| Ce qui a changé                                        | [CHANGELOG.md](CHANGELOG.md)                     |

**Pour un examen du code**, l'ordre conseillé est : Architecture, Sécurité, puis le dossier `server/http/` et `server/security/`.

## Essayer en deux minutes

Il faut [Node.js](https://nodejs.org) 22.18 ou plus récent.

```sh
npm ci --ignore-scripts
npm run build
npm run demo -- essai                 # données fictives
CNL_DATA_DIR=essai npm start          # http://localhost:8080
```

Identifiant `demo`, mot de passe `Essai-CNL-2026`. Sous PowerShell, la dernière ligne s'écrit `$env:CNL_DATA_DIR='essai'; npm start`.

## Vérifier

```sh
npm run check       # types, style, code inutile
npm test            # serveur
npm run test:e2e    # parcours dans un vrai navigateur (après npm run build)
npm audit           # failles connues des bibliothèques
```

Les mêmes vérifications tournent à chaque modification sur GitHub Actions, avec une installation complète sur un vrai Windows.

## Droits

Code propriétaire, tous droits réservés. Les bibliothèques utilisées gardent leur propre licence, reproduite dans `LICENCES-TIERCES.txt` à chaque construction.
