<#
  Large Pami - edible-ink print helper (edb-helper) for Windows PowerShell 5.1.
  No installs, no admin. Listens ONLY on 127.0.0.1 (loopback) and accepts requests ONLY from the app's own origins.
  The app (station mode on the labels PC) sends A4 page images (PNG, 600 DPI since 28.11.2026; 450/300 on weak devices);
  the helper prints them silently to the
  printer whose name contains the configured text (default "L130"), at exact size (210x297 mm, no scaling, margins 0).

  Usage:
    edb-helper.ps1                 run the helper (single instance; normally started hidden by edb-helper.bat)
    edb-helper.ps1 -Setup          open the printer driver's own Preferences dialog; the chosen settings
                                   (high quality, paper type...) are saved to devmode.bin and used for every print
    edb-helper.ps1 -TestPrint      print ONE generated test page (colored bars, "EDB TEST", 10 cm rulers) through the
                                   same Print-Pages code as the app's jobs, then exit (edb-helper-test.bat). No app needed.
  Optional: -Port 17891 -Printer L130

  Endpoints:
    POST /update                   (v4, 23.12.2026) the app asks to update: downloads the current files from the app's own
         site (fixed https address, SHA-256 checked, syntax checked), keeps edb-helper.ps1.bak and restarts. Never while printing.
    POST /reset?p=<name part>      (v3, 23.12.2026) Samsung laser only: starts the scheduled task LargePamiPrinterReset
         (edb-helper-reset.ps1) when Windows stays on "out of paper". Refused while another printer has a job (busy).
    GET  /status[?p=<name part>]   -> {ok, v, printers[], chosen, saved, port, lbl}   (v 2 / lbl true: label mode)
    POST /print?p=<name part>&s=<size1,size2,...>&name=<job name>
         body = the PNG files one after another (Content-Type: application/octet-stream), sizes in "s"
         Label mode (v2, 8.12.2026): add &w=<mm>&h=<mm>&r=<n1,n2,...> - every image is a whole label of w x h mm
         (10..200 mm), printed n times (r: one count per image, 1..999, 20000 labels in total), on paper of that size
         (the driver's own size when it has one, else a custom size), margins 0, driver defaults (no devmode.bin).
         -> {ok, job, printer, pages} immediately (asynchronous), or {ok:false, err:'no-printer'|'bad-request'|'too-big'|'bad-png', msg}
         The pages are then spooled to the Windows print queue. The job is NEVER cancelled because of paper-out or a printer
         error: it stays in the Windows queue and continues by itself when the problem is fixed.
    GET  /job/<id>                 -> {ok, id, state, code, raw, printer, pages, age, wait, why}
         state: 'printing' | 'waiting' (printer problem - see code) | 'done' | 'err'
         code : spool, printing, paper-out, jam, door, ink, offline, paused, error, done, cancelled (in the Windows queue),
                canceled (POST /job/<id>/cancel), timeout, print-failed
         raw  : the Windows status text (job status + printer status numbers), for the 'error' message
         done = the job left the Windows print queue without an error (or is marked Printed/Complete).
         Timeout: waiting for a printer problem (paper-out...) for more than 2 hours, or 3 hours in total -> the job is
         removed from the queue and reported as err/timeout.
         why  : on timeout - the printer problem that was waiting (paper-out, jam...) or 'total' (3 hours in total).
    POST /job/<id>/cancel          (round 5) cancel the job: it is removed from the Windows print queue (Win32_PrintJob)
         and reported as err/canceled. Same origin check as /print, no body. -> {ok, ..., removed: true|false}
         A job that already finished (done / err) is not changed.
         The app translates code -> Hebrew text and instructions (this script stays ASCII only).
    OPTIONS *                      CORS / Private Network Access preflight
  Files next to this script: devmode.bin (saved printer settings), edb-helper.log (small log).
  This file is intentionally ASCII only (Windows PowerShell 5.1 reads BOM-less scripts in the ANSI code page).
#>
param(
  [switch]$Setup,
  [switch]$TestPrint,
  [int]$Port = 17891,
  [string]$Printer = 'L130',
  [string]$UpdUrl = 'https://businessmanagement-app.web.app/pc/edb-helper.json'   # changed only by the automatic tests
)
$ErrorActionPreference = 'Stop'
$HelperVer = 4
$script:Quit = $false
$Dir = Split-Path -Parent $MyInvocation.MyCommand.Path
$DevFile = Join-Path $Dir 'devmode.bin'
$LogFile = Join-Path $Dir 'edb-helper.log'
$MaxBody = 120MB                             # one A4 page at 600 dpi (PNG of a photo) is about 50-65 MB
$MaxPages = 10
$MaxLblImages = 30                           # label mode: distinct label images in one job
$MaxLabels = 20000                           # label mode: labels in one job (all copies)
# The app's origins on the labels PC: the desktop site (Firebase Hosting) only. The phone app cannot reach this PC's
# 127.0.0.1 at all (phones send through the cloud queue), so no localhost / WebView origins are accepted.
$Allowed = @(
  'https://businessmanagement-app.web.app',
  'https://businessmanagement-app.firebaseapp.com'
)
$Jobs = @{}                                  # helper job id -> state (in memory only)
$WaitMax = [TimeSpan]::FromHours(2)          # max wait while the printer reports a problem (paper-out, jam...)
$JobMax = [TimeSpan]::FromHours(3)           # max total time of one job
$ResetTask = 'LargePamiPrinterReset'
$ResetRx = 'samsung|M382|M402|ProXpress'     # the only printers /reset accepts
$script:ResetAt = [DateTime]::MinValue       # last reset started
$script:RstOk = $null; $script:RstT = [DateTime]::MinValue

Add-Type -AssemblyName System.Drawing
Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class EdbWin {
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);
  [DllImport("winspool.drv", SetLastError = true)]
  public static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern int DocumentProperties(IntPtr hWnd, IntPtr hPrinter, string pDeviceName, IntPtr pDevModeOutput, IntPtr pDevModeInput, int fMode);
  [DllImport("kernel32.dll")] public static extern IntPtr GlobalLock(IntPtr hMem);
  [DllImport("kernel32.dll")] public static extern bool GlobalUnlock(IntPtr hMem);
  [DllImport("kernel32.dll")] public static extern IntPtr GlobalFree(IntPtr hMem);
  [DllImport("kernel32.dll")] public static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);
}
'@

function Log([string]$m) {
  try {
    if ((Test-Path $LogFile) -and ((Get-Item $LogFile).Length -gt 1MB)) { Remove-Item $LogFile -Force }
    Add-Content -Path $LogFile -Value ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $m)
  } catch { }
}

# Is the reset task installed (cached for 5 minutes)
function Has-Reset {
  if ($null -eq $script:RstOk -or ((Get-Date) - $script:RstT).TotalMinutes -gt 5) {
    $script:RstT = Get-Date
    try { $x = Start-Process schtasks.exe -ArgumentList "/query /tn $ResetTask" -WindowStyle Hidden -Wait -PassThru; $script:RstOk = ($x.ExitCode -eq 0) } catch { $script:RstOk = $false }
  }
  return [bool]$script:RstOk
}

# '' = started, else the reason
function Start-Reset([string]$name) {
  if ($name -notmatch $ResetRx) { return 'not-supported' }
  $script:RstOk = $null
  if (-not (Has-Reset)) { return 'no-task' }
  if (((Get-Date) - $script:ResetAt).TotalSeconds -lt 60) { return 'wait' }
  # the print queue service serves all printers: never interrupt an edible sheet or labels
  try {
    $o = @(Get-CimInstance -ClassName Win32_PrintJob -ErrorAction Stop | Where-Object { ([string]$_.Name).IndexOf($name + ',', [StringComparison]::OrdinalIgnoreCase) -ne 0 })
    if ($o.Count) { return 'busy' }
  } catch { }
  try { $x = Start-Process schtasks.exe -ArgumentList "/run /tn $ResetTask" -WindowStyle Hidden -Wait -PassThru; if ($x.ExitCode -ne 0) { return 'failed' } } catch { return 'failed' }
  $script:ResetAt = Get-Date
  Log "printer reset started for '$name'"
  return ''
}

# '' = updated (the caller must restart), else the reason
function Update-Self {
  foreach ($k in @($Jobs.Keys)) { $s = $Jobs[$k].state; if ($s -ne 'done' -and $s -ne 'err') { return 'busy' } }
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $rq = Invoke-WebRequest -Uri $UpdUrl -UseBasicParsing -TimeoutSec 20
    $txt = if ($rq.Content -is [byte[]]) { [Text.Encoding]::ASCII.GetString($rq.Content) } else { [string]$rq.Content }
    $m = $txt | ConvertFrom-Json
    if ([int]$m.v -le $HelperVer) { return 'same' }
    $sha = [Security.Cryptography.SHA256]::Create(); $new = @{}
    foreach ($f in $m.files) {
      if ($f.name -notmatch '^edb-helper[a-z-]*\.(ps1|bat)$') { throw "bad name $($f.name)" }
      $b = [Convert]::FromBase64String($f.b64)
      if (([BitConverter]::ToString($sha.ComputeHash($b)) -replace '-', '').ToLower() -ne $f.sha256) { throw "bad hash $($f.name)" }
      if ($f.name -ne 'edb-helper.bat') { $new[$f.name] = $b }   # the start file may hold this computer's own settings
    }
    if (-not $new.ContainsKey('edb-helper.ps1')) { throw 'edb-helper.ps1 is missing' }
    $tok = $null; $err = $null
    [System.Management.Automation.Language.Parser]::ParseInput([Text.Encoding]::ASCII.GetString($new['edb-helper.ps1']), [ref]$tok, [ref]$err) | Out-Null
    if ($err.Count) { throw 'syntax error in the new file' }
    $me = Join-Path $Dir 'edb-helper.ps1'
    Copy-Item -LiteralPath $me -Destination "$me.bak" -Force
    foreach ($n in $new.Keys) { [IO.File]::WriteAllBytes((Join-Path $Dir $n), $new[$n]) }
    Log "updated from v$HelperVer to v$($m.v)"
    return ''
  } catch { Log "update failed: $($_.Exception.Message)"; return 'failed' }
}

# Starts the helper again after this process ends; if the new version does not answer - the previous file is restored.
function Start-Again {
  $me = Join-Path $Dir 'edb-helper.ps1'; $q = { param($x) "'" + ([string]$x).Replace("'", "''") + "'" }
  $run = "Start-Process powershell.exe -WindowStyle Hidden -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"' + $(& $q $me) + '`" -Port $Port -Printer `"' + $(& $q $Printer) + '`" -UpdUrl `"' + $(& $q $UpdUrl) + '`"')"
  $c = "`$ErrorActionPreference='SilentlyContinue'; Start-Sleep 2; $run; `$ok=`$false; for (`$i=0; `$i -lt 20 -and -not `$ok; `$i++) { Start-Sleep 1; try { Invoke-RestMethod 'http://127.0.0.1:$Port/status' -TimeoutSec 5 | Out-Null; `$ok=`$true } catch {} }; if (-not `$ok) { Copy-Item -LiteralPath $(& $q "$me.bak") -Destination $(& $q $me) -Force; $run }"
  $tmp = Join-Path $Dir 'edb-helper-restart.ps1'
  Set-Content -LiteralPath $tmp -Value $c -Encoding ASCII
  Start-Process powershell.exe -WindowStyle Hidden -ArgumentList ('-NoProfile -ExecutionPolicy Bypass -File "' + $tmp + '"')
}

function Get-Printers { @([System.Drawing.Printing.PrinterSettings]::InstalledPrinters | ForEach-Object { [string]$_ }) }

# First installed printer whose name contains $part (case-insensitive); empty part -> configured default.
function Find-Printer([string]$part) {
  if ([string]::IsNullOrWhiteSpace($part)) { $part = $Printer }
  foreach ($p in Get-Printers) { if ($p.IndexOf($part, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $p } }
  return $null
}

# Saved DEVMODE is valid only for the same printer (dmDeviceName, first 32 UTF-16 chars) and with a consistent size.
function Read-DevMode([string]$name) {
  if (-not (Test-Path $DevFile)) { return $null }
  $b = [System.IO.File]::ReadAllBytes($DevFile)
  if ($b.Length -lt 72) { return $null }
  $dev = [System.Text.Encoding]::Unicode.GetString($b, 0, 64).TrimEnd([char]0)
  $size = [BitConverter]::ToUInt16($b, 68) + [BitConverter]::ToUInt16($b, 70)
  if ($size -ne $b.Length) { Log "devmode.bin ignored: size $size <> $($b.Length)"; return $null }
  $want = if ($name.Length -gt 31) { $name.Substring(0, 31) } else { $name }
  if (-not $dev.StartsWith($want, [StringComparison]::OrdinalIgnoreCase) -and -not $want.StartsWith($dev, [StringComparison]::OrdinalIgnoreCase)) { Log "devmode.bin ignored: saved for '$dev'"; return $null }
  return ,$b
}

function Run-Setup {
  Add-Type -AssemblyName System.Windows.Forms
  $name = Find-Printer $Printer
  if (-not $name) {
    [System.Windows.Forms.MessageBox]::Show("Printer containing '$Printer' was not found.`r`nPrinters: " + ((Get-Printers) -join ', '), 'edb-helper') | Out-Null
    return
  }
  $ps = New-Object System.Drawing.Printing.PrinterSettings
  $ps.PrinterName = $name
  $saved = Read-DevMode $name
  if ($saved) {
    # start the dialog from the previously saved settings
    $h0 = [EdbWin]::GlobalAlloc(2, [UIntPtr]::new([uint64]$saved.Length)); $p0 = [EdbWin]::GlobalLock($h0)
    [System.Runtime.InteropServices.Marshal]::Copy($saved, 0, $p0, $saved.Length); [EdbWin]::GlobalUnlock($h0) | Out-Null
    $ps.SetHdevmode($h0); [EdbWin]::GlobalFree($h0) | Out-Null
  }
  $hIn = $ps.GetHdevmode()
  $pIn = [EdbWin]::GlobalLock($hIn)
  $hPr = [IntPtr]::Zero
  $out = [IntPtr]::Zero
  $form = New-Object System.Windows.Forms.Form
  $form.TopMost = $true; $form.ShowInTaskbar = $false; $form.StartPosition = 'CenterScreen'; $form.Size = New-Object System.Drawing.Size(1, 1)
  $form.Show(); $form.Activate()
  try {
    if (-not [EdbWin]::OpenPrinter($name, [ref]$hPr, [IntPtr]::Zero)) { throw "OpenPrinter failed for '$name'" }
    $need = [EdbWin]::DocumentProperties([IntPtr]::Zero, $hPr, $name, [IntPtr]::Zero, [IntPtr]::Zero, 0)
    if ($need -le 0) { throw 'DocumentProperties (size) failed' }
    $out = [System.Runtime.InteropServices.Marshal]::AllocHGlobal($need)
    # DM_IN_BUFFER (8) | DM_IN_PROMPT (4) | DM_OUT_BUFFER (2): show the driver's own Preferences dialog
    $r = [EdbWin]::DocumentProperties($form.Handle, $hPr, $name, $out, $pIn, 14)
    if ($r -eq 1) {
      $len = [BitConverter]::ToUInt16([byte[]]@([System.Runtime.InteropServices.Marshal]::ReadByte($out, 68), [System.Runtime.InteropServices.Marshal]::ReadByte($out, 69)), 0) +
             [BitConverter]::ToUInt16([byte[]]@([System.Runtime.InteropServices.Marshal]::ReadByte($out, 70), [System.Runtime.InteropServices.Marshal]::ReadByte($out, 71)), 0)
      if ($len -le 0 -or $len -gt $need) { $len = $need }
      $bytes = New-Object byte[] $len
      [System.Runtime.InteropServices.Marshal]::Copy($out, $bytes, 0, $len)
      [System.IO.File]::WriteAllBytes($DevFile, $bytes)
      Log "setup: saved settings for '$name' ($len bytes)"
      [System.Windows.Forms.MessageBox]::Show($form, "Saved. Printer: $name`r`nEvery edible print will use these settings.", 'edb-helper') | Out-Null
    } else {
      [System.Windows.Forms.MessageBox]::Show($form, 'Cancelled - nothing was changed.', 'edb-helper') | Out-Null
    }
  } finally {
    if ($out -ne [IntPtr]::Zero) { [System.Runtime.InteropServices.Marshal]::FreeHGlobal($out) }
    if ($hPr -ne [IntPtr]::Zero) { [EdbWin]::ClosePrinter($hPr) | Out-Null }
    [EdbWin]::GlobalUnlock($hIn) | Out-Null; [EdbWin]::GlobalFree($hIn) | Out-Null
    $form.Close()
  }
}

# The page renderer (C#, so the PrintPage handler does not depend on PowerShell scopes / event scriptblocks).
# Each page is first flattened to an opaque 24bpp RGB bitmap on white: the app's canvas PNGs are 32bpp ARGB with alpha,
# and GDI+ alpha drawing is known to come out blank on some inkjet drivers. Errors inside PrintPage are recorded in
# Notes (the caller writes them to the log) and re-thrown, so the job fails visibly instead of printing nothing.
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.Globalization;
public class EdbPrintDoc : PrintDocument {
  public Image[] Pages;
  public int Index;
  // page size in mm (A4 unless label mode) and the print order (indexes into Pages; null = each page once)
  public float PW = 210f, PH = 297f;
  public int[] Seq;
  // label mode: each distinct image is flattened once and reused for all its copies (disposed in OnEndPrint)
  Dictionary<int, Bitmap> flatCache = new Dictionary<int, Bitmap>();
  public int Count { get { return Seq != null ? Seq.Length : (Pages == null ? 0 : Pages.Length); } }
  public Image Cur { get { return Pages[Seq != null ? Seq[Index] : Index]; } }
  public List<string> Notes = new List<string>();
  // hard margin in 1/100 inch; anything negative, NaN or over 1 inch is treated as absurd -> 0 (no compensation)
  public static float SaneMargin(float v) {
    if (float.IsNaN(v) || float.IsInfinity(v) || v < 0f || v > 100f) return 0f;
    return v;
  }
  public static Bitmap Flatten(Image src) { return Flatten(src, 210f); }
  public static Bitmap Flatten(Image src, float pw) {
    Bitmap b = new Bitmap(src.Width, src.Height, PixelFormat.Format24bppRgb);
    try {
      // 28.11.2026: the real resolution of the page (A4 width = 210 mm), e.g. 600 dpi - metadata only, no resampling here
      float dpi = src.Width / (pw / 25.4f);
      if (dpi < 50f || dpi > 2400f) dpi = 300f;
      b.SetResolution(dpi, dpi);
      using (Graphics g = Graphics.FromImage(b)) {
        g.Clear(Color.White);
        g.CompositingMode = CompositingMode.SourceOver;
        g.InterpolationMode = InterpolationMode.NearestNeighbor;
        g.PixelOffsetMode = PixelOffsetMode.Half;
        g.DrawImage(src, new Rectangle(0, 0, src.Width, src.Height));
      }
      return b;
    } catch { b.Dispose(); throw; }
  }
  protected override void OnBeginPrint(PrintEventArgs e) {
    Index = 0;
    base.OnBeginPrint(e);
  }
  protected override void OnEndPrint(PrintEventArgs e) {
    foreach (Bitmap b in flatCache.Values) b.Dispose();
    flatCache.Clear();
    base.OnEndPrint(e);
  }
  Bitmap FlatCur(out bool own) {
    if (Seq == null) { own = true; return Flatten(Cur, PW); }
    own = false;
    int k = Seq[Index];
    Bitmap b;
    if (!flatCache.TryGetValue(k, out b)) { b = Flatten(Pages[k], PW); flatCache[k] = b; }
    return b;
  }
  protected override void OnPrintPage(PrintPageEventArgs e) {
    base.OnPrintPage(e);
    try {
      if (Pages == null || Pages.Length == 0) throw new InvalidOperationException("no pages to print");
      if (Index < 0 || Index >= Count) throw new InvalidOperationException("page index out of range: " + Index);
      Graphics g = e.Graphics;
      PageSettings ps = e.PageSettings;
      float hx = ps.HardMarginX, hy = ps.HardMarginY;
      float ux = SaneMargin(hx), uy = SaneMargin(hy);
      RectangleF clip = g.VisibleClipBounds;
      Notes.Add(string.Format(CultureInfo.InvariantCulture,
        "page {0}/{1}: HardMarginX/Y {2}/{3} (1/100 in, used {4}/{5}), PageBounds {6}, VisibleClipBounds {7}, paper {8}, res {9}, dpi {10}x{11}",
        Index + 1, Count, hx, hy, ux, uy, e.PageBounds, clip, ps.PaperSize, ps.PrinterResolution, g.DpiX, g.DpiY));
      // label mode: log only the first page (thousands of identical labels)
      if (Seq != null && Index > 0) Notes.RemoveAt(Notes.Count - 1);
      bool own;
      Bitmap flat = FlatCur(out own);
      try {
        if (Seq == null || Index == 0) Notes.Add(string.Format(CultureInfo.InvariantCulture, "page {0}: flattened {1}x{2} {3}", Index + 1, flat.Width, flat.Height, flat.PixelFormat));
        g.PageUnit = GraphicsUnit.Millimeter;
        // 28.11.2026 (sharpness): the image is drawn at the printer's own resolution (g.DpiX/DpiY = the applied devmode).
        // Same pixel size as the device (e.g. 600 dpi page on a 600 dpi device) -> NearestNeighbor (pixel-exact, no blur);
        // otherwise HighQualityBicubic (the best GDI+ resampling).
        float sx = (g.DpiX / 25.4f) / (flat.Width / PW), sy = (g.DpiY / 25.4f) / (flat.Height / PH);
        bool same = Math.Abs(sx - 1f) < 0.002f && Math.Abs(sy - 1f) < 0.002f;
        // label mode: always NearestNeighbor - the label is drawn at a high resolution, and the barcode bars must stay
        // solid black (a smoothed edge turns gray, and a thermal printer prints gray as dots)
        bool nn = same || Seq != null;
        g.InterpolationMode = nn ? InterpolationMode.NearestNeighbor : InterpolationMode.HighQualityBicubic;
        g.PixelOffsetMode = nn ? PixelOffsetMode.Half : PixelOffsetMode.HighQuality;
        if (Seq == null || Index == 0) Notes.Add(string.Format(CultureInfo.InvariantCulture, "page {0}: image {1:0.#} dpi -> device {2}x{3} dpi (scale {4:0.###}x{5:0.###}), {6}",
          Index + 1, flat.Width / (PW / 25.4f), g.DpiX, g.DpiY, sx, sy, same ? "1:1 NearestNeighbor" : nn ? "NearestNeighbor (label)" : "HighQualityBicubic"));
        g.SmoothingMode = SmoothingMode.HighQuality;
        // origin is the printable-area corner: move back by the hard margins to the physical paper corner
        g.TranslateTransform(-ux * 0.254f, -uy * 0.254f);
        g.DrawImage(flat, new RectangleF(0f, 0f, PW, PH));
      } finally { if (own) flat.Dispose(); }
      Index++;
      e.HasMorePages = Index < Count;
    } catch (Exception ex) {
      Notes.Add("PrintPage error on page " + (Index + 1) + ": " + ex.GetType().FullName + ": " + ex.Message);
      e.HasMorePages = false;
      throw;
    }
  }
}
'@

# Prints all pages in one job: A4, margins 0, each image drawn at exactly 210x297 mm from the physical page corner.
# Label mode ($lbl = @{ w = mm; h = mm; seq = int[] }): paper w x h mm, each image drawn at exactly w x h mm, in the order of seq,
# driver defaults (devmode.bin belongs to the edible printer and is not used).
function Print-Pages([string]$name, [object[]]$images, [string]$job, $lbl = $null) {
  $info = @()
  $k = 0
  foreach ($im in $images) { $k++; $info += "$k) $($im.Width)x$($im.Height) $($im.PixelFormat) $([int]$im.HorizontalResolution)dpi" }
  $doc = New-Object EdbPrintDoc
  try {
    $doc.PrinterSettings.PrinterName = $name
    if (-not $doc.PrinterSettings.IsValid) { throw "printer not valid: $name" }
    $doc.DocumentName = $job
    $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController  # no "Printing..." window
    $dm = if ($lbl) { $null } else { Read-DevMode $name }
    $dmInfo = if ($lbl) { 'label mode (driver defaults' } else { 'not saved (driver defaults' }
    if ($dm) {
      $h = [EdbWin]::GlobalAlloc(2, [UIntPtr]::new([uint64]$dm.Length)); $p = [EdbWin]::GlobalLock($h)
      [System.Runtime.InteropServices.Marshal]::Copy($dm, 0, $p, $dm.Length); [EdbWin]::GlobalUnlock($h) | Out-Null
      # the saved settings may come from another Windows account: log whether the driver accepted them
      try {
        $doc.PrinterSettings.SetHdevmode($h); $doc.DefaultPageSettings.SetHdevmode($h)
        $dmInfo = "applied ($($dm.Length) bytes; res $($doc.DefaultPageSettings.PrinterResolution); paper $($doc.DefaultPageSettings.PaperSize.PaperName))"
      } catch {
        $dmInfo = "FAILED to apply ($($dm.Length) bytes: $($_.Exception.Message)) - driver defaults used"
      } finally { [EdbWin]::GlobalFree($h) | Out-Null }
    } else {
      $hi = $doc.PrinterSettings.PrinterResolutions | Where-Object { $_.Kind -eq [System.Drawing.Printing.PrinterResolutionKind]::High } | Select-Object -First 1
      if ($hi) { $doc.DefaultPageSettings.PrinterResolution = $hi; $dmInfo += ', resolution High)' } else { $dmInfo += ')' }
    }
    # 28.11.2026 (sharpness): log the resolution the driver will really use (Kind / X / Y) and the best one it offers.
    # The saved settings (-Setup) are NOT overridden - if they are below the best, the log says so (choose a higher quality in -Setup).
    try {
      $r = $doc.DefaultPageSettings.PrinterResolution
      $all = @($doc.PrinterSettings.PrinterResolutions)
      $best = $all | Where-Object { $_.X -gt 0 -and $_.Y -gt 0 } | Sort-Object { [long]$_.X * [long]$_.Y } -Descending | Select-Object -First 1
      $resInfo = "resolution: $($r.Kind) X=$($r.X) Y=$($r.Y); offered: " + (($all | ForEach-Object { if ($_.X -gt 0) { "$($_.X)x$($_.Y)" } else { [string]$_.Kind } }) -join ', ')
      if ($best -and $r.X -gt 0 -and ([long]$r.X * [long]$r.Y) -lt ([long]$best.X * [long]$best.Y)) { $resInfo += " - WARNING: below the best ($($best.X)x$($best.Y)); run edb-helper-setup.bat and choose the highest quality" }
      Log "print ${job}: $resInfo"
    } catch { Log "print ${job}: resolution: unknown ($($_.Exception.Message))" }
    $paper = ''
    if ($lbl) {
      # the driver's own paper of this size (1 mm tolerance, 1/100 inch units), else a custom size
      $pw = [int][Math]::Round($lbl.w / 25.4 * 100); $ph = [int][Math]::Round($lbl.h / 25.4 * 100)
      $ps0 = $doc.PrinterSettings.PaperSizes | Where-Object { [Math]::Abs($_.Width - $pw) -le 4 -and [Math]::Abs($_.Height - $ph) -le 4 } | Select-Object -First 1
      if ($ps0) { $doc.DefaultPageSettings.PaperSize = $ps0; $paper = "driver paper '$($ps0.PaperName)' $($ps0.Width)x$($ps0.Height)" }
      else { $doc.DefaultPageSettings.PaperSize = New-Object System.Drawing.Printing.PaperSize('Label', $pw, $ph); $paper = "custom ${pw}x${ph} (1/100 in)" }
      $doc.PW = [single]$lbl.w; $doc.PH = [single]$lbl.h
      $doc.Seq = [int[]]$lbl.seq
    } else {
      $a4 = $doc.PrinterSettings.PaperSizes | Where-Object { $_.Kind -eq [System.Drawing.Printing.PaperKind]::A4 } | Select-Object -First 1
      if ($a4) { $doc.DefaultPageSettings.PaperSize = $a4 }
      $paper = "A4 found: $([bool]$a4)"
    }
    $doc.DefaultPageSettings.Landscape = $false
    $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(0, 0, 0, 0)
    $doc.OriginAtMargins = $false
    $doc.Pages = [System.Drawing.Image[]]$images
    $want = $doc.Count
    $sz = if ($lbl) { "; label $($lbl.w)x$($lbl.h) mm, $want label(s)" } else { '' }
    Log "print $job on '$name': $($images.Count) image(s) [$($info -join '; ')]$sz; devmode: $dmInfo; $paper"
    try {
      $doc.Print()
    } catch {
      Log "print $job error: $($_.Exception.GetType().FullName): $($_.Exception.Message)"
      throw
    } finally {
      foreach ($n in $doc.Notes) { Log "print ${job}: $n" }
      if ($doc.Index -ne $want) { Log "print ${job}: WARNING drew $($doc.Index) of $want page(s)" }
    }
  } finally { $doc.Dispose() }
}

# Test page for -TestPrint: A4 at 300 DPI, 32bpp ARGB on a transparent background (like the app's canvas), so the same
# flatten step is exercised. Colored bars, "EDB TEST", a 10 cm horizontal and a 10 cm vertical ruler (1 cm ticks),
# and a frame 10 mm from the paper edge.
function New-TestPage([string]$printerName) {
  $b = New-Object System.Drawing.Bitmap(2480, 3508, [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $b.SetResolution(300, 300)
  $g = [System.Drawing.Graphics]::FromImage($b)
  try {
    $g.Clear([System.Drawing.Color]::Transparent)
    $g.PageUnit = [System.Drawing.GraphicsUnit]::Millimeter
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $colors = @('Cyan', 'Magenta', 'Yellow', 'Black', 'Red', 'Lime', 'Blue')
    for ($i = 0; $i -lt $colors.Count; $i++) {
      $br = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromName($colors[$i]))
      try { $g.FillRectangle($br, [single](17.5 + 25 * $i), [single]20, [single]25, [single]40) } finally { $br.Dispose() }
    }
    $black = [System.Drawing.Brushes]::Black
    $f1 = New-Object System.Drawing.Font('Arial', 48, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Point)
    $f2 = New-Object System.Drawing.Font('Arial', 11, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Point)
    $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, [single]0.4)
    try {
      $g.DrawString('EDB TEST', $f1, $black, [single]17.5, [single]68)
      $g.DrawString(('printer: ' + $printerName + '   ' + (Get-Date).ToString('yyyy-MM-dd HH:mm')), $f2, $black, [single]17.5, [single]92)
      # horizontal ruler: 10 cm at y = 120 mm, x = 55..155 mm
      $g.DrawLine($pen, [single]55, [single]120, [single]155, [single]120)
      for ($c = 0; $c -le 10; $c++) {
        $x = [single](55 + 10 * $c)
        $g.DrawLine($pen, $x, [single]114, $x, [single]120)
        $g.DrawString([string]$c, $f2, $black, [single]($x - 1.5), [single]121)
      }
      $g.DrawString('10 cm', $f2, $black, [single]160, [single]116)
      # vertical ruler: 10 cm at x = 30 mm, y = 140..240 mm
      $g.DrawLine($pen, [single]30, [single]140, [single]30, [single]240)
      for ($c = 0; $c -le 10; $c++) {
        $y = [single](140 + 10 * $c)
        $g.DrawLine($pen, [single]30, $y, [single]36, $y)
        $g.DrawString([string]$c, $f2, $black, [single]37, [single]($y - 2))
      }
      $g.DrawString('10 cm', $f2, $black, [single]24, [single]243)
      # frame 10 mm from the paper edge (190 x 277 mm)
      $g.DrawRectangle($pen, [single]10, [single]10, [single]190, [single]277)
      $g.DrawString('frame = 10 mm from the paper edge (190 x 277 mm)', $f2, $black, [single]60, [single]280)
    } finally { $f1.Dispose(); $f2.Dispose(); $pen.Dispose() }
  } finally { $g.Dispose() }
  return $b
}

function Run-TestPrint {
  $name = Find-Printer $Printer
  if (-not $name) {
    $msg = "Printer containing '$Printer' was not found. Printers: " + ((Get-Printers) -join ', ')
    Log "test print: $msg"; Write-Host $msg
    return 1
  }
  $img = $null
  try {
    $img = New-TestPage $name
    $job = 'edb-test-' + (New-JobId).Substring(0, 6)
    Print-Pages $name @($img) $job
    Log "test print: spooled $job on '$name'"
    Write-Host "OK: test page sent to '$name' ($job). Details: $LogFile"
    return 0
  } catch {
    Log "test print failed: $($_.Exception.Message)"
    Write-Host "FAILED: $($_.Exception.Message)  Details: $LogFile"
    return 1
  } finally { if ($img) { $img.Dispose() } }
}

# ---------------- job tracking (Windows print queue + printer state, via WMI / CIM) ----------------
function New-JobId {
  $b = New-Object byte[] 9
  $rng = [System.Security.Cryptography.RandomNumberGenerator]::Create(); $rng.GetBytes($b); $rng.Dispose()
  return (($b | ForEach-Object { $_.ToString('x2') }) -join '')
}

function Set-JobEnd($j, [string]$state, [string]$code) { $j.state = $state; $j.code = $code; $j.end = Get-Date; Log "job $($j.id): $state/$code $($j.raw)" }

# Win32_PrintJob.StatusMask: 1 Paused, 2 Error, 4 Deleting, 8 Spooling, 16 Printing, 32 Offline, 64 PaperOut, 128 Printed,
#   256 Deleted, 512 BlockedDevQ, 1024 UserInterventionRequired, 2048 Restart, 4096 Complete.
# Win32_Printer: PrinterStatus (7 Offline), DetectedErrorState / ExtendedDetectedErrorState (4 No Paper, 6 No Toner/ink,
#   7 Door Open, 8 Jammed, 9 Offline/Service...), ExtendedPrinterStatus (7 Offline, 8 Paused, 9 Error), WorkOffline.
# What the Epson L130 driver really reports here is NOT verified (it may only report a generic error / user intervention).
function Get-Code($pj, $pr) {
  $m = 0; if ($pj) { $m = [int]$pj.StatusMask }
  $det = 0; $xe = 0; $ps = 0; $ext = 0; $off = $false; $pst = 0L
  if ($pr) { $det = [int]$pr.DetectedErrorState; $xe = [int]$pr.ExtendedDetectedErrorState; $ps = [int]$pr.PrinterStatus; $ext = [int]$pr.ExtendedPrinterStatus; $off = [bool]$pr.WorkOffline; $pst = [long]$pr.PrinterState }
  $js = ''; if ($pj -and $pj.JobStatus) { $js = [string]$pj.JobStatus }
  $raw = ("job: $js (mask $m); printer: status $ps, ext $ext, error $det/$xe, state $pst" + $(if ($off) { ', work offline' } else { '' })) -replace '[\x00-\x1f]', ' '
  if ($raw.Length -gt 160) { $raw = $raw.Substring(0, 160) }
  $code = 'printing'
  if (($m -band 64) -or $det -eq 4 -or $xe -eq 4) { $code = 'paper-out' }
  elseif ($det -eq 8 -or $xe -eq 8) { $code = 'jam' }
  elseif ($det -eq 7 -or $xe -eq 7) { $code = 'door' }
  elseif ($det -eq 6 -or $xe -eq 6) { $code = 'ink' }
  elseif (($m -band 32) -or $det -eq 9 -or $ps -eq 7 -or $ext -eq 7 -or $off) { $code = 'offline' }
  elseif (($m -band 1) -or $ext -eq 8) { $code = 'paused' }
  elseif (($m -band 1026) -or $det -eq 10 -or $det -eq 11 -or $ext -eq 9 -or ($xe -ge 9 -and $xe -le 14)) { $code = 'error' }
  return @{ code = $code; raw = $raw; mask = $m }
}

# Called on every GET /job/<id> (the station polls every few seconds while it waits).
function Update-Job($j) {
  if ($j.state -eq 'done' -or $j.state -eq 'err' -or $j.code -eq 'spool') { return }
  $now = Get-Date
  $pj = $null
  try { $pj = @(Get-CimInstance -ClassName Win32_PrintJob -Filter "Document='$($j.doc)'" -ErrorAction Stop) | Select-Object -First 1 }
  catch { $j.raw = 'WMI: ' + $_.Exception.Message; return }   # cannot read the queue now: keep the last state, try again
  if (-not $pj) {
    # while the queue service restarts, a waiting job is missing for a moment: not done yet
    if (($now - $script:ResetAt).TotalSeconds -lt 30 -and $j.printer -match $ResetRx) { return }
    if ($j.mask -band 260) { Set-JobEnd $j 'err' 'cancelled' } else { Set-JobEnd $j 'done' 'done' }   # 4 Deleting / 256 Deleted
    return
  }
  $m = [int]$pj.StatusMask
  if ($m -band 260) { $j.mask = $m; Set-JobEnd $j 'err' 'cancelled'; return }
  if ($m -band 4224) { $j.mask = $m; Set-JobEnd $j 'done' 'done'; return }   # 128 Printed / 4096 Complete (kept in the queue)
  $pr = $null
  try { $pr = Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop | Where-Object { $_.Name -eq $j.printer } | Select-Object -First 1 } catch { }
  $c = Get-Code $pj $pr
  $j.mask = $m; $j.raw = $c.raw
  if ($c.code -ne $j.code) { Log "job $($j.id): $($c.code) $($c.raw)" }
  $j.code = $c.code
  if ($c.code -eq 'printing') { $j.state = 'printing'; $j.waitSince = $null }
  else { $j.state = 'waiting'; if (-not $j.waitSince) { $j.waitSince = $now } }
  if (($j.waitSince -and ($now - $j.waitSince) -gt $WaitMax) -or (($now - $j.t0) -gt $JobMax)) {
    $j.why = if ($j.waitSince) { $c.code } else { 'total' }
    try { Remove-CimInstance -InputObject $pj -ErrorAction Stop; $j.raw += '; removed from the queue' } catch { $j.raw += '; could not remove from the queue' }
    Set-JobEnd $j 'err' 'timeout'
  }
}

function Job-Json($j) {
  $age = [int]((Get-Date) - $j.t0).TotalSeconds
  $wait = 0; if ($j.waitSince) { $wait = [int]((Get-Date) - $j.waitSince).TotalSeconds }
  return @{ ok = $true; id = $j.id; state = $j.state; code = $j.code; raw = [string]$j.raw; printer = $j.printer; pages = $j.pages; age = $age; wait = $wait; why = [string]$j.why; removed = [bool]$j.removed }
}

# Round 5: cancel by the user (phone or station). Removes every queue entry of this job (the Document name is ours:
# "<name>-<hex id>", only [A-Za-z0-9_.-], so the WMI filter cannot be injected). A finished job is left as it is.
function Cancel-Job($j) {
  if ($j.state -eq 'done' -or $j.state -eq 'err') { return }
  $j.removed = $false
  try {
    foreach ($pj in @(Get-CimInstance -ClassName Win32_PrintJob -Filter "Document='$($j.doc)'" -ErrorAction Stop)) { Remove-CimInstance -InputObject $pj -ErrorAction Stop; $j.removed = $true }
    $j.raw = if ($j.removed) { 'cancelled by the user: removed from the queue' } else { 'cancelled by the user: not in the queue' }
  } catch { $j.raw = 'cancelled by the user: could not remove from the queue - ' + $_.Exception.Message }
  Set-JobEnd $j 'err' 'canceled'
}

function Prune-Jobs {
  $old = (Get-Date).AddHours(-6)
  foreach ($k in @($Jobs.Keys)) { $j = $Jobs[$k]; if ($j.end -and $j.end -lt $old) { $Jobs.Remove($k) } }
  if ($Jobs.Count -gt 50) { foreach ($k in @($Jobs.Keys | Sort-Object { $Jobs[$_].t0 } | Select-Object -First ($Jobs.Count - 50))) { $Jobs.Remove($k) } }
}

# ---------------- minimal HTTP over TcpListener (loopback only) ----------------
$CRLF = [byte[]](13, 10, 13, 10)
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

function Handle($client) {
  $client.ReceiveTimeout = 30000; $client.SendTimeout = 30000
  $stream = $client.GetStream()
  # headers: up to 16 KB, until CRLFCRLF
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
  $okOrigin = $origin -and ($Allowed -contains $origin)
  if ($origin -and -not $okOrigin) { Log "blocked origin: $origin"; Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }
  $ao = if ($okOrigin) { $origin } else { $null }
  $pna = ([string]$H['access-control-request-private-network']) -eq 'true'

  if ($method -eq 'OPTIONS') { Send-Resp $stream 204 $null $ao $pna; return }

  if ($method -eq 'GET' -and $path -match '^/job/([0-9a-f]{18})$') {
    $j = $Jobs[$Matches[1]]
    if (-not $j) { Send-Resp $stream 404 @{ ok = $false; err = 'no-job' } $ao $false; return }
    Update-Job $j
    Send-Resp $stream 200 (Job-Json $j) $ao $false
    return
  }

  if ($method -eq 'POST' -and $path -match '^/job/([0-9a-f]{18})/cancel$') {
    $hid = $Matches[1]
    if (-not $okOrigin) { Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }  # browsers always send Origin here
    $cl = [string]$H['content-length']
    if ($H.ContainsKey('transfer-encoding') -or ($cl -and $cl -ne '0')) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-request' } $ao $false; return }  # no body
    $j = $Jobs[$hid]
    if (-not $j) { Send-Resp $stream 404 @{ ok = $false; err = 'no-job' } $ao $false; return }
    Cancel-Job $j
    Send-Resp $stream 200 (Job-Json $j) $ao $false
    return
  }

  if ($method -eq 'GET' -and $path -eq '/status') {
    $want = if ($Q.ContainsKey('p') -and $Q['p']) { $Q['p'] } else { $Printer }
    $ch = Find-Printer $want
    Send-Resp $stream 200 @{ ok = $true; v = $HelperVer; lbl = $true; rst = (Has-Reset); printers = @(Get-Printers); chosen = $ch; saved = [bool]($ch -and (Read-DevMode $ch)); port = $Port } $ao $false
    return
  }

  if ($method -eq 'POST' -and $path -eq '/update') {
    if (-not $okOrigin) { Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }
    $cl = [string]$H['content-length']
    if ($H.ContainsKey('transfer-encoding') -or ($cl -and $cl -ne '0')) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-request' } $ao $false; return }
    $why = Update-Self
    if ($why) { Send-Resp $stream 200 @{ ok = $false; err = $why } $ao $false } else { Send-Resp $stream 200 @{ ok = $true } $ao $false; Start-Again; $script:Quit = $true }
    return
  }

  if ($method -eq 'POST' -and $path -eq '/reset') {
    if (-not $okOrigin) { Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }
    $cl = [string]$H['content-length']
    if ($H.ContainsKey('transfer-encoding') -or ($cl -and $cl -ne '0')) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-request' } $ao $false; return }
    # right after a reset the printer list is not available for a moment - answer before asking Windows
    if (((Get-Date) - $script:ResetAt).TotalSeconds -lt 60) { Send-Resp $stream 200 @{ ok = $false; err = 'wait' } $ao $false; return }
    $name = $null; if (-not [string]::IsNullOrWhiteSpace([string]$Q['p'])) { $name = Find-Printer ([string]$Q['p']) }
    if (-not $name) { Send-Resp $stream 404 @{ ok = $false; err = 'no-printer' } $ao $false; return }
    $why = Start-Reset $name
    if ($why) { Send-Resp $stream 200 @{ ok = $false; err = $why } $ao $false } else { Send-Resp $stream 200 @{ ok = $true } $ao $false }
    return
  }

  if ($method -eq 'POST' -and $path -eq '/print') {
    if (-not $okOrigin) { Send-Resp $stream 403 @{ ok = $false; err = 'origin' } $null $false; return }  # browsers always send Origin here
    if ($H.ContainsKey('transfer-encoding')) { Send-Resp $stream 411 @{ ok = $false; err = 'bad-request' } $ao $false; return }
    $len = 0L
    if (-not [long]::TryParse([string]$H['content-length'], [ref]$len) -or $len -le 0) { Send-Resp $stream 411 @{ ok = $false; err = 'bad-request' } $ao $false; return }
    if ($len -gt $MaxBody) { Send-Resp $stream 413 @{ ok = $false; err = 'too-big' } $ao $false; return }
    $sizes = @(); foreach ($s in ([string]$Q['s']).Split(',')) { $n = 0L; if ([long]::TryParse($s, [ref]$n) -and $n -gt 8) { $sizes += $n } else { $sizes = @(); break } }
    $sum = 0L; foreach ($n in $sizes) { $sum += $n }
    # label mode (w, h, r): all three or none
    $lbl = $null
    if ($Q.ContainsKey('w') -or $Q.ContainsKey('h') -or $Q.ContainsKey('r')) {
      $inv = [Globalization.CultureInfo]::InvariantCulture; $sty = [Globalization.NumberStyles]::AllowDecimalPoint
      $w = 0.0; $hh = 0.0
      $okL = [double]::TryParse([string]$Q['w'], $sty, $inv, [ref]$w) -and [double]::TryParse([string]$Q['h'], $sty, $inv, [ref]$hh) -and $w -ge 10 -and $w -le 200 -and $hh -ge 10 -and $hh -le 200
      $seq = New-Object System.Collections.Generic.List[int]
      $reps = @(([string]$Q['r']).Split(','))
      if ($okL -and $reps.Count -eq $sizes.Count) {
        for ($i = 0; $i -lt $reps.Count; $i++) {
          $n = 0; if (-not [int]::TryParse($reps[$i], [ref]$n) -or $n -lt 1 -or $n -gt 999) { $okL = $false; break }
          for ($k = 0; $k -lt $n; $k++) { $seq.Add($i) }
          if ($seq.Count -gt $MaxLabels) { $okL = $false; break }
        }
      } else { $okL = $false }
      # the label printer must be named: an empty name would fall back to the edible printer ($Printer)
      if ([string]::IsNullOrWhiteSpace([string]$Q['p'])) { $okL = $false }
      if (-not $okL -or $sizes.Count -gt $MaxLblImages) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-request' } $ao $false; return }
      $lbl = @{ w = [Math]::Round($w, 1); h = [Math]::Round($hh, 1); seq = $seq.ToArray() }
    }
    $maxP = if ($lbl) { $MaxLblImages } else { $MaxPages }
    if ($sizes.Count -lt 1 -or $sizes.Count -gt $maxP -or $sum -ne $len) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-request' } $ao $false; return }
    $client.ReceiveTimeout = 120000
    $body = New-Object byte[] $len
    Read-Exact $stream $body 0 ([int]$len)
    $name = Find-Printer ([string]$Q['p'])
    if (-not $name) { Send-Resp $stream 404 @{ ok = $false; err = 'no-printer'; msg = 'printer not found' } $ao $false; return }
    $sig = [byte[]](137, 80, 78, 71, 13, 10, 26, 10)
    $streams = @(); $images = @()
    try {
      $off = 0
      try {
        foreach ($n in $sizes) {
          for ($k = 0; $k -lt 8; $k++) { if ($body[$off + $k] -ne $sig[$k]) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-png' } $ao $false; return } }
          $ms = [System.IO.MemoryStream]::new($body, $off, [int]$n, $false)
          $streams += $ms
          $images += [System.Drawing.Image]::FromStream($ms)
          $off += [int]$n
        }
      } catch { Send-Resp $stream 400 @{ ok = $false; err = 'bad-png' } $ao $false; return }
      # label mode: at most 1200 dpi of the label size (the app sends about 900 dpi) - a huge image would take minutes per copy
      if ($lbl) {
        $mw = [int][Math]::Ceiling($lbl.w / 25.4 * 1200) + 2; $mh = [int][Math]::Ceiling($lbl.h / 25.4 * 1200) + 2
        foreach ($im in $images) { if ($im.Width -gt $mw -or $im.Height -gt $mh) { Send-Resp $stream 400 @{ ok = $false; err = 'bad-png'; msg = 'label image too large' } $ao $false; return } }
      }
      $job = ([string]$Q['name']) -replace '[^A-Za-z0-9_.-]', ''
      if ($job.Length -gt 40) { $job = $job.Substring(0, 40) }
      if (-not $job) { $job = if ($lbl) { 'labels' } else { 'edible' } }
      # asynchronous: answer with the job id now, then spool (the station polls GET /job/<id>)
      Prune-Jobs
      $hid = New-JobId
      $np = if ($lbl) { $lbl.seq.Length } else { $images.Count }
      $j = @{ id = $hid; state = 'printing'; code = 'spool'; raw = ''; printer = $name; pages = $np; doc = "$job-$hid"; t0 = (Get-Date); waitSince = $null; end = $null; mask = 0; why = ''; removed = $false }
      $Jobs[$hid] = $j
      Send-Resp $stream 200 @{ ok = $true; job = $hid; printer = $name; pages = $np } $ao $false
      try { $client.Close() } catch { }
      try {
        Print-Pages $name $images $j.doc $lbl
        $j.code = 'printing'
        Log "spooled $np page(s) on '$name' ($($j.doc))"
      } catch {
        $j.raw = [string]$_.Exception.Message
        Set-JobEnd $j 'err' 'print-failed'
      }
    } finally {
      foreach ($im in $images) { try { $im.Dispose() } catch { } }
      foreach ($ms in $streams) { try { $ms.Dispose() } catch { } }
    }
    return
  }

  if ($path -eq '/status' -or $path -eq '/print' -or $path -eq '/reset' -or $path -eq '/update' -or $path.StartsWith('/job/')) { Send-Resp $stream 405 @{ ok = $false; err = 'bad-request' } $ao $false; return }
  Send-Resp $stream 404 @{ ok = $false; err = 'bad-request' } $ao $false
}

# ---------------- main ----------------
if ($Setup) { Run-Setup; exit 0 }
if ($TestPrint) { $rc = Run-TestPrint; exit ([int]($rc | Select-Object -Last 1)) }

$mutex = New-Object System.Threading.Mutex($false, 'Local\LargePamiEdbHelper')
$own = $false
try { $own = $mutex.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $own = $true }
if (-not $own) { exit 0 }  # already running

$listener = New-Object System.Net.Sockets.TcpListener([System.Net.IPAddress]::Loopback, $Port)
try { $listener.Start() } catch { Log "cannot listen on 127.0.0.1:$Port - $($_.Exception.Message)"; exit 1 }
Log "started on http://127.0.0.1:$Port (printer contains '$Printer', saved settings: $([bool](Test-Path $DevFile)))"
try {
  while (-not $script:Quit) {
    $client = $listener.AcceptTcpClient()
    # a per-connection error (e.g. Chrome leaves an idle pre-connected socket -> read timeout) only ends that request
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
