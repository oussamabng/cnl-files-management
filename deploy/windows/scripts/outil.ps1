# Lance une commande du serveur avec les droits d'administrateur, et laisse le temps de lire la réponse.
[CmdletBinding()]
param([Parameter(Mandatory)] [ValidateSet('import-legacy', 'reset-admin', 'backup', 'setup-code')] [string] $Commande)
$ErrorActionPreference = 'Stop'
. "$PSScriptRoot\commun.ps1"
Assert-Administrateur
Invoke-CnlDrive $Commande
