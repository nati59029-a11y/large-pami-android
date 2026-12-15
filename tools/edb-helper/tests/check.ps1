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
# plain mode (15.12.2026): a second file printer for regular A4 pages
$out2 = Join-Path $env:RUNNER_TEMP 'plaintest.prn'
$prn2 = 'PLAINTEST Office A4'
$havePlain = $false
if ($havePrinter) {
  try {
    Add-PrinterPort -Name $out2 -ErrorAction Stop
    Add-Printer -Name $prn2 -DriverName 'Generic / Text Only' -PortName $out2 -ErrorAction Stop
    $havePlain = $true
  } catch { Write-Host "NOTE plain test printer not available: $($_.Exception.Message)" }
}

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
    # Windows PowerShell 5.1 already read the error body into ErrorDetails.Message (the stream is then empty)
    $t = if ($_.ErrorDetails -and $_.ErrorDetails.Message) { $_.ErrorDetails.Message } else { (New-Object System.IO.StreamReader($resp.GetResponseStream())).ReadToEnd() }
    $j = $null; try { if ($t) { $j = $t | ConvertFrom-Json } } catch {}
    return @{ code = [int]$resp.StatusCode; j = $j }
  }
}

# A request rejected before its body is read is answered 400 and the connection is closed; the client may then see
# only a closed connection (code 0). Either way: rejected, and the helper must still answer afterwards.
function Rejected($r) {
  if ($r.code -ne 400 -and $r.code -ne 0) { return $false }
  try { Invoke-RestMethod "$base/status" -TimeoutSec 5 | Out-Null; return $true } catch { return $false }
}
$st = Invoke-RestMethod "$base/status?p=CL-E321" -TimeoutSec 5
Check 'status v3 with label mode and plain mode' ($st.v -eq 3 -and $st.lbl -eq $true -and $st.plain -eq $true) ($st | ConvertTo-Json -Compress)
if ($havePrinter) { Check 'status finds the label printer by name part' ($st.chosen -eq $prn) $st.chosen }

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
# plain mode: rejections (never the edible / label printer, not together with label mode, only m=plain)
$r = Post "/print?p=CL-E321&s=$($png.Length)&m=plain&w=50&h=25&r=1" $png
Check 'plain mode: together with label mode -> rejected' (Rejected $r) $r.code
$r = Post "/print?p=CL-E321&s=$($png.Length)&m=edible" $png
Check 'plain mode: unknown m -> rejected' (Rejected $r) $r.code
$r = Post "/print?p=NO-SUCH-PRINTER&s=$($png.Length)&m=plain" $png
Check 'plain mode: unknown printer -> 404' ($r.code -eq 404) ($r | ConvertTo-Json -Compress)
if ($havePrinter) {
  $r = Post "/print?p=CL-E321&s=$($png.Length)&m=plain&x=NO-SUCH-EDB&y=CL-E321" $png
  Check 'plain mode: the label printer (y) -> same-printer' ($r.code -eq 400 -and $r.j.err -eq 'same-printer') ($r | ConvertTo-Json -Compress)
  $r = Post "/print?p=LBLTEST&s=$($png.Length)&m=plain&x=LBLTEST" $png
  Check 'plain mode: the edible printer (x) -> same-printer' ($r.code -eq 400 -and $r.j.err -eq 'same-printer') ($r | ConvertTo-Json -Compress)
  $s2 = Invoke-RestMethod "$base/status?m=plain&p=CL-E321&y=CL-E321" -TimeoutSec 5
  Check 'status plain: label printer reported as same' ($s2.chosen -eq $prn -and $s2.same -eq $true) ($s2 | ConvertTo-Json -Compress)
}
$s3 = Invoke-RestMethod "$base/status?m=plain&p=*default*" -TimeoutSec 5
Check 'status plain: no name -> no printer (never the Windows default)' (-not $s3.chosen) ($s3 | ConvertTo-Json -Compress)
$r = Post "/print?p=&s=$($png.Length)&m=plain" $png
Check 'plain mode: empty printer name -> 404 (never the Windows default)' ($r.code -eq 404) ($r | ConvertTo-Json -Compress)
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
if ($havePlain) {
  # an A4 page at 100 dpi (827x1169), 32bpp with alpha
  $a4 = New-Object System.Drawing.Bitmap(827, 1169, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g3 = [System.Drawing.Graphics]::FromImage($a4); $g3.Clear([System.Drawing.Color]::White); $g3.FillRectangle([System.Drawing.Brushes]::Black, 100, 100, 600, 80); $g3.Dispose()
  $ms3 = New-Object System.IO.MemoryStream; $a4.Save($ms3, [System.Drawing.Imaging.ImageFormat]::Png); $a4.Dispose(); $a4Png = $ms3.ToArray()
  $r = Post "/print?p=PLAINTEST&s=$($a4Png.Length)&m=plain&x=NO-SUCH-EDB&y=CL-E321&name=doc-test" $a4Png
  Check 'plain mode: job accepted on the plain printer' ($r.code -eq 200 -and $r.j.ok -and $r.j.printer -eq $prn2) ($r | ConvertTo-Json -Compress)
  $state = ''
  if ($r.j.job) {
    for ($i = 0; $i -lt 60; $i++) { Start-Sleep -Seconds 1; $j = Invoke-RestMethod "$base/job/$($r.j.job)" -TimeoutSec 20; $state = "$($j.state)/$($j.code)"; if ($j.state -eq 'done' -or $j.state -eq 'err') { break } }
  }
  Check 'plain mode: job finished (done)' ($state -eq 'done/done') $state
  $log = Get-Content (Join-Path $root 'edb-helper.log') -Raw
  Check 'log: plain mode, driver defaults, fit to printable area' (($log -match 'plain mode \(driver defaults\)') -and ($log -match 'fit: printable')) ''
  Check 'plain output file written' ((Test-Path $out2) -and ((Get-Item $out2).Length -gt 0)) ''
} else { Write-Host 'SKIP plain print (no plain test printer on this runner)' }

try { Stop-Process -Id $p.Id -Force } catch { }
if ($fail) { Write-Host "RESULT: $fail failed"; exit 1 }
Write-Host 'RESULT: all passed'
