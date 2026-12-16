# Builds the offline install bundle for IAF: dist\vayu-kavach-<version>.zip
# It holds the Docker images (api, admin portal, mongo, nginx), the Compose files, the helper scripts and the guides,
# so the target machine needs Docker but no internet access.
# usage (repository root, Docker running): powershell -ExecutionPolicy Bypass -File scripts\make-bundle.ps1 [-Version 2.0.1] [-Testing]
#   -Testing   adds docker-compose.testing.yml (fixed one-time password, no SMS) and puts "testing" in the file name.
#              Without it the bundle cannot be switched to test mode.
param([string]$Version = "", [switch]$Testing)
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
if (-not $Version) { $Version = (Get-Content backend-node\package.json -Raw | ConvertFrom-Json).version }
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must look like 2.0.0" }
$name = "vayu-kavach-$Version"
if ($Testing) { $name += "-testing" }
$dist = Join-Path $root "dist"
$out = Join-Path $dist $name

# images named in the Compose files (mongo, nginx) plus the two images built here
$third = Select-String -Path docker-compose.yml, docker-compose.https.yml -Pattern '^\s*image:\s*(\S+)\s*$' |
  ForEach-Object { $_.Matches[0].Groups[1].Value } | Where-Object { $_ -notlike 'vayu-*' } | Sort-Object -Unique
Write-Host "Building vayu-api:$Version and vayu-admin:$Version"
docker build --provenance=false --build-arg "VAYU_VERSION=$Version" -t "vayu-api:$Version" .
if ($LASTEXITCODE) { throw "docker build of the API failed" }
docker build --provenance=false --build-arg "VAYU_VERSION=$Version" -t "vayu-admin:$Version" -f docker/portal/Dockerfile .
if ($LASTEXITCODE) { throw "docker build of the admin portal failed" }
foreach ($img in $third) {
  # asked with "ls": Windows PowerShell would take the error message of "inspect" for a failure of this script
  if (-not (docker image ls -q $img)) { Write-Host "Pulling $img"; docker pull $img; if ($LASTEXITCODE) { throw "docker pull $img failed" } }
}

if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force "$out\docker\portal", "$out\scripts", "$out\certs", "$out\docs" | Out-Null
$images = @("vayu-api:$Version", "vayu-admin:$Version") + $third
Write-Host ("Saving images: " + ($images -join ', '))
docker save -o "$out\images.tar" $images
if ($LASTEXITCODE) { throw "docker save failed" }

Copy-Item docker-compose.yml, docker-compose.https.yml, INSTALL.md $out
if ($Testing) { Copy-Item docker-compose.testing.yml $out }
Copy-Item docker\mongo-init.js, docker\nginx.conf "$out\docker"
Copy-Item docker\portal\admin-api.conf "$out\docker\portal"
Copy-Item docs\*.md "$out\docs"
Copy-Item scripts\generate-env.sh, scripts\generate-env.ps1, scripts\backup.sh, scripts\backup.ps1, scripts\restore.sh, scripts\restore.ps1 "$out\scripts"
# settings template with this version; shell scripts and templates with LF line endings (Linux hosts)
$utf8 = New-Object System.Text.UTF8Encoding($false)
$envText = (Get-Content .env.example -Raw) -replace '(?m)^VAYU_VERSION=.*$', "VAYU_VERSION=$Version"
[IO.File]::WriteAllText("$out\.env.example", ($envText -replace "`r`n", "`n"), $utf8)
foreach ($f in Get-ChildItem $out -Recurse -File -Include *.sh, *.yml, *.conf, *.js, *.md) {
  [IO.File]::WriteAllText($f.FullName, ([IO.File]::ReadAllText($f.FullName) -replace "`r`n", "`n"), $utf8)
}
[IO.File]::WriteAllText("$out\certs\README.txt", "Optional HTTPS: put the certificate here as server.crt and its private key as server.key.`nSee INSTALL.md, section HTTPS.`n", $utf8)

$zip = Join-Path $dist "$name.zip"
if (Test-Path $zip) { Remove-Item -Force $zip }
# Written with .NET: the zip files of Windows' own tar.exe make every file writable for all users when unzipped on Linux
Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem
$archive = [IO.Compression.ZipFile]::Open($zip, [IO.Compression.ZipArchiveMode]::Create)
try {
  foreach ($f in Get-ChildItem $out -Recurse -File -Force) {
    $entry = $f.FullName.Substring($dist.Length + 1) -replace '\\', '/'
    $added = [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $f.FullName, $entry, [IO.Compression.CompressionLevel]::Optimal)
    $added.ExternalAttributes = 0x81A40000   # a file with rw-r--r--
  }
} finally { $archive.Dispose() }
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
[IO.File]::WriteAllText("$zip.sha256", "$hash  $name.zip`n", $utf8)   # LF: "sha256sum -c" on Linux reads it
Write-Host ("Bundle: $zip ({0:N0} MB)" -f ((Get-Item $zip).Length / 1MB))
Write-Host "SHA-256: $hash (also in $name.zip.sha256: lets IAF check the file arrived intact)"
