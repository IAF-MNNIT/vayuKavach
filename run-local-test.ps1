# Vayu Kavach: one-click local test (backend + Android emulator + APK)
# Usage (from this folder):
#   powershell -ExecutionPolicy Bypass -File .\run-local-test.ps1 -Apk "C:\path\to\app-release.apk"
# -Apk is optional: without it the script starts the server and emulator, and you drag the APK onto the emulator.
param([string]$Apk = "")
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
function Ok($m)   { Write-Host "  [OK]  $m" -ForegroundColor Green }
function Info($m) { Write-Host "  ...   $m" -ForegroundColor Cyan }
function Bad($m)  { Write-Host "  [X]   $m" -ForegroundColor Red }

Write-Host "`n=== Vayu Kavach local test ===`n"
# 1. tools
foreach ($t in @("node", "java")) { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { Bad "$t not found. Install it (see README) and reopen PowerShell."; exit 1 } }
Ok ("Node " + (node -v))
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
$adb = Join-Path $sdk "platform-tools\adb.exe"
$emu = Join-Path $sdk "emulator\emulator.exe"
$haveAndroid = (Test-Path $adb) -and (Test-Path $emu)
if ($haveAndroid) { Ok "Android SDK at $sdk" } else { Bad "Android SDK not found at $sdk (open Android Studio once to install it). Continuing with the server only." }

# 2. Java engine + backend packages
if (-not (Test-Path "analytics-java\build\iaf-analytics.jar")) { Info "Building Java analytics engine"; & powershell -ExecutionPolicy Bypass -File "analytics-java\build.ps1" }
Ok "Java engine JAR ready"
if (-not (Test-Path "backend-node\node_modules")) { Info "Installing backend packages"; Push-Location backend-node; npm install; Pop-Location }
Ok "Backend packages installed"

# 3. server in its own window (close that window to stop it); reuse one that is already running
$backend = Join-Path $PSScriptRoot "backend-node"
$already = $false
try { $h = Invoke-RestMethod http://localhost:4000/api/health -TimeoutSec 2; $already = ($h.service -eq "iaf-safety-api") } catch {}
$busy = Get-NetTCPConnection -LocalPort 4000 -State Listen -ErrorAction SilentlyContinue
if ($already) { Ok "A Vayu Kavach server is already running on port 4000: using it" }
elseif ($busy) { $p = Get-Process -Id ($busy | Select-Object -First 1).OwningProcess -ErrorAction SilentlyContinue; Bad "Port 4000 is used by another program ($($p.ProcessName), PID $($p.Id)). Stop it with: Stop-Process -Id $($p.Id)   then run this script again."; exit 1 }
else {
Start-Process powershell -ArgumentList "-NoExit", "-Command", "Set-Location '$backend'; `$host.UI.RawUI.WindowTitle = 'Vayu Kavach server'; npm start"
Info "Server starting in a new window 'Vayu Kavach server'"
$up = $false
for ($i = 0; $i -lt 30 -and -not $up; $i++) { Start-Sleep 1; try { Invoke-RestMethod http://localhost:4000/api/health -TimeoutSec 2 | Out-Null; $up = $true } catch {} }
if ($up) { Ok "Server answering at http://localhost:4000/api/health" } else { Bad "Server did not answer within 30 s: check the server window for errors"; }
}
$ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" -and $_.PrefixOrigin -ne "WellKnown" } | Select-Object -First 1).IPAddress
$rule = Get-NetFirewallRule -DisplayName "Vayu Kavach 4000" -ErrorAction SilentlyContinue
if (-not $rule) { Write-Host "  [!]   Phones on Wi-Fi need port 4000 open. Run once in an ADMIN PowerShell:" -ForegroundColor Yellow; Write-Host '        New-NetFirewallRule -DisplayName "Vayu Kavach 4000" -Direction Inbound -Protocol TCP -LocalPort 4000 -Action Allow' -ForegroundColor Yellow }

if (-not $haveAndroid) { exit 0 }
# 4. emulator
$running = (& $adb devices) -match "emulator-\d+\s+device"
if (-not $running) {
  $avd = (& $emu -list-avds) | Where-Object { $_ } | Select-Object -First 1
  if (-not $avd) { Bad "No emulator found. Android Studio > Device Manager > Create device (Pixel 7, API 35), then run this script again."; exit 0 }
  Info "Starting emulator '$avd' (first boot can take 1-3 minutes)"
  Start-Process $emu -ArgumentList "-avd", $avd
  & $adb wait-for-device
  do { Start-Sleep 3; $boot = (& $adb shell getprop sys.boot_completed 2>$null) } until ($boot -match "1")
}
Ok "Emulator running"

# 5. APK
if ($Apk) {
  if (-not (Test-Path $Apk)) { Bad "APK not found: $Apk"; exit 1 }
  Info "Installing $Apk"
  $out = & $adb install -r "$Apk" 2>&1
  if ($out -match "INSTALL_FAILED_UPDATE_INCOMPATIBLE") { Info "Different signature: removing the old app first (its local data on the emulator is lost)"; & $adb uninstall in.gov.iaf.roadsafety | Out-Null; $out = & $adb install "$Apk" 2>&1 }
  if ($out -match "Success") { Ok "APK installed" } else { Bad "Install failed: $out"; exit 1 }
  & $adb shell monkey -p in.gov.iaf.roadsafety -c android.intent.category.LAUNCHER 1 | Out-Null
  Ok "Vayu Kavach opened on the emulator"
} else {
  Write-Host "  [!]   No -Apk given: drag your APK file onto the emulator window to install it." -ForegroundColor Yellow
}

Write-Host "`n=== Next steps ===" -ForegroundColor White
Write-Host "  Emulator: on the sign-in screen set the server to  http://10.0.2.2:4000 , tap Test, then Sign up."
if ($ip) { Write-Host "  Phone (same Wi-Fi): set the server to  http://$($ip):4000" }
Write-Host "  Make yourself admin (optional): in backend-node run  npm run make-admin -- your@email.com  and restart the server window."
Write-Host "  Every sync shows as  POST /api/sync -> 200  in the server window.`n"
