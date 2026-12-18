param(
    [Parameter(Mandatory=$true, Position=0)]
    [string]$Message,

    [Parameter(Position=1)]
    [ValidateSet("patch", "minor", "major")]
    [string]$Type = "patch"
)

$ErrorActionPreference = "Stop"

Write-Host "1/4 - Sauvegarde des fichiers modifiés ($Message)..." -ForegroundColor Cyan
git add .
git diff-index --quiet HEAD --
if ($LASTEXITCODE -ne 0) {
    git commit -m "$Message"
} else {
    Write-Host "Aucun fichier modifié avant incrémentation." -ForegroundColor DarkGray
}

Write-Host "2/4 - Incrémentation automatique de la version ($Type)..." -ForegroundColor Cyan
$newVersion = npm version $Type -m "Release %s - $Message"
Write-Host "Nouvelle version : $newVersion" -ForegroundColor Green

Write-Host "3/4 - Envoi du code et du tag sur GitHub..." -ForegroundColor Cyan
git push origin main --tags

Write-Host "4/4 - Compilation du .exe et publication sur GitHub Releases..." -ForegroundColor Cyan
npm run release

Write-Host "`nTerminé ! La version $newVersion est en ligne." -ForegroundColor Green