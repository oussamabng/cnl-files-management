<#
  Retire CNL Drive de cet ordinateur. Les données et les sauvegardes ne sont jamais effacées :
  elles restent dans C:\ProgramData\CNL Drive, et une nouvelle installation les retrouve.
#>
[CmdletBinding()]
param([switch] $Silencieux)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\commun.ps1"
Assert-Administrateur
if (-not $Silencieux -and (Read-Host 'Retirer CNL Drive de cet ordinateur ? Les données sont gardées. [o/N]') -notmatch '^\s*o') { return }

Stop-CnlDrive
Unregister-ScheduledTask -TaskName $Tache -Confirm:$false -ErrorAction SilentlyContinue
Remove-NetFirewallRule -Name $Tache -ErrorAction SilentlyContinue
$bureau = [Environment]::GetFolderPath('CommonDesktopDirectory')
foreach ($chemin in $MenuDemarrer, "$bureau\CNL Drive.url", $Programme) {
  if (Test-Path -LiteralPath $chemin) { Remove-Item -LiteralPath $chemin -Recurse -Force }
}
Write-Titre 'CNL Drive est retiré'
Write-Host "Les données sont toujours dans « $Racine »."
