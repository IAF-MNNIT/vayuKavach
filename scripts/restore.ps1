# Restores a backup made by scripts\backup.ps1. REPLACES the current database with the backup.
# Phones notice the restore and download the data again (a new data epoch is set).
# usage: powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 backups\<date-time> [-Yes]
#   -Yes skips the confirmation question (for scripts)
param([Parameter(Mandatory = $true)][string]$Dir, [switch]$Yes)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path "$Dir\vayu-db.archive.gz")) { throw "No vayu-db.archive.gz in $Dir" }
if (-not $Yes) {
  $answer = Read-Host "This replaces ALL current data with the backup in $Dir. Type YES to continue"
  if ($answer -ne "YES") { Write-Host "Cancelled."; exit 1 }
}
# (the password variable is expanded inside the mongo container; generated passwords are letters and digits only)
cmd /c "docker compose exec -T mongo sh -c ""mongorestore --quiet --username root --password `$MONGO_INITDB_ROOT_PASSWORD --authenticationDatabase admin --nsInclude vayu.* --drop --archive --gzip"" < ""$Dir\vayu-db.archive.gz"""
if ($LASTEXITCODE) { throw "Database restore failed" }
# new epoch: every phone throws its copy away and syncs from the start
# (no double quotes or spaces in the script: Windows PowerShell 5.1 passes them to programs unreliably)
$js = "db.getSiblingDB('vayu').meta.updateOne({_id:'epoch'},{`$set:{value:require('crypto').randomBytes(8).toString('hex')}},{upsert:true})"
$rootPw = (docker compose exec -T mongo printenv MONGO_INITDB_ROOT_PASSWORD).Trim()
docker compose exec -T mongo mongosh --quiet --norc --username root --password $rootPw --authenticationDatabase admin --eval $js | Out-Null
if ($LASTEXITCODE) { throw "Could not set a new epoch" }
if (Test-Path "$Dir\api-data.tar.gz") { cmd /c "docker compose exec -T api tar xzf - -C /data < ""$Dir\api-data.tar.gz"""; if ($LASTEXITCODE) { throw "Photo restore failed" } }
docker compose restart api
Write-Host "Restored from $Dir. Phones will download the data again at their next sync."
