# Changements

Les numéros de version suivent [SemVer](https://semver.org/lang/fr/).

## 4.0.0 (24 décembre 2026)

Réécriture complète. L'application est maintenant uniquement web : un serveur dans le bureau, un navigateur sur les autres ordinateurs.

### Ajouté

- Installation sur Windows par un fichier ZIP : le serveur démarre avec Windows, sous un compte limité.
- Reprise de l'ancienne version (Next.js et PostgreSQL), qui n'est jamais modifiée.
- Journal d'activité, avec export pour Excel.
- Sauvegarde automatique, relue et vérifiée ; import et export de toutes les données.
- Corbeille, recherche qui accepte les fautes de frappe, lecture des PDF dans l'application, taille du texte réglable.
- HTTPS (facultatif), service Linux.
- Documentation complète, tests automatiques du serveur, des écrans et de l'installation sur Windows.

### Sécurité

- Une personne qui gère les comptes ne peut plus modifier celui de quelqu'un qui a plus de droits qu'elle, ni donner un droit qu'elle n'a pas.
- Mots de passe de 10 caractères au minimum, enregistrés avec scrypt. Un mot de passe trop faible doit être changé à la connexion suivante.
- Essais de connexion limités, par compte et par ordinateur.
- Changer un mot de passe ferme les autres sessions.
- La première ouverture demande un code lisible seulement sur l'ordinateur principal.
- Les sauvegardes importées sont entièrement contrôlées, et réservées aux super administrateurs.

### Retiré

- PostgreSQL, Prisma et Next.js : une seule base SQLite, sans service à installer à côté.
