# Essaie la vraie installation sur un vrai Windows (lancé par GitHub Actions, en administrateur).
param([Parameter(Mandatory)] [string] $Paquet)
$ErrorActionPreference = 'Stop'
$adresse = 'http://localhost:8080'
$racine = "$env:ProgramData\CNL Drive"
$entetes = @{ 'x-cnl-drive' = '1' }
function Confirm-Que([bool] $Vrai, [string] $Quoi) {
  if (-not $Vrai) { throw "ÉCHEC : $Quoi" }
  Write-Host "ok : $Quoi" -ForegroundColor Green
}
function Install([hashtable] $Options = @{}) { & "$dossier\scripts\installer.ps1" -Silencieux @Options }

$travail = Join-Path $env:TEMP 'essai-cnl-drive'
Expand-Archive -Path $Paquet -DestinationPath $travail -Force
$dossier = (Get-ChildItem $travail -Directory)[0].FullName

Install
Confirm-Que ((Invoke-RestMethod "$adresse/api/health").ok) 'le serveur répond'
Confirm-Que ((Invoke-WebRequest $adresse -UseBasicParsing).Content -match 'CNL Drive') 'la page s''affiche'
$tache = Get-ScheduledTask -TaskName 'CNL Drive'
Confirm-Que ($tache.State -eq 'Running') 'la tâche est en cours'
$moteur = Get-CimInstance Win32_Process -Filter "Name='node.exe'" | Where-Object { $_.ExecutablePath -eq "$env:ProgramFiles\CNL Drive\node.exe" }
$compte = (Invoke-CimMethod -InputObject $moteur -MethodName GetOwnerSid).Sid
Confirm-Que ($compte -eq 'S-1-5-19') "le serveur tourne sous le compte limité SERVICE LOCAL ($compte)"
$droits = (Get-Acl "$racine\data").Access | ForEach-Object { $_.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value } | Sort-Object -Unique
Confirm-Que (($droits -join ' ') -eq 'S-1-5-18 S-1-5-19 S-1-5-32-544') "les données sont fermées aux autres comptes ($droits)"
$filtre = Get-NetFirewallRule -Name 'CNL Drive' | Get-NetFirewallAddressFilter
Confirm-Que ($filtre.RemoteAddress -eq 'LocalSubnet') 'le pare-feu n''ouvre qu''au réseau local'

$code = (Get-Content "$racine\data\code-installation.txt" -Raw).Trim()
$compte = @{ code = $code; firstName = 'Amina'; lastName = 'Benali'; email = 'a.benali'; password = 'Trois-mots-rares' } | ConvertTo-Json
Invoke-RestMethod "$adresse/api/setup" -Method Post -Headers $entetes -Body $compte -SessionVariable session | Out-Null
$document = $entetes + @{ 'x-document' = [uri]::EscapeDataString('{"name":"Été.txt"}') }
Invoke-RestMethod "$adresse/api/files" -Method Post -Headers $document -Body 'contenu' -WebSession $session | Out-Null
Confirm-Que ((Invoke-RestMethod "$adresse/api/files" -WebSession $session).total -eq 1) 'un document est ajouté'

Install @{ Port = 8081; Sauvegardes = "$env:SystemDrive\Sauvegardes CNL" }
$adresse = 'http://localhost:8081'
Confirm-Que ((Invoke-RestMethod "$adresse/api/files" -WebSession $session).total -eq 1) 'une mise à jour garde les données, avec un autre port'
Confirm-Que (@(Get-ChildItem "$racine\data\sauvegardes" -Filter *.zip).Count -eq 1) 'une sauvegarde est faite avant la mise à jour'
$etat = Invoke-RestMethod "$adresse/api/backups" -WebSession $session
Confirm-Que ($etat.dir -eq "$env:SystemDrive\Sauvegardes CNL") 'le dossier des sauvegardes est changé'

# Le serveur s'arrête tout seul (panne) : Windows le relance.
Stop-Process -Name node -Force -ErrorAction SilentlyContinue
$reparti = $false
foreach ($essai in 1..45) {
  Start-Sleep 2
  try { if ((Invoke-RestMethod "$adresse/api/health").ok) { $reparti = $true; break } } catch { }
}
Confirm-Que $reparti 'après une panne, le serveur redémarre tout seul'

& "$env:ProgramFiles\CNL Drive\scripts\desinstaller.ps1" -Silencieux
Confirm-Que (-not (Test-Path "$env:ProgramFiles\CNL Drive")) 'le programme est retiré'
Confirm-Que (Test-Path "$racine\data\cnl-drive.db") 'les données sont gardées'
