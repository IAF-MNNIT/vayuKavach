# Builds analytics-java\build\iaf-analytics.jar with plain javac (no Maven/Gradle or internet needed)
# Usage (PowerShell):  cd analytics-java ; .\build.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
if (Test-Path build) { Remove-Item -Recurse -Force build }
New-Item -ItemType Directory -Force -Path build\classes | Out-Null
$sources = Get-ChildItem -Recurse -Filter *.java src | ForEach-Object { $_.FullName }
javac -encoding UTF-8 --release 17 -d build\classes $sources
if ($LASTEXITCODE -ne 0) { throw "javac failed" }
Set-Content -Path build\manifest.txt -Value "Main-Class: in.gov.iaf.analytics.Engine" -Encoding ascii
jar cfm build\iaf-analytics.jar build\manifest.txt -C build\classes .
if ($LASTEXITCODE -ne 0) { throw "jar failed" }
Write-Host "Built analytics-java\build\iaf-analytics.jar" -ForegroundColor Green
java -jar build\iaf-analytics.jar --version
