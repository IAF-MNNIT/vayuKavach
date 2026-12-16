# Restores a backup made by scripts\backup.ps1. REPLACES all current data with the backup: records, photos, accounts,
# administrators, settings and the activity log.
#   1. backs up the present data first, so that the step can be undone
#   2. stops the API, replaces the database and the photos
#   3. brings the database up to date (a backup of an older version works too) and starts the API again
# Everybody signs in again afterwards. Phones notice the restore and download the data from the start.
# usage: powershell -ExecutionPolicy Bypass -File scripts\restore.ps1 backups\<date-time> [-Yes]
#   -Yes skips the confirmation question (for scripts)
param([Parameter(Mandatory = $true)][string]$Dir, [switch]$Yes)
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
if (-not (Test-Path "$Dir\vayu-db.archive.gz")) { throw "No vayu-db.archive.gz in $Dir" }
# a damaged file must be noticed before anything is deleted
cmd /c "docker compose exec -T mongo gzip -t < ""$Dir\vayu-db.archive.gz"""
if ($LASTEXITCODE) { throw "The backup is damaged (or the database is not running): nothing was changed." }
if (-not $Yes) {
  $answer = Read-Host "This replaces ALL current data with the backup in $Dir. Type YES to continue"
  if ($answer -ne "YES") { Write-Host "Cancelled."; exit 1 }
}
Write-Host "Present data:"
& "$PSScriptRoot\backup.ps1"
# JavaScript for the database, run as its root user
# (no double quotes or spaces in the script: Windows PowerShell 5.1 passes them to programs unreliably)
$rootPw = (docker compose exec -T mongo printenv MONGO_INITDB_ROOT_PASSWORD).Trim()
function Invoke-Js([string]$js, [string]$what) {
  docker compose exec -T mongo mongosh --quiet --norc --username root --password $rootPw --authenticationDatabase admin --eval $js | Out-Null
  if ($LASTEXITCODE) { throw $what }
}

docker compose stop api
if ($LASTEXITCODE) { throw "Could not stop the API: nothing was changed." }
# the whole database goes, not just the collections in the backup: what a newer version added must not stay behind
Invoke-Js "db.getSiblingDB('vayu').dropDatabase()" "Could not empty the database"
# (the password variable is expanded inside the mongo container; generated passwords are letters and digits only)
cmd /c "docker compose exec -T mongo sh -c ""mongorestore --quiet --username root --password `$MONGO_INITDB_ROOT_PASSWORD --authenticationDatabase admin --nsInclude vayu.* --archive --gzip"" < ""$Dir\vayu-db.archive.gz"""
if ($LASTEXITCODE) { throw "Database restore failed. The API is stopped. The data from before is in the newest folder in backups." }
# new epoch: every phone throws its copy away and syncs from the start
Invoke-Js "db.getSiblingDB('vayu').meta.updateOne({_id:'epoch'},{`$set:{value:require('crypto').randomBytes(8).toString('hex')}},{upsert:true})" "Could not set a new epoch"
if (Test-Path "$Dir\api-data.tar.gz") { cmd /c "docker compose run --rm -T --no-deps api tar xzf - -C /data < ""$Dir\api-data.tar.gz"""; if ($LASTEXITCODE) { throw "Photo restore failed" } }
docker compose run --rm migrate
if ($LASTEXITCODE) { throw "The database could not be brought up to date: see the message above. The API is stopped." }
docker compose start api
if ($LASTEXITCODE) { throw "Could not start the API" }
Write-Host "Restored from $Dir. Everybody signs in again; phones download the data again at their next sync."
