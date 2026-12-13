<#
.SYNOPSIS
  Automated Android physical-device smoke test helper for Typing Thalaiva.
  Requires Android SDK Platform-Tools (adb) and a USB-debugging authorized phone.
#>
param(
  [string]$ApkPath = "",
  [string]$PackageId = "in.srikalaimagal.typingthalaiva"
)

$adb = (Get-Command adb -ErrorAction SilentlyContinue).Source
if (-not $adb) {
  $adb = Get-ChildItem "$env:LOCALAPPDATA\Microsoft\WinGet\Packages\Google.PlatformTools*" -Recurse -Filter "adb.exe" -ErrorAction SilentlyContinue | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $adb) {
  Write-Error "adb.exe not found. Install via: winget install Google.PlatformTools"
  exit 1
}

Write-Host "Using ADB: $adb"
& $adb version

$devicesOut = & $adb devices -l
$devicesOut | ForEach-Object { Write-Host $_ }
$authorized = $devicesOut | Where-Object { $_ -match "\s+device\s+" }
if (-not $authorized) {
  Write-Warning "No authorized Android device connected. Enable USB Debugging and accept the RSA prompt on your phone."
  exit 2
}

Write-Host "`n--- Device Properties ---"
& $adb shell getprop ro.product.model
& $adb shell getprop ro.build.version.release
& $adb shell getprop ro.build.version.sdk
& $adb shell wm size
& $adb shell getprop ro.product.cpu.abi

if ($ApkPath -and (Test-Path $ApkPath)) {
  Write-Host "`nInstalling APK: $ApkPath"
  & $adb install -r $ApkPath
  if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
}

Write-Host "`nLaunching $PackageId/.MainActivity..."
& $adb logcat -c
& $adb shell am start -n "$PackageId/.MainActivity"
Start-Sleep -Seconds 4

Write-Host "`n--- Recent App Logcat (Errors/Warnings) ---"
& $adb logcat -d -t 80 *:W | Select-String -Pattern "typingthalaiva|Firebase|Google|Capacitor|FATAL"
