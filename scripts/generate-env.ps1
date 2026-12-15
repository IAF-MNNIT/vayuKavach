# Creates .env next to docker-compose.yml: a copy of .env.example with long random secrets filled in.
# An existing .env is left unchanged, unless one of these options asks for a change:
#   -Update                  for an .env of an older version: adds the settings it does not have yet and sets the
#                            version to the one of this package. Values that are already there are kept.
#   -SupremeAdmin <mobile>   sets SUPREME_ADMIN_MOBILE_NUMBER (10 digits)
#   -Testing                 switches on docker-compose.testing.yml: every one-time password is 123456 and no SMS is
#                            sent. Never use it on a server with real data.
# usage: powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1 [-Update] [-SupremeAdmin 9876543210] [-Testing]
param([switch]$Update, [string]$SupremeAdmin = "", [switch]$Testing)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
if ($SupremeAdmin -and $SupremeAdmin -notmatch '^[6-9][0-9]{9}$') { throw "-SupremeAdmin needs a 10-digit mobile number" }
if (-not (Test-Path .env.example)) { throw ".env.example is missing: run this script in the complete Vayu Kavach folder" }
if ($Testing -and -not (Test-Path docker-compose.testing.yml)) { throw "This package has no docker-compose.testing.yml: it is meant for production only" }

$chars = [char[]]'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-Secret([int]$n) {
  $bytes = New-Object byte[] ($n * 2); $rng.GetBytes($bytes); $s = ''
  foreach ($b in $bytes) { if ($b -lt 248) { $s += $chars[$b % 62] }; if ($s.Length -ge $n) { break } } # 248 = 4 x 62: no bias
  if ($s.Length -lt $n) { return New-Secret $n }
  return $s
}
function Read-Lines([string]$file) {
  $list = New-Object Collections.Generic.List[string]
  foreach ($l in ([IO.File]::ReadAllText((Join-Path $root $file)).TrimEnd() -split "\r?\n")) { $list.Add($l) }
  return , $list # the comma keeps it a list: PowerShell would hand over a plain array
}
function Find-Key([string]$key) { for ($i = 0; $i -lt $lines.Count; $i++) { if ($lines[$i].StartsWith("$key=")) { return $i } }; return -1 }
function Get-Value([string]$key) { $i = Find-Key $key; if ($i -lt 0) { return '' }; return $lines[$i].Substring($key.Length + 1).Trim() }
function Set-Key([string]$key, [string]$value) { $i = Find-Key $key; if ($i -lt 0) { $lines.Add("$key=$value") } else { $lines[$i] = "$key=$value" } }

# the settings of this version with their default values
$defaults = [ordered]@{}
foreach ($l in (Read-Lines '.env.example')) { if ($l -cmatch '^([A-Z][A-Z0-9_]*)=(.*)$') { $defaults[$Matches[1]] = $Matches[2].Trim() } }
$now = Get-Date -Format 'yyyy-MM-dd HH:mm'
$said = New-Object Collections.Generic.List[string]

if (-not (Test-Path .env)) {
  $lines = Read-Lines '.env.example'
  $lines.Insert(0, "# Created by scripts\generate-env.ps1 on $now. Never share or commit this file.")
  Set-Key 'MONGO_ROOT_PASSWORD' (New-Secret 32)
  Set-Key 'MONGO_APP_PASSWORD' (New-Secret 32)
  Set-Key 'JWT_SECRET' (New-Secret 48)
  Set-Key 'AUDIT_SECRET' (New-Secret 48)
  Set-Key 'API_KEY' (New-Secret 32)
  $said.Add("Created .env with new random secrets.")
  $said.Add("Access key for the phones (Settings > Access key): $(Get-Value 'API_KEY')")
}
else {
  $lines = Read-Lines '.env'
  $missing = @($defaults.Keys | Where-Object { (Find-Key $_) -lt 0 })
  if ($Update) {
    if ($missing.Count) {
      $lines.Add(''); $lines.Add("# Added by scripts\generate-env.ps1 -Update on $now. Explained in .env.example.")
      foreach ($k in $missing) {
        # the database already has its passwords: a new one here would only lock the server out
        if ($k -like 'MONGO_*_PASSWORD') { $said.Add("  $k is missing: enter the password the database was created with"); continue }
        $v = $defaults[$k]
        if ($k -eq 'JWT_SECRET' -or $k -eq 'AUDIT_SECRET') { $v = New-Secret 48 } elseif ($k -eq 'API_KEY') { $v = New-Secret 32 }
        Set-Key $k $v
        $said.Add("  added $k")
      }
    }
    $old = Get-Value 'VAYU_VERSION'
    if ($old -ne $defaults['VAYU_VERSION']) { Set-Key 'VAYU_VERSION' $defaults['VAYU_VERSION']; $said.Add("  VAYU_VERSION: $old -> $($defaults['VAYU_VERSION'])") }
    if ((Find-Key 'ADMIN_TOKEN') -ge 0) { $said.Add("  ADMIN_TOKEN is no longer used: you can delete the line") }
    $said.Add(".env is up to date.")
  }
  elseif ($missing.Count) {
    $said.Add(".env already exists: left unchanged. Settings it does not have yet (add them with -Update):")
    foreach ($k in $missing) { $said.Add("  $k") }
  }
  elseif (-not $SupremeAdmin -and -not $Testing) { $said.Add(".env already exists: left unchanged.") }
}

if ($SupremeAdmin) { Set-Key 'SUPREME_ADMIN_MOBILE_NUMBER' $SupremeAdmin; $said.Add("Supreme Admin of the admin portal: $SupremeAdmin") }
if ($Testing) {
  $files = Get-Value 'COMPOSE_FILE'
  if (-not $files) { $files = 'docker-compose.yml'; if (Test-Path docker-compose.override.yml) { $files += ':docker-compose.override.yml' } }
  if (":${files}:" -notlike '*:docker-compose.testing.yml:*') { $files += ':docker-compose.testing.yml' }
  Set-Key 'COMPOSE_PATH_SEPARATOR' ':'
  Set-Key 'COMPOSE_FILE' $files
  $code = Get-Value 'OTP_TEST_VALUE'; if (-not $code) { $code = $defaults['OTP_TEST_VALUE'] }
  $said.Add("!! TEST MODE is on: every one-time password is $code and no SMS is sent.")
  $said.Add("!! To end it, delete the lines COMPOSE_PATH_SEPARATOR and COMPOSE_FILE from .env and run: docker compose up -d")
}

# UTF-8 without BOM, LF line endings: what Docker Compose expects. Written only if something changed.
$text = ($lines -join "`n") + "`n"
$file = Join-Path $root '.env'
if (-not (Test-Path $file) -or $Update -or $SupremeAdmin -or $Testing) { [IO.File]::WriteAllText($file, $text, (New-Object System.Text.UTF8Encoding($false))) }
$said | ForEach-Object { Write-Host $_ }
if (-not (Get-Value 'SUPREME_ADMIN_MOBILE_NUMBER')) { Write-Host "For the admin portal, enter the Supreme Admin's mobile number: powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1 -SupremeAdmin <mobile>" }
