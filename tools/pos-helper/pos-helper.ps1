<#
  Large Pami - receipt printer helper (pos-helper) for Windows PowerShell 5.1.  15.12.2026
  No installs, no admin. Listens ONLY on 127.0.0.1 (loopback) and accepts requests ONLY from the app's own origins.
  The POS (Chrome, printer type "helper") sends ready ESC/POS bytes (receipt raster + cut, or a drawer kick);
  the helper writes them RAW to the Windows printer whose name contains the configured text (default "80mm"),
  exactly like a desktop POS program does. The Windows printer settings are NOT changed.

  Usage:
    pos-helper.ps1                run the helper (single instance; normally started hidden by pos-helper.bat)
    pos-helper.ps1 -TestPrint     print one short test receipt (text + cut) and exit (pos-helper-test.bat)
    pos-helper.ps1 -TestDrawer    open the cash drawer only (no paper) and exit
  Optional: -Port 17892 -Printer 80mm

  Endpoints:
    GET  /status[?p=<name part>]  -> {ok, v, printers[], chosen, port}
    POST /raw?p=<name part>       body = ESC/POS bytes (application/octet-stream, up to 4 MB)
                                  -> {ok, printer, bytes} | {ok:false, err:'no-printer'|'bad-request'|'too-big'|'print-failed', msg}
    OPTIONS *                     CORS / Private Network Access preflight
  Log: pos-helper.log next to this script (small).
  This file is intentionally ASCII only (Windows PowerShell 5.1 reads BOM-less scripts in the ANSI code page).
#>
param(
  [switch]$TestPrint,
  [switch]$TestDrawer,
  [int]$Port = 17892,
  [string]$Printer = '80mm'
)
$ErrorActionPreference = 'Stop'
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$LogFile = Join-Path $Dir 'pos-helper.log'
$MaxBody = 4MB
$Allowed = @(
  'https://businessmanagement-app.web.app',
  'https://businessmanagement-app.firebaseapp.com'
)
# preview channels of the test project (largpeami-test-desktop--<channel>.web.app) - for testing before merge
$AllowedRx = '^https://largpeami-test-desktop(--[a-z0-9-]{1,60})?\.(web\.app|firebaseapp\.com)$'

Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class PosRaw {
  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  public class DOCINFO { public string pDocName; public string pOutputFile; public string pDataType; }
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern int StartDocPrinter(IntPtr hPrinter, int level, [In] DOCINFO di);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndDocPrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool StartPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool EndPagePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool WritePrinter(IntPtr hPrinter, byte[] pBytes, int dwCount, out int dwWritten);
  public static string Send(string printer, byte[] data, string docName) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) return "open failed (" + Marshal.GetLastWin32Error() + ")";
    try {
      DOCINFO di = new DOCINFO(); di.pDocName = docName; di.pDataType = "RAW";
      if (StartDocPrinter(h, 1, di) == 0) return "start doc failed (" + Marshal.GetLastWin32Error() + ")";
      try {
        if (!StartPagePrinter(h)) return "start page failed (" + Marshal.GetLastWin32Error() + ")";
        int written;
        bool ok = WritePrinter(h, data, data.Length, out written);
        EndPagePrinter(h);
        if (!ok || written != data.Length) return "write failed (" + Marshal.GetLastWin32Error() + ")";
      } finally { EndDocPrinter(h); }
    } finally { ClosePrinter(h); }
    return "";
  }
}
'@

function Log([string]$m) {
  try {
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 200KB) { Move-Item -Force $LogFile "$LogFile.old" }
    Add-Content -Path $LogFile -Value ("{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $m)
  } catch { }
}

function Get-Printers { @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { [string]$_ }) }
function Find-Printer([string]$part) {
  if ([string]::IsNullOrWhiteSpace($part)) { $part = $Printer }
  foreach ($n in Get-Printers) { if ($n.IndexOf($part, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $n } }
  return $null
}
function Send-Raw([string]$name, [byte[]]$data, [string]$doc) {
  $e = [PosRaw]::Send($name, $data, $doc)
  if ($e) { throw $e }
}

# ESC/POS for the command-line tests (the app builds its own bytes)
$ESC = 27; $GS = 29
function Test-Bytes {
  $l = New-Object System.Collections.Generic.List[byte]
  $l.AddRange([byte[]]($ESC, 64))                                   # init
  $l.AddRange([byte[]]($ESC, 97, 1))                                # center
  $l.AddRange([System.Text.Encoding]::ASCII.GetBytes("POS HELPER TEST`n"))
  $l.AddRange([System.Text.Encoding]::ASCII.GetBytes((Get-Date -Format 'yyyy-MM-dd HH:mm') + "`n`n`n`n"))
  $l.AddRange([byte[]]($GS, 86, 66, 0))                             # feed + full cut
  return $l.ToArray()
}
$DrawerBytes = [byte[]]($ESC, 112, 0, 50, 100)                      # ESC p 0 (pin 2), pulse 100/200 ms

# ---------------- minimal HTTP over TcpListener (loopback only) ----------------
function Send-Resp($stream, [int]$code, $obj, [string]$origin, [bool]$pna) {
  $reason = @{ 200 = 'OK'; 204 = 'No Content'; 400 = 'Bad Request'; 403 = 'Forbidden'; 404 = 'Not Found'; 405 = 'Method Not Allowed'; 411 = 'Length Required'; 413 = 'Payload Too Large'; 500 = 'Internal Server Error' }[$code]
  $body = if ($null -ne $obj) { [System.Text.Encoding]::UTF8.GetBytes(($obj | ConvertTo-Json -Compress -Depth 4)) } else { New-Object byte[] 0 }
  $h = "HTTP/1.1 $code $reason`r`nContent-Length: $($body.Length)`r`nConnection: close`r`nCache-Control: no-store`r`nX-Content-Type-Options: nosniff`r`n"
  if ($null -ne $obj) { $h += "Content-Type: application/json; charset=utf-8`r`n" }
  if ($origin) {
    $h += "Access-Control-Allow-Origin: $origin`r`nVary: Origin`r`nAccess-Control-Allow-Methods: GET, POST, OPTIONS`r`nAccess-Control-Allow-Headers: Content-Type`r`nAccess-Control-Max-Age: 600`r`n"
    if ($pna) { $h += "Access-Control-Allow-Private-Network: true`r`n" }
  }
  $hb = [System.Text.Encoding]::ASCII.GetBytes($h + "`r`n")
  $stream.Write($hb, 0, $hb.Length)
  if ($body.Length) { $stream.Write($body, 0, $body.Length) }
  $stream.Flush()
}
function Read-Exact($stream, [byte[]]$buf, [int]$off, [int]$len) {
  while ($len -gt 0) { $n = $stream.Read($buf, $off, $len); if ($n -le 0) { throw 'connection closed' }; $off += $n; $len -= $n }
}
function Parse-Query([string]$q) {
  $r = @{}
  foreach ($kv in $q.Split('&')) { if (-not $kv) { continue }; $i = $kv.IndexOf('='); if ($i -lt 0) { $r[$kv] = '' } else { $r[[Uri]::UnescapeDataString($kv.Substring(0, $i))] = [Uri]::UnescapeDataString($kv.Substring($i + 1).Replace('+', ' ')) } }
  return $r
}
function Origin-Ok([string]$o) { return [bool]($o -and (($Allowed -contains $o) -or ($o -cmatch $AllowedRx))) }

function Handle($client) {
  $client.ReceiveTimeout = 15000; $client.SendTimeout = 15000
  $stream = $client.GetStream()
  $hdr = New-Object System.Collections.Generic.List[byte]
  $one = New-Object byte[] 1
  while ($true) {
    if ($stream.Read($one, 0, 1) -le 0) { return }
    $hdr.Add($one[0])
    $c = $hdr.Count
    if ($c -ge 4 -and $hdr[$c - 4] -eq 13 -and $hdr[$c - 3] -eq 10 -and $hdr[$c - 2] -eq 13 -and $hdr[$c - 1] -eq 10) { break }
    if ($c -gt 16384) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-request' } $null $false; return }
  }
  $lines = [System.Text.Encoding]::ASCII.GetString($hdr.ToArray()).Split([string[]]@("`r`n"), [StringSplitOptions]::RemoveEmptyEntries)
  $parts = $lines[0].Split(' ')
  if ($parts.Count -lt 2) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-request' } $null $false; return }
  $method = $parts[0].ToUpperInvariant(); $target = $parts[1]
  $H = @{}
  for ($i = 1; $i -lt $lines.Count; $i++) { $j = $lines[$i].IndexOf(':'); if ($j -gt 0) { $H[$lines[$i].Substring(0, $j).Trim().ToLowerInvariant()] = $lines[$i].Substring($j + 1).Trim() } }
  $path = $target; $query = ''
  $q = $target.IndexOf('?'); if ($q -ge 0) { $path = $target.Substring(0, $q); $query = $target.Substring($q + 1) }
  $Q = Parse-Query $query

  # DNS-rebinding guard: Host must be the loopback address or localhost on our port
  $hostH = [string]$H['host']
  if ($hostH -ne "127.0.0.1:$Port" -and $hostH -ne "localhost:$Port") { Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }
  $origin = [string]$H['origin']
  $okOrigin = Origin-Ok $origin
  if ($origin -and -not $okOrigin) { Log "blocked origin: $origin"; Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }
  $ao = if ($okOrigin) { $origin } else { $null }
  $pna = ([string]$H['access-control-request-private-network']) -eq 'true'

  if ($method -eq 'OPTIONS') { Send-Resp $stream 204 $null $ao $pna; return }

  if ($method -eq 'GET' -and $path -eq '/status') {
    $ch = Find-Printer ([string]$Q['p'])
    Send-Resp $stream 200 @{ ok = $true; v = 1; printers = @(Get-Printers); chosen = $ch; port = $Port } $ao $false
    return
  }

  if ($method -eq 'POST' -and $path -eq '/raw') {
    if (-not $okOrigin) { Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }  # browsers always send Origin here
    if ($H.ContainsKey('transfer-encoding')) { Send-Resp $stream 411 @{ ok = $false; err = 'bad-request' } $ao $false; return }
    $len = 0L
    if (-not [long]::TryParse([string]$H['content-length'], [ref]$len) -or $len -le 0) { Send-Resp $stream 411 @{ ok = $false; err = 'bad-request' } $ao $false; return }
    if ($len -gt $MaxBody) { Send-Resp $stream 413 @{ ok = $false; err = 'too-big' } $ao $false; return }
    $body = New-Object byte[] $len
    Read-Exact $stream $body 0 ([int]$len)
    $name = Find-Printer ([string]$Q['p'])
    if (-not $name) { Send-Resp $stream 404 @{ ok = $false; err = 'no-printer'; msg = 'printer not found'; printers = @(Get-Printers) } $ao $false; return }
    try {
      Send-Raw $name $body 'LargePami POS'
      Log "sent $len bytes to '$name'"
      Send-Resp $stream 200 @{ ok = $true; printer = $name; bytes = $len } $ao $false
    } catch {
      Log "print failed on '$name': $($_.Exception.Message)"
      Send-Resp $stream 500 @{ ok = $false; err = 'print-failed'; msg = [string]$_.Exception.Message } $ao $false
    }
    return
  }

  if ($path -eq '/status' -or $path -eq '/raw') { Send-Resp $stream 405 @{ ok = $false; err = 'bad-request' } $ao $false; return }
  Send-Resp $stream 404 @{ ok = $false; err = 'bad-request' } $ao $false
}

# ---------------- main ----------------
if ($TestPrint -or $TestDrawer) {
  $name = Find-Printer $Printer
  if (-not $name) { Write-Host "Printer containing '$Printer' was not found. Printers:"; Get-Printers | ForEach-Object { Write-Host "  $_" }; exit 2 }
  try {
    if ($TestDrawer) { Send-Raw $name $DrawerBytes 'LargePami drawer'; Write-Host "Drawer command sent to: $name" }
    else { Send-Raw $name (Test-Bytes) 'LargePami test'; Write-Host "Test receipt sent to: $name" }
    exit 0
  } catch { Write-Host "Failed: $($_.Exception.Message)"; exit 1 }
}

$mutex = New-Object System.Threading.Mutex($false, 'Local\LargePamiPosHelper')
$own = $false
try { $own = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $own = $true }
if (-not $own) { exit 0 }  # already running

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
try { $listener.Start() } catch { Log "cannot listen on 127.0.0.1:$Port - $($_.Exception.Message)"; exit 1 }
Log "started on http://127.0.0.1:$Port (printer contains '$Printer')"
try {
  while ($true) {
    $client = $listener.AcceptTcpClient()
    try { Handle $client } catch {
      $ex = $_.Exception; while ($ex.InnerException) { $ex = $ex.InnerException }
      if ($ex -is [System.Net.Sockets.SocketException] -or $ex -is [System.IO.IOException] -or $ex.Message -eq 'connection closed') { Log "request: connection dropped or idle ($($ex.GetType().Name))" }
      else { Log "request error: $($_.Exception.Message)" }
    } finally { try { $client.Close() } catch { } }
  }
} finally {
  $listener.Stop()
  $mutex.ReleaseMutex()
}
