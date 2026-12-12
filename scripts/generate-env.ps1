# Creates .env next to docker-compose.yml with long random secrets. Does nothing if .env already exists.
# usage: powershell -ExecutionPolicy Bypass -File scripts\generate-env.ps1
$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)
if (Test-Path .env) { Write-Host ".env already exists: left unchanged."; exit 0 }
$chars = [char[]]'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789'
$rng = [System.Security.Cryptography.RandomNumberGenerator]::Create()
function New-Secret([int]$n) {
  $bytes = New-Object byte[] ($n * 2); $rng.GetBytes($bytes); $s = ''
  foreach ($b in $bytes) { if ($b -lt 248) { $s += $chars[$b % 62] }; if ($s.Length -ge $n) { break } } # 248 = 4 x 62: no bias
  if ($s.Length -lt $n) { return New-Secret $n }
  return $s
}
$version = '1.0.0'
if (Test-Path .env.example) { $m = Select-String -Path .env.example -Pattern '^VAYU_VERSION=(.+)$' | Select-Object -First 1; if ($m) { $version = $m.Matches[0].Groups[1].Value.Trim() } }
$apiKey = New-Secret 32
$lines = @(
  "# Created by scripts\generate-env.ps1 on $(Get-Date -Format 'yyyy-MM-dd HH:mm'). Never share or commit this file.",
  "VAYU_VERSION=$version",
  "PORT=4000",
  "MONGO_ROOT_PASSWORD=$(New-Secret 32)",
  "MONGO_APP_PASSWORD=$(New-Secret 32)",
  "JWT_SECRET=$(New-Secret 48)",
  "API_KEY=$apiKey",
  "ADMIN_TOKEN=",
  "CORS_ORIGIN=",
  "HTTPS_PORT=443"
)
# UTF-8 without BOM, LF line endings: what Docker Compose expects
[IO.File]::WriteAllText((Join-Path (Get-Location) '.env'), (($lines -join "`n") + "`n"), (New-Object System.Text.UTF8Encoding($false)))
Write-Host "Created .env with new random secrets."
Write-Host "Access key for the phones (Settings > Access key): $apiKey"
