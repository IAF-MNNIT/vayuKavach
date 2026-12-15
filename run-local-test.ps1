# Vayu Kavach: one-click local test on a Windows PC: server, admin portal, Android emulator and app.
# Usage (from this folder):
#   powershell -ExecutionPolicy Bypass -File .\run-local-test.ps1
#     -Apk "C:\path\to\app-release.apk"   install this APK on the emulator (otherwise drag the file onto the emulator)
#     -SupremeAdmin 9XXXXXXXXX            your mobile number: makes you the Supreme Admin of the admin portal and
#                                         shows a temporary password (also when the password was forgotten)
#     -NoEmulator                         server and admin portal only
# The server runs in TEST MODE: every one-time password is 123456 and no SMS is sent. Use it with test data only.
# The server needs MongoDB, see "Running without Docker" in README.md. Settings come from backend-node\.env.
param([string]$Apk = "", [string]$SupremeAdmin = "", [switch]$NoEmulator)
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot
function Ok($m)   { Write-Host "  [OK]  $m" -ForegroundColor Green }
function Info($m) { Write-Host "  ...   $m" -ForegroundColor Cyan }
function Note($m) { Write-Host "  [!]   $m" -ForegroundColor Yellow }
function Bad($m)  { Write-Host "  [X]   $m" -ForegroundColor Red }
# a server setting: from this window, otherwise from backend-node\.env
function Get-Setting($name, $default) {
  $v = [Environment]::GetEnvironmentVariable($name)
  if (-not $v -and (Test-Path "backend-node\.env")) {
    $line = Get-Content "backend-node\.env" | Where-Object { $_ -match "^\s*$name\s*=" } | Select-Object -Last 1
    if ($line) { $v = ($line -split "=", 2)[1].Trim().Trim('"') }
  }
  if ($v) { return $v }
  return $default
}
function Get-Listener($port) { Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1 }
# a window of its own with a server in it; it takes over the settings of this window
function Start-Window($title, $folder, $command) {
  Start-Process powershell -WorkingDirectory $folder -ArgumentList "-NoExit", "-Command", "`$host.UI.RawUI.WindowTitle = '$title'; $command"
}
function Wait-Url($url, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) { try { Invoke-WebRequest $url -UseBasicParsing -TimeoutSec 2 | Out-Null; return $true } catch { Start-Sleep 1 } }
  return $false
}

Write-Host "`n=== Vayu Kavach local test ===`n"
# 1. tools
foreach ($t in @("node", "java")) { if (-not (Get-Command $t -ErrorAction SilentlyContinue)) { Bad "$t not found. Install it (see README.md) and open PowerShell again."; exit 1 } }
$node = [version]((node -v).TrimStart("v") -replace "-.*", "")
if ($node -lt [version]"22.12") { Bad "Node $node is too old: version 22.12 or later is needed."; exit 1 }
Ok "Node $node"
$sdk = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA "Android\Sdk" }
$adb = Join-Path $sdk "platform-tools\adb.exe"
$emu = Join-Path $sdk "emulator\emulator.exe"
$haveAndroid = -not $NoEmulator -and (Test-Path $adb) -and (Test-Path $emu)
if ($haveAndroid) { Ok "Android SDK at $sdk" } elseif (-not $NoEmulator) { Note "Android SDK not found at $sdk (open Android Studio once to install it). Going on without the emulator." }

# 2. Java engine and packages
if (-not (Test-Path "analytics-java\build\iaf-analytics.jar")) { Info "Building the Java analytics engine"; & powershell -ExecutionPolicy Bypass -File "analytics-java\build.ps1" }
Ok "Java engine ready"
foreach ($d in @("backend-node", "vayuKavachAdmin")) {
  if (Test-Path "$d\node_modules") { continue }
  Info "Installing the packages of $d"
  Push-Location $d; npm.cmd ci --no-audit --no-fund; $code = $LASTEXITCODE; Pop-Location
  if ($code -ne 0) { Bad "The packages of $d could not be installed (see above)."; exit 1 }
}
Ok "Packages of the server and the admin portal installed"

# 3. settings for this window and the ones it opens: test mode
$env:NODE_ENV = "development"; $env:OTP_PROVIDER = "fixed"; $env:OTP_FIXED_TEST_MODE = "true"; $env:OTP_TEST_VALUE = "123456"
if ($SupremeAdmin) { $env:SUPREME_ADMIN_MOBILE_NUMBER = $SupremeAdmin }
$port = [int](Get-Setting "PORT" 4000)
$adminPort = [int](Get-Setting "ADMIN_API_PORT" 4001)
$env:ADMIN_API = "http://127.0.0.1:$adminPort"
$server = "http://127.0.0.1:$port" # not "localhost": Windows tries IPv6 first, which takes over 2 seconds
$portal = "http://127.0.0.1:5173"

# 4. is a server running already?
$already = $false
try { $h = Invoke-RestMethod "$server/api/health" -TimeoutSec 3; $already = $h.service -eq "iaf-safety-api" } catch {}
if ($already -and $h.auth.method -ne "mobile-otp") { Bad "An older Vayu Kavach server is running on port $port. Close its window, then run this script again."; exit 1 }
$busy = Get-Listener $port
if (-not $already -and $busy) {
  $p = Get-Process -Id $busy.OwningProcess -ErrorAction SilentlyContinue
  Bad "Port $port is used by another program ($($p.ProcessName), PID $($p.Id)). Stop it with: Stop-Process -Id $($p.Id)   then run this script again."; exit 1
}

# 5. database: bring it up to date, and set up the Supreme Admin when asked to
Push-Location backend-node
node src/migrate.js
$code = $LASTEXITCODE
if ($code -eq 0 -and $SupremeAdmin) { node src/supremeAdmin.js; $code = $LASTEXITCODE }
Pop-Location
if ($code -ne 0) { Bad "See the message above. If MongoDB cannot be reached: README.md, `"Running without Docker`", explains how to start it."; exit 1 }
Ok "Database ready"

# 6. server and admin portal in windows of their own (close a window to stop what runs in it)
if ($already) { Ok "A Vayu Kavach server is already running on port $port and keeps its own settings (close its window first to change them)" }
else {
  Start-Window "Vayu Kavach server" (Join-Path $PSScriptRoot "backend-node") "npm.cmd start"
  Info "Server starting in a new window 'Vayu Kavach server'"
  if (Wait-Url "$server/api/health" 30) { Ok "Server answering at $server/api/health" } else { Bad "The server did not answer within 30 s: look for the reason in its window."; exit 1 }
}
if (Get-Listener 5173) { Ok "The admin portal seems to be running already ($portal)" }
else {
  Start-Window "vayuKavachAdmin" (Join-Path $PSScriptRoot "vayuKavachAdmin") "npm.cmd run dev"
  Info "Admin portal starting in a new window 'vayuKavachAdmin'"
  if (Wait-Url $portal 30) { Ok "Admin portal at $portal" } else { Bad "The admin portal did not answer within 30 s: look for the reason in its window." }
}
# this PC's address on the network that leads outside, not the one of a virtual adapter (WSL, Hyper-V)
$ip = Get-NetIPConfiguration -ErrorAction SilentlyContinue | Where-Object { $_.IPv4DefaultGateway } | Select-Object -First 1 | ForEach-Object { @($_.IPv4Address)[0].IPAddress }
if (-not (Get-NetFirewallRule -DisplayName "Vayu Kavach $port" -ErrorAction SilentlyContinue)) {
  Note "Phones on Wi-Fi need port $port open. Run once in an ADMIN PowerShell:"
  Write-Host "        New-NetFirewallRule -DisplayName `"Vayu Kavach $port`" -Direction Inbound -Protocol TCP -LocalPort $port -Action Allow" -ForegroundColor Yellow
}

if ($haveAndroid) {
  # 7. emulator
  $running = (& $adb devices) -match "emulator-\d+\s+device"
  if (-not $running) {
    $avd = (& $emu -list-avds) | Where-Object { $_ -and $_ -notmatch "^INFO" } | Select-Object -First 1
    if (-not $avd) { Bad "No emulator found. Android Studio > Device Manager > Create device (Pixel 7, API 35), then run this script again."; exit 0 }
    Info "Starting emulator '$avd' (the first start can take 1-3 minutes)"
    Start-Process $emu -ArgumentList "-avd", $avd
    & $adb wait-for-device
    do { Start-Sleep 3; $boot = (& $adb shell getprop sys.boot_completed) } until ($boot -match "1")
  }
  Ok "Emulator running"

  # 8. APK
  if ($Apk) {
    if (-not (Test-Path $Apk)) { Bad "APK not found: $Apk"; exit 1 }
    Info "Installing $Apk"
    $ErrorActionPreference = "Continue" # adb writes its messages to the error output
    $out = (& $adb install -r "$Apk" 2>&1 | Out-String)
    if ($out -match "INSTALL_FAILED_UPDATE_INCOMPATIBLE") { Info "Different signature: removing the old app first (its data on the emulator is lost)"; & $adb uninstall in.gov.iaf.roadsafety | Out-Null; $out = (& $adb install "$Apk" 2>&1 | Out-String) }
    $ErrorActionPreference = "Stop"
    if ($out -match "Success") { Ok "APK installed" } else { Bad "Installing failed: $out"; exit 1 }
    & $adb shell "monkey -p in.gov.iaf.roadsafety -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1"
    Ok "Vayu Kavach opened on the emulator"
  } else { Note "No -Apk given: drag your APK file onto the emulator window to install it." }
}

Write-Host "`n=== Next steps ===" -ForegroundColor White
Write-Host "  App on the emulator: tap 'Server' on the sign-in screen, enter  http://10.0.2.2:$port , then sign in."
if ($ip) { Write-Host "  App on a phone (same Wi-Fi): the same with  http://$($ip):$port" }
if (Get-Setting "API_KEY" "") { Write-Host "  Access key (also under 'Server'): the value of API_KEY in backend-node\.env" }
Write-Host "  One-time password: 123456 for every mobile number (test mode, no SMS). A new number then enters its details."
Write-Host "  Admin portal: $portal   (mobile number, one-time password, admin password)"
if (-not $SupremeAdmin) { Write-Host "  First time in the portal, or password forgotten: run this script again with  -SupremeAdmin <your mobile number>" }
Write-Host ""
