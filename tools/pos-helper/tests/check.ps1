# Checks pos-helper.ps1 on a GitHub Windows runner (Windows PowerShell 5.1). Run by .github/workflows/pos-helper-check.yml.
# A test printer (Generic / Text Only on a file port) receives the RAW bytes - they must arrive byte for byte.
# ASCII only. Exit code 1 on any failure.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
$ps1 = Join-Path $root 'pos-helper.ps1'
$fail = 0
function Check([string]$name, [bool]$ok, $info) { if ($ok) { Write-Host "PASS $name" } else { Write-Host "FAIL $name | $info"; $script:fail++ } }

# 1) syntax + ASCII
$tok = $null; $err = $null
[System.Management.Automation.Language.Parser]::ParseFile($ps1, [ref]$tok, [ref]$err) | Out-Null
Check 'syntax' ($err.Count -eq 0) (($err | ForEach-Object { $_.Message }) -join '; ')
$bad = [System.IO.File]::ReadAllBytes($ps1) | Where-Object { $_ -gt 127 } | Select-Object -First 1
Check 'ascii only' ($null -eq $bad) 'non-ASCII byte found'

# 2) test printer writing to a file
$out = Join-Path $env:RUNNER_TEMP 'postest.prn'
$prn = 'POSTEST 80mm Series Printer'
$havePrinter = $false
try {
  Add-PrinterDriver -Name 'Generic / Text Only' -ErrorAction Stop
  Add-PrinterPort -Name $out -ErrorAction Stop
  Add-Printer -Name $prn -DriverName 'Generic / Text Only' -PortName $out -ErrorAction Stop
  $havePrinter = $true
} catch { Write-Host "NOTE test printer not available: $($_.Exception.Message)" }

# 3) command-line test print (before the server starts)
if ($havePrinter) {
  & powershell -NoProfile -ExecutionPolicy Bypass -File $ps1 -TestPrint -Printer 'POSTEST' | Out-Host
  Check 'TestPrint exit code 0' ($LASTEXITCODE -eq 0) $LASTEXITCODE
  Start-Sleep -Seconds 3
  $t = if (Test-Path $out) { [System.IO.File]::ReadAllBytes($out) } else { @() }
  Check 'TestPrint wrote ESC @ ... POS HELPER TEST ... cut' ($t.Length -gt 10 -and $t[0] -eq 27 -and $t[1] -eq 64 -and ([System.Text.Encoding]::ASCII.GetString($t) -match 'POS HELPER TEST')) $t.Length
  Remove-Item $out -ErrorAction SilentlyContinue
}
& powershell -NoProfile -ExecutionPolicy Bypass -File $ps1 -TestPrint -Printer 'NO-SUCH-PRINTER' | Out-Host
Check 'TestPrint unknown printer -> exit 2' ($LASTEXITCODE -eq 2) $LASTEXITCODE

# 4) start the helper
$p = Start-Process powershell -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $ps1, '-Printer', 'POSTEST') -PassThru -WindowStyle Hidden
$base = 'http://127.0.0.1:17892'
$up = $false
for ($i = 0; $i -lt 40 -and -not $up; $i++) { Start-Sleep -Milliseconds 500; try { Invoke-RestMethod "$base/status" -TimeoutSec 3 | Out-Null; $up = $true } catch { } }
Check 'helper starts and answers' $up ''
if (-not $up) { exit 1 }
function Post([string]$q, [byte[]]$body, [string]$origin) {
  $h = @{}; if ($origin) { $h.Origin = $origin }
  try {
    $r = Invoke-WebRequest "$base$q" -Method Post -Body $body -ContentType 'application/octet-stream' -Headers $h -UseBasicParsing -TimeoutSec 30
    return @{ code = [int]$r.StatusCode; j = ($r.Content | ConvertFrom-Json) }
  } catch [System.Net.WebException] {
    $resp = $_.Exception.Response; if (-not $resp) { return @{ code = 0; j = $null } }
    $sr = New-Object System.IO.StreamReader($resp.GetResponseStream()); $t = $sr.ReadToEnd()
    return @{ code = [int]$resp.StatusCode; j = ($t | ConvertFrom-Json) }
  }
}
$prod = 'https://businessmanagement-app.web.app'
$st = Invoke-RestMethod "$base/status?p=POSTEST" -TimeoutSec 5
Check 'status v1' ($st.ok -and $st.v -eq 1 -and $st.port -eq 17892) ($st | ConvertTo-Json -Compress)
if ($havePrinter) { Check 'status finds the printer by name part' ($st.chosen -eq $prn) $st.chosen }

$small = [byte[]](27, 112, 0, 50, 100)
$r = Post '/raw?p=POSTEST' $small 'https://evil.example.com'
# rejected before the body is read: the client may see only a closed connection (code 0) - the log must show the block
Check 'foreign origin -> rejected' (($r.code -eq 403 -or $r.code -eq 0) -and ((Get-Content (Join-Path $root 'pos-helper.log') -Raw) -match 'blocked origin: https://evil.example.com')) $r.code
$r = Post '/raw?p=POSTEST' $small ''
Check 'no origin -> 403' ($r.code -eq 403) $r.code
$r = Post '/raw?p=NO-SUCH-PRINTER' $small $prod
Check 'unknown printer -> 404' ($r.code -eq 404) ($r | ConvertTo-Json -Compress)
$r = Post '/raw?p=POSTEST' (New-Object byte[] (5MB)) $prod
Check 'body over 4 MB -> rejected' ($r.code -eq 413 -or $r.code -eq 0) $r.code
try { $rr = Invoke-WebRequest "$base/status" -Method Options -Headers @{ Origin = $prod; 'Access-Control-Request-Method' = 'POST'; 'Access-Control-Request-Private-Network' = 'true' } -UseBasicParsing -TimeoutSec 5
  Check 'preflight: CORS + private network' ($rr.StatusCode -eq 204 -and $rr.Headers['Access-Control-Allow-Origin'] -eq $prod -and $rr.Headers['Access-Control-Allow-Private-Network'] -eq 'true') ($rr.Headers | Out-String)
} catch { Check 'preflight: CORS + private network' $false $_.Exception.Message }

if ($havePrinter) {
  # a receipt-sized job: ~70 KB of raster-like bytes (all byte values), must reach the port byte for byte
  $rnd = New-Object System.Random 7
  $data = New-Object byte[] 70000; $rnd.NextBytes($data); $data[0] = 27; $data[1] = 64
  $sw = [System.Diagnostics.Stopwatch]::StartNew()
  $r = Post '/raw?p=POSTEST' $data 'https://largpeami-test-desktop--pos-cart-ob114t9u.web.app'
  $ms = $sw.ElapsedMilliseconds
  Write-Host "TIME /raw 70 KB: $ms ms"
  Check 'preview origin accepted, printed' ($r.code -eq 200 -and $r.j.ok -and $r.j.bytes -eq 70000 -and $r.j.printer -eq $prn) ($r | ConvertTo-Json -Compress)
  Check 'answer within 3 seconds' ($ms -lt 3000) $ms
  $got = $null
  for ($i = 0; $i -lt 20; $i++) { Start-Sleep -Milliseconds 500; if ((Test-Path $out) -and (Get-Item $out).Length -ge 70000) { $got = [System.IO.File]::ReadAllBytes($out); break } }
  Check 'RAW bytes reached the printer port unchanged' ($got -and $got.Length -eq 70000 -and ([Convert]::ToBase64String($got) -eq [Convert]::ToBase64String($data))) $(if ($got) { $got.Length } else { 'no file' })
} else { Write-Host 'SKIP real print (no test printer on this runner)' }

try { Stop-Process -Id $p.Id -Force } catch { }
if ($fail) { Write-Host "RESULT: $fail failed"; exit 1 }
Write-Host 'RESULT: all passed'
