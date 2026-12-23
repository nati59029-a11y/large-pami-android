# Checks edb-helper.ps1 on a GitHub Windows runner (Windows PowerShell 5.1). Run by .github/workflows/edb-helper-check.yml.
# ASCII only. Exit code 1 on any failure.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ps1 = Join-Path $root 'edb-helper.ps1'
$fail = 0
function Check([string]$name, [bool]$ok, $info) { if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name | $info"; $script:fail++ } }

# 1) syntax
$tok = $null; $err = $null
[System.Management.Automation.Language.Parser]::ParseFile($ps1, [ref]$tok, [ref]$err) | Out-Null
Check 'syntax' ($err.Count -eq 0) (($err | ForEach-Object { $_.Message }) -join '; ')
$bad = [System.IO.File]::ReadAllBytes($ps1) | Where-Object { $_ -gt 127 } | Select-Object -First 1
Check 'ascii only' ($null -eq $bad) 'non-ASCII byte found'

# 2) a test printer that writes to a file (Generic / Text Only on a local file port) - no dialog, no real printer
$out = Join-Path $env:RUNNER_TEMP 'lbltest.prn'
$prn = 'LBLTEST Citizen CL-E321'
$havePrinter = $false
try {
  Add-PrinterDriver -Name 'Generic / Text Only' -ErrorAction Stop
  Add-PrinterPort -Name $out -ErrorAction Stop
  Add-Printer -Name $prn -DriverName 'Generic / Text Only' -PortName $out -ErrorAction Stop
  $havePrinter = $true
} catch { Write-Host "NOTE test printer not available: $($_.Exception.Message)" }

# 3) start the helper (edible printer name that does not exist - edible mode is not exercised here)
$p = Start-Process powershell -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $ps1, '-Printer', 'NO-SUCH-EDB') -PassThru -WindowStyle Hidden
$base = 'http://127.0.0.1:17891'
$up = $false
for ($i = 0; $i -lt 40 -and -not $up; $i++) { Start-Sleep -Milliseconds 500; try { Invoke-RestMethod "$base/status" -TimeoutSec 3 | Out-Null; $up = $true } catch { } }
Check 'helper starts and answers' $up ''
if (-not $up) { exit 1 }
$origin = 'https://businessmanagement-app.web.app'
function Post([string]$q, [byte[]]$body) {
  try {
    $r = Invoke-WebRequest "$base$q" -Method Post -Body $body -ContentType 'application/octet-stream' -Headers @{ Origin = $origin } -UseBasicParsing -TimeoutSec 60
    return @{ code = [int]$r.StatusCode; j = ($r.Content | ConvertFrom-Json) }
  } catch [System.Net.WebException] {
    $resp = $_.Exception.Response; if (-not $resp) { return @{ code = 0; j = $null } }
    $sr = New-Object System.IO.StreamReader($resp.GetResponseStream()); $t = $sr.ReadToEnd()
    return @{ code = [int]$resp.StatusCode; j = ($t | ConvertFrom-Json) }
  }
}

# A request rejected before its body is read is answered 400 and the connection is closed; the client may then see
# only a closed connection (code 0). Either way: rejected, and the helper must still answer afterwards.
function Rejected($r) {
  if ($r.code -ne 400 -and $r.code -ne 0) { return $false }
  try { Invoke-RestMethod "$base/status" -TimeoutSec 5 | Out-Null; return $true } catch { return $false }
}
$st = Invoke-RestMethod "$base/status?p=CL-E321" -TimeoutSec 5
Check 'status v4 with label mode' ($st.v -eq 4 -and $st.lbl -eq $true) ($st | ConvertTo-Json -Compress)
if ($havePrinter) { Check 'status finds the label printer by name part' ($st.chosen -eq $prn) $st.chosen }

# printer reset (edb-helper-reset.ps1): install, refuse other printers, run, the print service is back, queue job survives
$rs = Join-Path $root 'edb-helper-reset.ps1'
$tok = $null; $err = $null
[System.Management.Automation.Language.Parser]::ParseFile($rs, [ref]$tok, [ref]$err) | Out-Null
Check 'reset: syntax' ($err.Count -eq 0) (($err | ForEach-Object { $_.Message }) -join '; ')
$bad = [System.IO.File]::ReadAllBytes($rs) | Where-Object { $_ -gt 127 } | Select-Object -First 1
Check 'reset: ascii only' ($null -eq $bad) 'non-ASCII byte found'
$sam = 'Samsung M382x TEST'; $haveSam = $false
try { Add-PrinterPort -Name (Join-Path $env:RUNNER_TEMP 'sam.prn') -ErrorAction Stop; Add-Printer -Name $sam -DriverName 'Generic / Text Only' -PortName (Join-Path $env:RUNNER_TEMP 'sam.prn') -ErrorAction Stop; $haveSam = $true } catch { Write-Host "NOTE no Samsung test printer: $($_.Exception.Message)" }
if ($haveSam) {
  $none = New-Object byte[] 0
  $r = Post '/reset?p=M382' $none
  Check 'reset: not installed -> no-task' ($r.j.err -eq 'no-task') ($r | ConvertTo-Json -Compress)
  $o = & powershell -NoProfile -ExecutionPolicy Bypass -File $rs -Install
  Check 'reset: install' ($LASTEXITCODE -eq 0) "$o"
  if ($havePrinter) { $r = Post '/reset?p=CL-E321' $none; Check 'reset: other printer -> refused' ($r.j.err -eq 'not-supported') ($r | ConvertTo-Json -Compress) }
  $r = Post '/reset?p=' $none
  Check 'reset: empty name -> 404' ($r.code -eq 404) $r.code
  try { $x = Invoke-WebRequest "$base/reset?p=M382" -Method Post -UseBasicParsing -TimeoutSec 20; $c = [int]$x.StatusCode } catch { $c = [int]$_.Exception.Response.StatusCode }
  Check 'reset: no origin -> 403' ($c -eq 403) $c
  # a waiting job (paused printer) must still be in the queue after the reset
  Get-CimInstance Win32_Printer | Where-Object { $_.Name -eq $sam } | Invoke-CimMethod -MethodName Pause | Out-Null
  'waiting job' | Out-Printer -Name $sam; Start-Sleep 3
  $before = @(Get-PrintJob -PrinterName $sam).Count
  $pid0 = (Get-CimInstance Win32_Service -Filter "Name='Spooler'").ProcessId
  $r = Post '/reset?p=M382' $none
  Check 'reset: started' ($r.j.ok -eq $true) ($r | ConvertTo-Json -Compress)
  $r = Post '/reset?p=M382' $none
  Check 'reset: twice in a minute -> wait' ($r.j.err -eq 'wait') ($r | ConvertTo-Json -Compress)
  $okS = $false; for ($i = 0; $i -lt 30 -and -not $okS; $i++) { Start-Sleep 1; $sv = Get-CimInstance Win32_Service -Filter "Name='Spooler'"; $okS = ($sv.State -eq 'Running' -and $sv.ProcessId -ne $pid0) }
  Check 'reset: the print service was restarted' $okS ''
  Start-Sleep 3
  $after = @(Get-PrintJob -PrinterName $sam).Count
  Check 'reset: the waiting job stayed in the queue' ($before -ge 1 -and $after -eq $before) "$before -> $after"
  $st = Invoke-RestMethod "$base/status?p=M382" -TimeoutSec 10
  Check 'reset: helper alive, reports rst' ($st.rst -eq $true -and $st.chosen -eq $sam) ($st | ConvertTo-Json -Compress)
  $lg = Join-Path $env:ProgramFiles 'LargePamiPrinterReset\reset.log'; if (Test-Path $lg) { Get-Content $lg }
  Get-PrintJob -PrinterName $sam | Remove-PrintJob; Remove-Printer -Name $sam
}

# a 50x25 mm label at 900 dpi (1773x885), 32bpp with alpha like the app's canvas, black bars
Add-Type -AssemblyName System.Drawing
$bmp = New-Object System.Drawing.Bitmap(1773, 885, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.Color]::White)
for ($x = 200; $x -lt 1500; $x += 24) { $g.FillRectangle([System.Drawing.Brushes]::Black, $x, 500, 12, 300) }
$g.Dispose()
$ms = New-Object System.IO.MemoryStream; $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
$png = $ms.ToArray(); $two = [byte[]]($png + $png)

$r = Post "/print?p=NO-SUCH-PRINTER&s=$($png.Length)&w=50&h=25&r=3" $png
Check 'label mode: unknown printer -> 404' ($r.code -eq 404) ($r | ConvertTo-Json -Compress)
$r = Post "/print?p=CL-E321&s=$($png.Length)&w=50&h=25" $png
Check 'label mode: w/h without r -> rejected' (Rejected $r) $r.code
$r = Post "/print?p=CL-E321&s=$($png.Length)&w=5&h=25&r=1" $png
Check 'label mode: width 5 mm -> rejected' (Rejected $r) $r.code
$r = Post "/print?p=CL-E321&s=$($png.Length),$($png.Length)&w=50&h=25&r=1" $two
Check 'label mode: r count <> image count -> rejected' (Rejected $r) $r.code
$r = Post "/print?p=CL-E321&s=$($png.Length)&w=50&h=25&r=1000" $png
Check 'label mode: 1000 copies of one image -> rejected' (Rejected $r) $r.code

$r = Post "/print?p=&s=$($png.Length)&w=50&h=25&r=1" $png
Check 'label mode: empty printer name -> rejected (never the edible printer)' (Rejected $r) $r.code
$big = New-Object System.Drawing.Bitmap(3000, 900); $gb = [System.Drawing.Graphics]::FromImage($big); $gb.Clear([System.Drawing.Color]::White); $gb.Dispose()
$ms2 = New-Object System.IO.MemoryStream; $big.Save($ms2, [System.Drawing.Imaging.ImageFormat]::Png); $big.Dispose(); $bigPng = $ms2.ToArray()
$r = Post "/print?p=CL-E321&s=$($bigPng.Length)&w=50&h=25&r=1" $bigPng
Check 'label mode: image wider than 1200 dpi of the label -> 400' ($r.code -eq 400) $r.code
$log0 = Get-Content (Join-Path $root 'edb-helper.log') -Raw
Check 'rejected requests did not print' ($log0 -notmatch 'print labels|spooled') ''
if ($havePrinter) {
  $r = Post "/print?p=CL-E321&s=$($png.Length),$($png.Length)&w=50&h=25&r=3,2&name=labels" $two
  Check 'label mode: job accepted (5 labels)' ($r.code -eq 200 -and $r.j.ok -and $r.j.pages -eq 5 -and $r.j.printer -eq $prn) ($r | ConvertTo-Json -Compress)
  $state = ''
  if ($r.j.job) {
    for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Seconds 1; $j = Invoke-RestMethod "$base/job/$($r.j.job)" -TimeoutSec 20; $state = "$($j.state)/$($j.code)"; if ($j.state -eq 'done' -or $j.state -eq 'err') { break } }
  }
  Check 'label mode: job finished (done)' ($state -eq 'done/done') $state
  $log = Get-Content (Join-Path $root 'edb-helper.log') -Raw
  Check 'log: label 50x25 mm, 5 labels, drew 5 pages' (($log -match 'label 50x25 mm, 5 label\(s\)') -and ($log -notmatch 'WARNING drew')) ''
  Check 'log: NearestNeighbor (label)' ($log -match 'NearestNeighbor \(label\)|1:1 NearestNeighbor') ''
  Check 'output file written' ((Test-Path $out) -and ((Get-Item $out).Length -gt 0)) ''
} else { Write-Host 'SKIP real print (no test printer on this runner)' }

try { Stop-Process -Id $p.Id -Force } catch { }

# ---- one-click setup + self update, against a local copy of pc/edb-helper.json ----
$repo = Split-Path -Parent (Split-Path -Parent $root)
$web = Join-Path $env:RUNNER_TEMP 'pcweb'; New-Item -ItemType Directory -Path $web -Force | Out-Null
$js = Get-Content (Join-Path $repo 'app-source\www\pc\edb-helper.json') -Raw
Set-Content (Join-Path $web 'cur.json') $js -Encoding ASCII
function Sha([byte[]]$b) { ([BitConverter]::ToString([Security.Cryptography.SHA256]::Create().ComputeHash($b)) -replace '-', '').ToLower() }
function Variant([string]$to, [scriptblock]$edit) {
  $m = $js | ConvertFrom-Json; $m.v = 99
  foreach ($f in $m.files) { if ($f.name -eq 'edb-helper.ps1') { $t = [Text.Encoding]::ASCII.GetString([Convert]::FromBase64String($f.b64)); $t = & $edit $t; $b = [Text.Encoding]::ASCII.GetBytes($t); $f.b64 = [Convert]::ToBase64String($b); $f.sha256 = Sha $b } }
  Set-Content (Join-Path $web $to) ($m | ConvertTo-Json -Depth 5 -Compress) -Encoding ASCII
}
Variant 'good.json' { param($t) $t -replace '\$HelperVer = \d+', '$HelperVer = 99' }
Variant 'crash.json' { param($t) $t -replace '\$HelperVer = \d+', '$HelperVer = 99; exit 5' }
$x = $js | ConvertFrom-Json; $x.v = 99; $x.files[0].sha256 = '0' * 64; Set-Content (Join-Path $web 'hash.json') ($x | ConvertTo-Json -Depth 5 -Compress) -Encoding ASCII
$ws = Start-Process python -ArgumentList @('-m', 'http.server', '18099', '--bind', '127.0.0.1', '--directory', $web) -PassThru -WindowStyle Hidden; Start-Sleep 3
$inst = Join-Path $env:RUNNER_TEMP 'pc inst'
$sb = Join-Path $env:RUNNER_TEMP 'LargePami-Print-Setup.bat'
[IO.File]::WriteAllBytes($sb, [Convert]::FromBase64String(($js | ConvertFrom-Json).setup))
$env:LP_SETUP_URL = 'http://127.0.0.1:18099/cur.json'; $env:LP_SETUP_DIR = $inst; $env:LP_QUIET = '1'
function Ver { try { return [int](Invoke-RestMethod "$base/status" -TimeoutSec 5).v } catch { return 0 } }
$o = & cmd /c "`"$sb`"" 2>&1; $rc = $LASTEXITCODE
Check 'setup: exit 0' ($rc -eq 0) ($o -join ' | ')
$st = Invoke-RestMethod "$base/status" -TimeoutSec 10
Check 'setup: helper runs, reset installed' ($st.v -eq 4 -and $st.rst -eq $true) ($st | ConvertTo-Json -Compress)
Check 'setup: starts with Windows' (Test-Path (Join-Path ([Environment]::GetFolderPath('Startup')) 'edb-helper.lnk')) ''
[IO.File]::AppendAllText((Join-Path $inst 'edb-helper.bat'), "`r`nrem mine")
Set-Content (Join-Path $inst 'devmode.bin') 'keep'
$o = & cmd /c "`"$sb`"" 2>&1
Check 'setup again: exit 0, own start file and quality settings kept' ($LASTEXITCODE -eq 0 -and (Get-Content (Join-Path $inst 'edb-helper.bat') -Raw) -match 'rem mine' -and (Test-Path (Join-Path $inst 'devmode.bin'))) ($o -join ' | ')
Check 'setup again: one copy runs' (@(Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*edb-helper.ps1*' }).Count -eq 1) ''
$none = New-Object byte[] 0
# a Hebrew Windows user name (the owner's computer, 23.12.2026)
$heb = Join-Path $env:RUNNER_TEMP (-join [char[]](0x05D0, 0x05E4, 0x05D9, 0x05D4)); New-Item -ItemType Directory -Path $heb -Force | Out-Null
$env:LP_SETUP_STARTUP = $heb
$lk = Join-Path $heb 'edb-helper.lnk'; $cp = Join-Path $env:RUNNER_TEMP 'chk.lnk'
$old = ''; try { $k = (New-Object -ComObject WScript.Shell).CreateShortcut($lk); $k.TargetPath = 'C:\Windows\notepad.exe'; $k.Save() } catch { $old = $_.Exception.Message }
Check 'the old way really fails on a Hebrew user name' ($old -ne '') $old
$hb = Join-Path $heb 'LargePami-Print-Setup.bat'; Copy-Item -LiteralPath $sb -Destination $hb
$o = & cmd /c "`"$hb`"" 2>&1; $rc = $LASTEXITCODE
Check 'setup, Hebrew user name: exit 0, helper runs, shortcut made' ($rc -eq 0 -and (Ver) -eq 4 -and (Test-Path -LiteralPath $lk)) ($o -join ' | ')
Copy-Item -LiteralPath $lk -Destination $cp -Force
Check 'setup, Hebrew user name: shortcut opens the start file' ((New-Object -ComObject WScript.Shell).CreateShortcut($cp).TargetPath -like '*\pc inst\edb-helper.bat') ''
Rename-Item -LiteralPath $lk -NewName 'mine.lnk'; & cmd /c "`"$hb`"" 2>&1 | Out-Null
Check 'setup, Hebrew user name: an existing shortcut is recognised' ($LASTEXITCODE -eq 0 -and -not (Test-Path -LiteralPath $lk)) ''
$env:LP_SETUP_STARTUP = $null
function Restart-With([string]$u) {
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'edb-helper(-restart)?\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  & cmd /c "`"$sb`"" 2>&1 | Out-Null
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -like '*edb-helper.ps1*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  Start-Process powershell -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$inst\edb-helper.ps1`" -Printer `"NO SUCH`" -UpdUrl http://127.0.0.1:18099/$u" -WindowStyle Hidden
  for ($i = 0; $i -lt 30 -and (Ver) -eq 0; $i++) { Start-Sleep 1 }
}
Restart-With 'cur.json';   $r = Post '/update' $none; Check 'update: same version -> same' ($r.j.err -eq 'same') ($r | ConvertTo-Json -Compress)
Restart-With 'hash.json';  $r = Post '/update' $none; Check 'update: wrong hash -> refused, still v4' ($r.j.err -eq 'failed' -and (Ver) -eq 4) ($r | ConvertTo-Json -Compress)
Restart-With 'good.json';  $r = Post '/update' $none; for ($i = 0; $i -lt 30 -and (Ver) -ne 99; $i++) { Start-Sleep 1 }
Check 'update: new version runs' ($r.j.ok -eq $true -and (Ver) -eq 99) ($r | ConvertTo-Json -Compress)
Restart-With 'crash.json'; $r = Post '/update' $none; Start-Sleep 5; for ($i = 0; $i -lt 60 -and (Ver) -ne 4; $i++) { Start-Sleep 1 }
Check 'update: new version that does not start -> previous version is back' ($r.j.ok -eq $true -and (Ver) -eq 4) ($r | ConvertTo-Json -Compress)
Get-Content (Join-Path $inst 'edb-helper.log') -Tail 30
Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" | Where-Object { $_.CommandLine -match 'edb-helper(-restart)?\.ps1' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
try { Stop-Process -Id $ws.Id -Force } catch { }

if ($fail) { Write-Host "RESULT: $fail failed"; exit 1 }
Write-Host 'RESULT: all passed'
