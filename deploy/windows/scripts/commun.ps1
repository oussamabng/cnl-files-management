# Ce que partagent l'installation, la désinstallation et les outils.
$Programme = Join-Path $env:ProgramFiles 'CNL Drive'
$Racine = Join-Path $env:ProgramData 'CNL Drive'
$Reglages = Join-Path $Racine 'reglages.env'
$MenuDemarrer = Join-Path ([Environment]::GetFolderPath('CommonPrograms')) 'CNL Drive'
$Tache = 'CNL Drive'

function Write-Titre([string] $Texte) { Write-Host "`n=== $Texte ===`n" -ForegroundColor Cyan }
function Write-Etape([string] $Texte) { Write-Host "- $Texte" }

# Sans la marque d'ordre des octets que PowerShell 5 ajoute, et que Node.js lirait comme une partie du premier nom.
function Write-Texte([string] $Chemin, [string[]] $Lignes) {
  [IO.File]::WriteAllLines($Chemin, $Lignes, (New-Object Text.UTF8Encoding $false))
}

function Assert-Administrateur {
  $moi = New-Object Security.Principal.WindowsPrincipal ([Security.Principal.WindowsIdentity]::GetCurrent())
  if (-not $moi.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { throw "Cette action demande les droits d'administrateur." }
}

function Get-Reglage([string] $Nom) {
  $ligne = Get-Content -LiteralPath $Reglages -Encoding UTF8 | Where-Object { $_ -match "^\s*$Nom\s*=" } | Select-Object -Last 1
  if ($ligne) { ($ligne -split '=', 2)[1].Trim().Trim('"') }
}
function Get-Port { $port = Get-Reglage 'CNL_PORT'; if ($port) { [int] $port } else { 8080 } }
function Test-Https { [bool] ((Get-Reglage 'CNL_TLS_PFX') -or (Get-Reglage 'CNL_TLS_CERT')) }
function Get-Adresse([string] $Hote) {
  $port = Get-Port
  if (Test-Https) { "https://$Hote$(if ($port -ne 443) { ":$port" })" } else { "http://$Hote$(if ($port -ne 80) { ":$port" })" }
}

function Invoke-CnlDrive([string] $Commande) {
  Push-Location $Programme
  try { & "$Programme\node.exe" server.mjs $Commande --config $Reglages } finally { Pop-Location }
}

function Stop-CnlDrive {
  if (Get-ScheduledTask -TaskName $Tache -ErrorAction SilentlyContinue) {
    Disable-ScheduledTask -TaskName $Tache | Out-Null # sinon elle le relancerait pendant la copie
    Stop-ScheduledTask -TaskName $Tache
  }
  # Seulement notre moteur, jamais le Node.js d'un autre logiciel.
  Get-Process -Name node -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq "$Programme\node.exe" } | Stop-Process -Force
  Start-Sleep -Milliseconds 500
}

# Le serveur écoute-t-il ? Une connexion suffit : avec HTTPS, le certificat peut être au nom de l'ordinateur et non « localhost ».
function Wait-CnlDrive {
  $port = Get-Port
  foreach ($essai in 1..60) {
    $client = New-Object Net.Sockets.TcpClient
    try { $client.Connect('127.0.0.1', $port); return } catch { Start-Sleep -Milliseconds 500 } finally { $client.Dispose() }
  }
  throw "Le serveur ne répond pas sur le port $port. Regardez le dossier « $Racine\data\journaux », ou choisissez un autre port : installer.ps1 -Port 8081"
}
