# Sécurité

Ce document décrit ce que l'application protège, comment, et **ce qu'elle ne protège pas**. Chaque protection renvoie au code et au test qui la vérifie.

- [Ce qui est protégé, et contre qui](#ce-qui-est-protégé-et-contre-qui)
- [Protections](#protections)
- [Limites connues](#limites-connues)
- [À la charge de l'institution](#à-la-charge-de-linstitution)
- [Liste de contrôle](#liste-de-contrôle-avant-la-mise-en-service)
- [Refaire les vérifications](#refaire-les-vérifications)

## Ce qui est protégé, et contre qui

**À protéger** : les documents, les comptes, le journal d'activité, et la disponibilité du service.

| Menace étudiée                                     | Réponse principale                                                                         |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Une personne du réseau sans compte                 | Connexion obligatoire, essais limités, pare-feu limité au réseau local                     |
| Un employé qui veut plus de droits                 | Droits vérifiés par le serveur à chaque demande ; personne ne donne un droit qu'il n'a pas |
| Un document ou une sauvegarde piégés               | Types refusés, jamais exécutés, contrôle complet avant import                              |
| Un site malveillant visité par un employé connecté | Contrôle de l'origine, cookie `SameSite=Strict`, contrôle du nom du serveur                |
| Une panne, une coupure, une erreur                 | Transactions, corbeille, sauvegardes relues et vérifiées                                   |
| Une personne qui nie ce qu'elle a fait             | Journal que l'application ne peut pas modifier                                             |

**Hors du modèle** : une personne qui a les droits d'administrateur Windows sur l'ordinateur principal, ou qui emporte son disque. Aucune application ne peut s'en protéger seule : voir [Limites connues](#limites-connues).

## Protections

Les tests cités sont dans [tests/server/security.test.ts](../tests/server/security.test.ts), sauf indication contraire.

### Comptes et connexion

| Protection                                                                                                                                                                           | Code                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| Mots de passe enregistrés avec scrypt (N = 2¹⁵, r = 8, p = 3) et un sel par personne. Ceux de l'ancienne version (bcrypt) sont convertis à la première connexion                     | [passwords.ts](../server/security/passwords.ts)     |
| 10 caractères au minimum ; refus des mots courants, des suites, du nom et de l'identifiant. Pas de règle « une majuscule, un chiffre », qui donne des mots de passe prévisibles      | [password-policy.ts](../shared/password-policy.ts)  |
| Un mot de passe donné par quelqu'un d'autre, ou trop faible, doit être changé avant toute autre action                                                                               | [server.ts](../server/http/server.ts)               |
| Après 5 erreurs sur un compte, ou 30 depuis un ordinateur : attente de 30 secondes, doublée à chaque erreur, 15 minutes au plus. Les essais envoyés en même temps sont comptés aussi | [login-guard.ts](../server/security/login-guard.ts) |
| Même réponse et même durée de calcul pour un identifiant inconnu et un mauvais mot de passe                                                                                          | [session.ts](../server/routes/session.ts)           |
| Première ouverture protégée par un code aléatoire, lisible seulement sur l'ordinateur principal                                                                                      | [setup-code.ts](../server/security/setup-code.ts)   |

### Sessions

- Clé aléatoire de 256 bits ; la base ne garde que son empreinte.
- Cookie `HttpOnly`, `SameSite=Strict`, et `Secure` avec le préfixe `__Host-` en HTTPS.
- 12 heures, ou 30 jours avec « Rester connecté » (réglable).
- Fermées sur le serveur à la déconnexion, au changement de mot de passe (sauf la session en cours) et à la suppression du compte.

Code : [sessions.ts](../server/security/sessions.ts).

### Droits

- Chaque route déclare qui peut l'utiliser ; il n'y a pas de valeur par défaut ([router.ts](../server/http/router.ts)).
- Les droits sont relus dans la base à chaque demande : un droit retiré l'est tout de suite.
- Nul ne peut modifier, supprimer ou changer le mot de passe de quelqu'un qui a plus de droits que lui, ni donner un droit qu'il n'a pas ([access.ts](../server/security/access.ts)).
- Il reste toujours au moins un super administrateur.
- Importer des données et supprimer une sauvegarde sont réservés aux super administrateurs.

### Échanges avec le navigateur

| Protection                                                                                            | Contre                                                      |
| ----------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| En-tête `x-cnl-drive` exigé, `Origin` et `Sec-Fetch-Site` contrôlés pour toute modification           | Demandes envoyées depuis un autre site (CSRF)               |
| Nom du serveur contrôlé (`Host`)                                                                      | Site qui se fait passer pour le serveur (« DNS rebinding ») |
| `Content-Security-Policy` : scripts de ce serveur seulement ; aucun cadre ; aucune source extérieure  | Scripts injectés (XSS), détournement de clic                |
| React échappe tout le texte affiché ; pas de `dangerouslySetInnerHTML` avec des données               | Scripts injectés                                            |
| `nosniff`, `X-Frame-Options`, `Referrer-Policy`, `Cross-Origin-Resource-Policy`, `Permissions-Policy` | Fuites et détournements divers                              |
| TLS 1.2 au minimum et `Strict-Transport-Security` quand HTTPS est réglé                               | Écoute du réseau                                            |

### Données reçues

- Toutes les requêtes SQL ont des paramètres séparés. Les seuls textes ajoutés aux requêtes sont des constantes du code (nom de table, ordre de tri choisi dans une liste).
- Tout champ passe par [validate.ts](../server/validate.ts) : type, longueur, caractères.
- Aucun chemin venant du réseau n'est utilisé sur le disque. Les documents portent un nom choisi par le serveur ; les pages et les sauvegardes sont cherchées dans une liste.
- Tailles limitées : 2 Mo pour une demande, 500 Mo pour un document (réglable). 200 Mo restent toujours libres sur le disque.

### Documents

- Les programmes et les scripts sont refusés d'après leur extension (`.exe`, `.bat`, `.js`, `.lnk`…).
- HTML et SVG ne sont jamais affichés, seulement téléchargés. Les autres documents ouverts seuls le sont dans un cadre `sandbox`, sans script. Exception : les PDF, que le lecteur du navigateur refuse d'ouvrir ainsi.
- Une sauvegarde importée est contrôlée en entier avant tout changement : format, comptes, coût des mots de passe, taille réelle, empreinte SHA-256 de chaque document. Test : [backups.test.ts](../tests/server/backups.test.ts).

### Journal d'activité

- Connexions, lectures, téléchargements, modifications, comptes, rôles, sauvegardes : qui, quand, depuis quel ordinateur.
- La base elle-même refuse de modifier une ligne, ou d'en effacer une de moins d'un an, même si l'application le demande ([migrations.ts](../server/db/migrations.ts)).
- Gardé deux ans par défaut, un an au minimum. Un même document relu par la même personne donne une seule ligne toutes les 10 minutes.
- Les erreurs montrent une référence à l'écran ; le détail reste dans le journal technique, sans mot de passe ni contenu de document.

### Installation

- Le serveur tourne sous « Service local », un compte sans droit d'administrateur, qui ne peut pas modifier le programme.
- Le dossier des données est fermé aux autres comptes de l'ordinateur.
- Le pare-feu n'ouvre qu'un port, à un seul programme, pour le réseau local.

Vérifié sur un vrai Windows à chaque modification : [installation.ps1](../tests/windows/installation.ps1).

### Fabrication

- 5 bibliothèques pour le serveur, versions fixées par `package-lock.json`, installées sans exécuter leurs scripts.
- `npm audit` à chaque modification. Entre deux modifications, le relancer chaque mois : `npm audit`, puis `npm update` si besoin.
- Le moteur Node.js du ZIP est comparé à l'empreinte publiée par nodejs.org.
- Les actions GitHub sont désignées par leur empreinte, avec un accès en lecture seule au dépôt.

## Limites connues

À lire avant de décider d'un déploiement.

1. **HTTP par défaut.** Sans certificat, les mots de passe et les documents circulent en clair sur le réseau du bureau. « Paramètres » le signale. Voir [HTTPS](INSTALLATION.md#https).
2. **Pas de chiffrement sur le disque.** La base, les documents et les sauvegardes sont lisibles par qui emporte le disque. Activer BitLocker sur l'ordinateur principal et sur les disques de sauvegarde.
3. **Une sauvegarde contient tout**, y compris les comptes et les empreintes des mots de passe. Elle doit être rangée comme les originaux. Le droit « Gérer les sauvegardes et les paramètres » donne donc accès à tous les documents. En revanche, elle ne contient pas le journal d'activité : l'exporter à part.
4. **Pas de confidentialité par dossier.** Une personne qui peut consulter les fichiers les voit tous. Des documents réservés à quelques personnes ne doivent pas être mis dans l'application.
5. **Un administrateur de Windows peut tout faire** sur l'ordinateur principal, y compris modifier la base et donc le journal. Pour une preuve plus forte, exporter régulièrement le journal vers un endroit qu'il ne contrôle pas.
6. **Pas d'antivirus intégré.** Le refus se fait sur l'extension : un document Word avec des macros est accepté. L'antivirus de chaque ordinateur reste nécessaire.
7. **Pas de double authentification**, ni de lien avec un annuaire (Active Directory).
8. **Un compte peut être ralenti volontairement** : quelqu'un du réseau qui se trompe exprès sur un identifiant le fait attendre, 15 minutes au plus. C'est le prix de la protection contre les essais. Les tentatives sont dans le journal.
9. **Styles en ligne permis** par la politique de contenu (`style-src 'unsafe-inline'`), nécessaires aux composants d'interface. Les scripts en ligne restent interdits.
10. **Pas de protection contre une saturation volontaire** du serveur depuis le réseau local.
11. **Aucun audit extérieur n'a encore eu lieu.** Les vérifications ont été faites par les auteurs et par des tests automatiques.

## À la charge de l'institution

L'application donne des moyens ; la conformité dépend aussi de l'organisation. Points à faire vérifier par le responsable de la sécurité et le service juridique :

- la loi 18-07 sur la protection des données à caractère personnel, dans sa version en vigueur : formalités auprès de l'ANPDP, information des personnes, durées de conservation ;
- le Référentiel national de sécurité de l'information (RNSI) ;
- les règles d'archivage et le classement éventuel des documents.

Ce document n'est pas une attestation de conformité à ces textes.

## Liste de contrôle avant la mise en service

- [ ] Empreinte du ZIP vérifiée
- [ ] Ordinateur principal dans une pièce fermée, Windows à jour, antivirus actif, BitLocker activé
- [ ] HTTPS réglé, avec un certificat de l'institution
- [ ] Sauvegardes sur un autre disque, et une copie dans un autre bâtiment
- [ ] Restauration essayée une fois ([comment](EXPLOITATION.md#essayer-une-restauration))
- [ ] Deux super administrateurs, pas plus, chacun avec son propre compte
- [ ] Un compte par personne, jamais partagé ; rôles limités au nécessaire
- [ ] Données de l'ancienne version reprises et vérifiées, puis ancien serveur arrêté
- [ ] Personne désignée pour relire le journal et installer les mises à jour

## Refaire les vérifications

```sh
npm ci --ignore-scripts
npm audit                                    # failles connues
npm run check                                # types et erreurs courantes
node --test tests/server/security.test.ts    # protections décrites ici
npm run build && npm run test:e2e            # avec la politique de contenu active
```
