# Builds the offline install bundle for IAF: dist\vayu-kavach-<version>.zip
# It holds the Docker images (api, mongo, nginx), the Compose files, the helper scripts and INSTALL.md,
# so the target machine needs Docker but no internet access.
# usage (repository root, Docker running): powershell -ExecutionPolicy Bypass -File scripts\make-bundle.ps1 [-Version 1.0.1]
param([string]$Version = "")
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
if (-not $Version) { $Version = (Get-Content backend-node\package.json -Raw | ConvertFrom-Json).version }
if ($Version -notmatch '^\d+\.\d+\.\d+$') { throw "Version must look like 1.0.0" }
$name = "vayu-kavach-$Version"
$dist = Join-Path $root "dist"
$out = Join-Path $dist $name

# images named in the Compose files (mongo, nginx) plus the api image built here
$third = Select-String -Path docker-compose.yml, docker-compose.https.yml -Pattern '^\s*image:\s*(\S+)\s*$' |
  ForEach-Object { $_.Matches[0].Groups[1].Value } | Where-Object { $_ -notlike 'vayu-api*' } | Sort-Object -Unique
Write-Host "Building vayu-api:$Version"
docker build --build-arg "VAYU_VERSION=$Version" -t "vayu-api:$Version" .
if ($LASTEXITCODE) { throw "docker build failed" }
foreach ($img in $third) {
  docker image inspect $img *> $null
  if ($LASTEXITCODE) { Write-Host "Pulling $img"; docker pull $img; if ($LASTEXITCODE) { throw "docker pull $img failed" } }
}

if (Test-Path $out) { Remove-Item -Recurse -Force $out }
New-Item -ItemType Directory -Force "$out\docker", "$out\scripts", "$out\certs" | Out-Null
$images = @("vayu-api:$Version") + $third
Write-Host ("Saving images: " + ($images -join ', '))
docker save -o "$out\images.tar" $images
if ($LASTEXITCODE) { throw "docker save failed" }

Copy-Item docker-compose.yml, docker-compose.https.yml, INSTALL.md $out
Copy-Item docker\mongo-init.js, docker\nginx.conf "$out\docker"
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
tar.exe -a -c -f $zip -C $dist $name
if ($LASTEXITCODE) { throw "zip failed" }
$hash = (Get-FileHash $zip -Algorithm SHA256).Hash.ToLower()
Set-Content -Path "$zip.sha256" -Value "$hash  $name.zip" -Encoding ascii
Write-Host ("Bundle: $zip ({0:N0} MB)" -f ((Get-Item $zip).Length / 1MB))
Write-Host "SHA-256: $hash (also in $name.zip.sha256: lets IAF check the file arrived intact)"
