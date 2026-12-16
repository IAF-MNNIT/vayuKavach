# Backs up the database and the photos into backups\<date-time>\ (the server keeps running).
#   vayu-db.archive.gz   mongodump of the vayu database (records, accounts, administrators, activity log, settings)
#   api-data.tar.gz      the api-data volume (uploaded photos)
# Left out: who is signed in at the moment, and one-time passwords that are waiting. After a restore everybody signs in
# again, so a session that was ended in the meantime cannot come back to life.
# Copy the backups folder to another machine or disk: a backup on the same disk does not survive a disk failure. Keep a
# copy of .env in another safe place as well: without its AUDIT_SECRET a restored activity log cannot be verified.
# usage: powershell -ExecutionPolicy Bypass -File scripts\backup.ps1
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
$out = "backups\" + (Get-Date -Format 'yyyy-MM-dd_HHmmss')
New-Item -ItemType Directory -Force $out | Out-Null
# cmd.exe redirection keeps the bytes intact (PowerShell 5.1 redirection would re-encode them)
# (the password variable is expanded inside the mongo container; generated passwords are letters and digits only)
cmd /c "docker compose exec -T mongo sh -c ""mongodump --quiet --username root --password `$MONGO_INITDB_ROOT_PASSWORD --authenticationDatabase admin --db vayu --excludeCollection sessions --excludeCollection otpChallenges --archive --gzip"" > ""$out\vayu-db.archive.gz"""
if ($LASTEXITCODE) { throw "Database backup failed" }
cmd /c "docker compose exec -T api tar czf - -C /data . > ""$out\api-data.tar.gz"""
if ($LASTEXITCODE) { throw "Photo backup failed" }
foreach ($f in "vayu-db.archive.gz", "api-data.tar.gz") { if ((Get-Item "$out\$f").Length -eq 0) { throw "Backup FAILED: $f is empty" } }
Write-Host "Backup written to $out"
