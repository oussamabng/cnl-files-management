# Installation

- [Ce qu'il faut](#ce-quil-faut)
- [Installer sur Windows](#installer-sur-windows)
- [Connecter les autres ordinateurs](#connecter-les-autres-ordinateurs)
- [Reprendre l'ancienne version](#reprendre-lancienne-version)
- [Mettre à jour](#mettre-à-jour)
- [HTTPS](#https)
- [Linux](#linux)
- [Retirer l'application](#retirer-lapplication)

## Ce qu'il faut

**Un ordinateur principal**, allumé pendant les heures de travail :

- Windows 10, 11 ou Windows Server 2016 et plus, 64 bits (ou Linux) ;
- 4 Go de mémoire ;
- un disque assez grand : la place des documents, plus trois fois cette place si les sauvegardes automatiques restent sur le même disque ;
- une adresse IP qui ne change pas (réservée sur le routeur, ou fixée dans Windows).

**Les autres ordinateurs** : seulement un navigateur, sur le même réseau. Chrome ou Edge, version 109 ou plus récente. Sous Windows 7 et 8.1, Chrome 109 est la dernière version disponible et convient ; ces systèmes ne reçoivent plus de corrections de sécurité, il vaut mieux les remplacer. Firefox n'a pas été essayé.

Aucun ordinateur n'a besoin d'internet, ni pendant l'installation, ni après.

## Installer sur Windows

### 1. Vérifier le fichier

Le fichier ZIP est livré avec son empreinte (`.sha256`). Dans PowerShell :

```powershell
Get-FileHash .\CNL-Drive-4.0.0-windows-x64.zip
```

Le résultat doit être identique au contenu du fichier `.sha256`, transmis par un autre moyen que le ZIP.

### 2. Lancer l'installation

1. Clic droit sur le ZIP, « Extraire tout ».
2. Double-clic sur `Installer.cmd`, puis « Oui ».
3. Si l'ancienne version est trouvée, l'installation propose de reprendre ses données ([détails](#reprendre-lancienne-version)).
4. La page de CNL Drive s'ouvre. Le code d'installation est déjà rempli.
5. Créer le compte du premier administrateur, ou choisir « J'ai une sauvegarde ».

Le ZIP ne contient pas d'installateur `.exe`. Il contient en revanche `node.exe`, le moteur officiel de Node.js, qui fait fonctionner le serveur. Son empreinte est comparée à celle publiée par nodejs.org quand le ZIP est fabriqué ([scripts/package-windows.mjs](../scripts/package-windows.mjs)).

### Ce que l'installation change sur l'ordinateur

| Élément                       | Où                           | Pourquoi                                                                                          |
| ----------------------------- | ---------------------------- | ------------------------------------------------------------------------------------------------- |
| Programme                     | `C:\Program Files\CNL Drive` | Lecture seule pour les utilisateurs                                                               |
| Données                       | `C:\ProgramData\CNL Drive`   | Fermé à tous, sauf aux administrateurs, au système et au service                                  |
| Tâche planifiée « CNL Drive » | Planificateur de tâches      | Démarre avec Windows et relance le serveur s'il s'arrête, sous le compte limité « Service local » |
| Règle « CNL Drive »           | Pare-feu Windows             | Ouvre le port choisi, au réseau local seulement                                                   |
| Raccourcis                    | Bureau et menu Démarrer      | Ouvrir l'application, outils de l'administrateur                                                  |

### Options

Dans une fenêtre PowerShell ouverte en administrateur, depuis le dossier extrait :

```powershell
powershell -ExecutionPolicy Bypass -File .\scripts\installer.ps1 -Port 8081 -Sauvegardes 'E:\Sauvegardes CNL'
```

| Option         | Rôle                                                                                             | Sans l'option                               |
| -------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `-Port`        | Port de l'adresse                                                                                | 8080                                        |
| `-Sauvegardes` | Dossier des sauvegardes, **de préférence sur un autre disque**                                   | `C:\ProgramData\CNL Drive\data\sauvegardes` |
| `-Reseau`      | Adresses autorisées par le pare-feu, par exemple `10.31.0.0/16` si le bureau a plusieurs réseaux | `LocalSubnet` (le même réseau)              |
| `-Silencieux`  | Aucune question ; l'ancienne version n'est pas reprise                                           |                                             |

`-Sauvegardes` réserve le dossier aux administrateurs et au service : donnez un dossier à part, pas la racine d'un disque.

Les autres réglages (taille des fichiers, durée des connexions, HTTPS…) sont dans `C:\ProgramData\CNL Drive\reglages.env`. Ils sont tous décrits dans [.env.example](../.env.example).

## Connecter les autres ordinateurs

À la fin, l'installation affiche l'adresse à taper, par exemple `http://192.168.1.20:8080`. Elle est aussi dans « Paramètres ».

1. Sur l'autre ordinateur, ouvrir Chrome ou Edge.
2. Taper l'adresse complète, avec `http://`.
3. L'enregistrer dans les favoris, ou créer un raccourci sur le bureau.

Si la page ne s'ouvre pas : voir [Dépannage](EXPLOITATION.md#dépannage).

## Reprendre l'ancienne version

À faire **sur l'ordinateur où l'ancienne version fonctionne** : ses données sont dans une base PostgreSQL de cet ordinateur.

Il n'est pas nécessaire de savoir où elle est. L'application la cherche dans cet ordre :

1. le démarrage automatique de Windows, qui contient le chemin de l'ancienne version ;
2. le Bureau, les Documents et les Téléchargements de chaque compte, puis la racine des disques ;
3. si rien n'est trouvé, tous les disques.

Elle montre ce qu'elle a trouvé (nombre de fichiers, de dossiers, de comptes) et demande une confirmation.

- L'ancienne version est lue sans être modifiée : une transaction en lecture seule pour la base, une simple copie pour les documents. Elle peut continuer à servir.
- Les identifiants et les mots de passe restent les mêmes. Une personne dont le mot de passe est trop faible en choisit un autre à sa première connexion.
- Les documents dont le fichier avait déjà disparu sont repris avec leurs informations, et signalés.
- L'opération peut être recommencée : ce qui est déjà copié ne l'est pas deux fois.

Pour la relancer plus tard : menu Démarrer, **CNL Drive**, « Reprendre l'ancien CNL Drive ». Pour indiquer le dossier soi-même :

```powershell
cd 'C:\Program Files\CNL Drive'
.\node.exe server.mjs import-legacy --dir 'D:\cnl-files-management' --config 'C:\ProgramData\CNL Drive\reglages.env'
```

**Si le nouveau serveur est un autre ordinateur** : installer CNL Drive sur l'ancien, reprendre les données, télécharger une sauvegarde, puis la choisir à la première ouverture sur le nouveau (« J'ai une sauvegarde »).

**Avant de retirer l'ancienne version** : comparer le nombre de fichiers, ouvrir quelques documents, et garder une copie de l'ancien ordinateur quelques semaines.

## Mettre à jour

Extraire le nouveau ZIP et lancer `Installer.cmd`, comme la première fois. L'installation fait d'abord une sauvegarde vérifiée. Si cette sauvegarde échoue, rien n'est changé. Les données et les réglages sont gardés.

Prévenir les personnes connectées : l'application s'arrête environ une minute.

Pour revenir à la version précédente : la réinstaller, puis importer la sauvegarde faite avant la mise à jour. Une ancienne version refuse d'ouvrir des données plus récentes qu'elle, plutôt que de risquer de les abîmer.

## HTTPS

Sans HTTPS, les mots de passe et les documents circulent en clair sur le réseau du bureau. **HTTPS est recommandé pour un usage officiel**, et nécessaire si d'autres personnes peuvent brancher un appareil sur ce réseau.

Il faut un certificat au nom du serveur, délivré par l'autorité de certification de l'institution, que les ordinateurs du domaine reconnaissent déjà.

1. Copier le certificat (`.pfx`) dans `C:\ProgramData\CNL Drive`, un dossier déjà protégé.
2. Ajouter dans `reglages.env`, ouvert en administrateur :

   ```ini
   CNL_PORT=443
   CNL_ALLOWED_HOSTS=cnl-drive.wilaya.local
   CNL_TLS_PFX=C:\ProgramData\CNL Drive\certificat.pfx
   CNL_TLS_PASSPHRASE="mot de passe du certificat"
   ```

3. Relancer `Installer.cmd`, qui met à jour le pare-feu et les raccourcis.
4. Ouvrir `https://cnl-drive.wilaya.local`.

Si un fichier de certificat manque ou ne peut pas être lu, le serveur refuse de démarrer : il ne revient jamais à HTTP sans le dire. À noter : la date de fin du certificat est à surveiller, l'application ne prévient pas.

## Linux

Il faut Node.js 22.18 ou plus récent.

```sh
npm ci --ignore-scripts && npm run build
sudo useradd --system --home /var/lib/cnl-drive cnl-drive
sudo mkdir -p /opt/cnl-drive && sudo cp -r dist/* /opt/cnl-drive/
sudo mkdir -p /opt/cnl-drive/node_modules && sudo cp -r node_modules/better-sqlite3 /opt/cnl-drive/node_modules/
sudo cp .env.example /etc/cnl-drive.env      # puis CNL_DATA_DIR=/var/lib/cnl-drive
sudo chown root:cnl-drive /etc/cnl-drive.env && sudo chmod 640 /etc/cnl-drive.env
sudo cp deploy/linux/cnl-drive.service /etc/systemd/system/
sudo systemctl enable --now cnl-drive
sudo journalctl -u cnl-drive                 # adresse et code d'installation
```

Si `CNL_BACKUP_DIR` est hors de `/var/lib/cnl-drive`, ajouter `ReadWritePaths=<dossier>` au service. Cette installation est moins essayée que celle de Windows : seuls le serveur et ses tests tournent sur Linux à chaque modification.

## Retirer l'application

Menu Démarrer, **CNL Drive**, « Retirer CNL Drive ». Le programme, la tâche, la règle du pare-feu et les raccourcis sont retirés. **Les données et les sauvegardes restent** dans `C:\ProgramData\CNL Drive` : une nouvelle installation les retrouve.

Pour effacer aussi les données, supprimer ce dossier soi-même, après avoir vérifié qu'une sauvegarde existe ailleurs.
