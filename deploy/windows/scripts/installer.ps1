<#
  Installe CNL Drive (ou le met à jour) sur l'ordinateur principal.
  - le programme dans C:\Program Files\CNL Drive (lecture seule pour tous) ;
  - les données dans C:\ProgramData\CNL Drive, accessibles aux seuls administrateurs et au service ;
  - le serveur démarre avec Windows, sous le compte limité « SERVICE LOCAL » ;
  - le pare-feu n'ouvre que le port choisi, et seulement au réseau du bureau.
  Peut être lancé plusieurs fois : les données et les réglages sont gardés.
#>
[CmdletBinding()]
param(
  # Port de l'adresse à taper dans le navigateur.
  [ValidateRange(1, 65535)] [int] $Port = 8080,
  # Qui peut se connecter : LocalSubnet (le même réseau), ou par exemple 10.31.0.0/16.
  [string] $Reseau = 'LocalSubnet',
  # Dossier des sauvegardes, de préférence sur un autre disque.
  [string] $Sauvegardes = '',
  # Ne pose aucune question et n'ouvre pas le navigateur.
  [switch] $Silencieux
)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\commun.ps1"
Assert-Administrateur

function Protect-Dossier([string] $Chemin) {
  # Identifiants fixes et non les noms, qui changent avec la langue de Windows :
  # S-1-5-18 Système, S-1-5-32-544 Administrateurs, S-1-5-19 Service local.
  & icacls.exe $Chemin /inheritance:r /grant:r '*S-1-5-18:(OI)(CI)F' '*S-1-5-32-544:(OI)(CI)F' '*S-1-5-19:(OI)(CI)M' /Q | Out-Null
  if ($LASTEXITCODE -ne 0) { throw "Les droits du dossier « $Chemin » n'ont pas pu être réglés." }
}

function Set-Reglage([string] $Nom, [string] $Valeur) {
  $lignes = @(Get-Content -LiteralPath $Reglages -Encoding UTF8 | Where-Object { $_ -notmatch "^\s*$Nom\s*=" })
  Write-Texte $Reglages ($lignes + "$Nom=$Valeur")
}

function Install-Tache {
  $action = New-ScheduledTaskAction -Execute "$Programme\node.exe" -Argument "server.mjs start --config `"$Reglages`"" -WorkingDirectory $Programme
  $compte = New-ScheduledTaskPrincipal -UserId 'S-1-5-19' -LogonType ServiceAccount -RunLevel Limited
  $options = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
    -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -Priority 4
  # Avec Windows, puis chaque minute : sans effet s'il tourne déjà, et le relance s'il s'est arrêté.
  $quand = (New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Minutes 1))
  Register-ScheduledTask -TaskName $Tache -Action $action -Trigger $quand -Principal $compte `
    -Settings $options -Description 'Serveur CNL Drive : documents du bureau, sur le réseau local.' -Force | Out-Null
}

function Install-Raccourcis {
  New-Item -ItemType Directory -Force -Path $MenuDemarrer | Out-Null
  $adresse = "[InternetShortcut]`r`nURL=$(Get-Adresse 'localhost')/`r`nIconIndex=0`r`nIconFile=$env:SystemRoot\System32\imageres.dll`r`n"
  $bureau = [Environment]::GetFolderPath('CommonDesktopDirectory')
  foreach ($dossier in $MenuDemarrer, $bureau) { [IO.File]::WriteAllText("$dossier\CNL Drive.url", $adresse) }
  $shell = New-Object -ComObject WScript.Shell
  foreach ($commande in Get-ChildItem "$Programme\outils" -Filter *.cmd) {
    $lien = $shell.CreateShortcut("$MenuDemarrer\$($commande.BaseName).lnk")
    $lien.TargetPath = $commande.FullName
    $lien.Save()
  }
}

# --- 1. Vérifications
$source = Split-Path $PSScriptRoot -Parent
if (-not (Test-Path "$source\server.mjs")) { throw "Le dossier d'installation n'est pas complet. Extrayez tout le fichier ZIP, puis recommencez." }
if (-not [Environment]::Is64BitOperatingSystem -or [Environment]::OSVersion.Version.Major -lt 10) {
  throw "L'ordinateur principal doit avoir Windows 10, 11 ou Windows Server 2016 (64 bits) ou plus récent. Les autres ordinateurs n'ont besoin que d'un navigateur."
}
if ($source -eq $Programme) { throw "Lancez l'installation depuis le dossier extrait du fichier ZIP, pas depuis « $Programme »." }
$miseAJour = Test-Path "$Programme\server.mjs"
Write-Titre $(if ($miseAJour) { 'Mise à jour de CNL Drive' } else { 'Installation de CNL Drive' })

# --- 2. Sauvegarde avant une mise à jour, puis arrêt
if ($miseAJour -and (Test-Path $Reglages)) {
  Write-Etape 'Sauvegarde des données avant la mise à jour'
  Invoke-CnlDrive backup
  if ($LASTEXITCODE -ne 0) { throw "La sauvegarde n'a pas réussi. Rien n'a été changé." }
}
Stop-CnlDrive

# --- 3. Programme
Write-Etape "Copie du programme dans « $Programme »"
if (Test-Path $Programme) { Remove-Item -LiteralPath $Programme -Recurse -Force }
New-Item -ItemType Directory -Force -Path $Programme | Out-Null
Copy-Item -Path "$source\*" -Destination $Programme -Recurse -Force
Get-ChildItem $Programme -Recurse -File | Unblock-File

# --- 4. Données et réglages
Write-Etape "Préparation du dossier des données « $Racine »"
New-Item -ItemType Directory -Force -Path "$Racine\data" | Out-Null
Protect-Dossier $Racine
if (-not (Test-Path $Reglages)) {
  Write-Texte $Reglages @(
    '# Réglages de CNL Drive. Toutes les possibilités sont dans « .env.example », à côté du programme.'
    '# Après un changement : redémarrez l''ordinateur, ou relancez l''installation.'
    "CNL_DATA_DIR=$Racine\data"
    "CNL_PORT=$Port"
  )
}
elseif ($PSBoundParameters.ContainsKey('Port')) { Set-Reglage 'CNL_PORT' $Port }
if ($Sauvegardes) {
  New-Item -ItemType Directory -Force -Path $Sauvegardes | Out-Null
  Protect-Dossier $Sauvegardes
  Set-Reglage 'CNL_BACKUP_DIR' $Sauvegardes
}

$occupe = Get-NetTCPConnection -State Listen -LocalPort (Get-Port) -ErrorAction SilentlyContinue | Select-Object -First 1
if ($occupe) {
  $autre = (Get-Process -Id $occupe.OwningProcess -ErrorAction SilentlyContinue).Name
  throw "Le port $(Get-Port) est déjà utilisé par « $autre ». Choisissez-en un autre : installer.ps1 -Port 8081"
}

# --- 5. Données de l'ancien CNL Drive (une seule fois, l'ancien n'est pas modifié)
if (-not $miseAJour -and -not $Silencieux) {
  Write-Etape "Recherche de l'ancien CNL Drive sur cet ordinateur"
  Invoke-CnlDrive import-legacy
  Write-Host "  (À refaire quand vous voulez : menu Démarrer, CNL Drive, « Reprendre l'ancien CNL Drive ».)"
}

# --- 6. Démarrage avec Windows, pare-feu, raccourcis
Write-Etape 'Démarrage du serveur'
Install-Tache
Remove-NetFirewallRule -Name $Tache -ErrorAction SilentlyContinue
New-NetFirewallRule -Name $Tache -DisplayName 'CNL Drive' -Direction Inbound -Action Allow -Protocol TCP -LocalPort (Get-Port) `
  -Program "$Programme\node.exe" -RemoteAddress $Reseau -Profile Domain, Private, Public | Out-Null
Install-Raccourcis
Start-ScheduledTask -TaskName $Tache
Wait-CnlDrive

# --- 7. Que faire maintenant
Write-Titre 'CNL Drive est prêt'
Write-Host 'Sur les autres ordinateurs du bureau, ouvrez le navigateur et tapez :'
foreach ($ip in Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -notmatch '^(127|169\.254)\.' }) {
  Write-Host "    $(Get-Adresse $ip.IPAddress)" -ForegroundColor Green
}
$page = "$(Get-Adresse 'localhost')/"
$fichierCode = "$Racine\data\code-installation.txt"
if (Test-Path $fichierCode) {
  $code = (Get-Content -LiteralPath $fichierCode -Raw).Trim()
  Write-Host "`nCode demandé à la première ouverture : " -NoNewline
  Write-Host $code -ForegroundColor Yellow
  $page += "#/installation?code=$code"
}
if (-not $Silencieux) { Start-Process $page }
