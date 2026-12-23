@echo off
rem Large Pami - print software setup. Downloaded from the app ("print files" screen). Installs or updates everything, then starts it.
title Large Pami - print setup
set "LP_SELF=%~f0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$s=[IO.File]::ReadAllText($env:LP_SELF); Invoke-Expression $s.Substring($s.LastIndexOf('#PS'+'#')+4)"
set LP_RC=%errorlevel%
echo.
if not "%LP_QUIET%"=="1" pause
exit /b %LP_RC%
#PS#
$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'
try {
  [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
  $url = 'https://businessmanagement-app.web.app/pc/edb-helper.json'
  if ($env:LP_SETUP_URL) { $url = $env:LP_SETUP_URL }   # automatic tests only
  Write-Host '1/4 Downloading...'
  $w = New-Object Net.WebClient; $m = $w.DownloadString($url) | ConvertFrom-Json
  # keep the folder of a helper that is already running
  $dir = Join-Path $env:PUBLIC 'Documents\edb-helper'
  $run = @(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*edb-helper.ps1*' })
  foreach ($r in $run) { if ($r.CommandLine -match '-File\s+"?([^"]*?)\\edb-helper\.ps1') { if (Test-Path -LiteralPath $Matches[1]) { $dir = $Matches[1] } } }
  if ($env:LP_SETUP_DIR) { $dir = $env:LP_SETUP_DIR }
  New-Item -ItemType Directory -Path $dir -Force | Out-Null
  Write-Host "2/4 Copying to $dir"
  $sha = [Security.Cryptography.SHA256]::Create()
  $new = @{}
  foreach ($f in $m.files) {
    if ($f.name -notmatch '^edb-helper[a-z-]*\.(ps1|bat)$') { throw "bad file name: $($f.name)" }
    $b = [Convert]::FromBase64String($f.b64)
    if (([BitConverter]::ToString($sha.ComputeHash($b)) -replace '-', '').ToLower() -ne $f.sha256) { throw "damaged download: $($f.name)" }
    $new[$f.name] = $b
  }
  foreach ($n in $new.Keys) {
    $p = Join-Path $dir $n
    if ($n -eq 'edb-helper.bat' -and (Test-Path -LiteralPath $p)) { continue }   # may hold this computer's own printer name
    [IO.File]::WriteAllBytes($p, $new[$n])
  }
  Write-Host '3/4 Printer reset (Windows asks for approval - press Yes)...'
  $rst = $false
  try {
    $a = '-NoProfile -ExecutionPolicy Bypass -File "' + (Join-Path $dir 'edb-helper-reset.ps1') + '" -Install'
    $x = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -WindowStyle Hidden -ArgumentList $a; $rst = ($x.ExitCode -eq 0)
  } catch { }
  Write-Host '4/4 Starting...'
  foreach ($r in $run) { try { Stop-Process -Id $r.ProcessId -Force } catch { } }
  Start-Sleep 1
  $bat = Join-Path $dir 'edb-helper.bat'
  Start-Process -FilePath $bat -WindowStyle Hidden
  $v = 0; for ($i = 0; $i -lt 30 -and $v -lt [int]$m.v; $i++) { Start-Sleep 1; try { $v = [int](($w.DownloadString('http://127.0.0.1:17891/status')) | ConvertFrom-Json).v } catch { } }
  if ($v -lt [int]$m.v) { throw 'the print software did not start' }
  # Start with Windows. WScript.Shell cannot handle a Hebrew user name in a path, so shortcuts are read and made in $dir and copied.
  $auto = $false
  try {
    $sh = New-Object -ComObject WScript.Shell; $st = [Environment]::GetFolderPath('Startup'); $tmp = Join-Path $dir 'edb-helper-link.lnk'
    if ($env:LP_SETUP_STARTUP) { $st = $env:LP_SETUP_STARTUP }   # automatic tests only
    foreach ($l in @(Get-ChildItem -LiteralPath $st -Filter *.lnk -ErrorAction SilentlyContinue)) {
      try { [IO.File]::Copy($l.FullName, $tmp, $true); if ($sh.CreateShortcut($tmp).TargetPath -like '*edb-helper.bat') { $auto = $true } } catch { }
    }
    if (-not $auto) {
      if (Test-Path -LiteralPath $tmp) { Remove-Item -LiteralPath $tmp -Force }
      $k = $sh.CreateShortcut($tmp); $k.TargetPath = $bat; $k.WorkingDirectory = $dir; $k.Save()
      [IO.File]::Copy($tmp, (Join-Path $st 'edb-helper.lnk'), $true); $auto = $true
    }
    Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue
  } catch { }
  Write-Host ''
  if (-not $auto) { Write-Host 'The print software works now, but will NOT start by itself with Windows. Take a photo of this window.' -ForegroundColor Yellow }
  if ($rst) { Write-Host 'OK - installed. Close this window and go back to the app.' -ForegroundColor Green; exit 0 }
  Write-Host 'Installed, but WITHOUT the printer reset (administrator approval was not given). Run this file again and press Yes.' -ForegroundColor Yellow; exit 2
} catch { Write-Host "FAILED: $($_.Exception.Message)" -ForegroundColor Red; Write-Host 'Take a photo of this window.'; exit 1 }
