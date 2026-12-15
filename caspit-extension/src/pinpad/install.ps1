# לארג' פעמי – 0.1.39 (0.1.45: עמיד לקובץ כספית לא תקני): התקנה חד-פעמית של "הגשר למסוף האשראי" (בדיקה בלבד). מופעל מ-install-pinpad-bridge.cmd שבתיקיית התוסף.
# רושם למשתמש הנוכחי (HKCU, בלי הרשאות מנהל) מארח Native Messaging בשם com.largepami.pinpad, שמותר רק לתוסף שלנו,
# ומפנה לאותה תוכנת מסוף שהקופה של כספית משתמשת בה (PinPadAddon.exe). לא משנה ולא מוחק שום קובץ או רישום של כספית.
# הסרה: install-pinpad-bridge.cmd remove. הקובץ נשמר ב-UTF-8 עם BOM (בשביל ההודעות בעברית ב-Windows PowerShell 5.1).
param([switch]$Remove)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
function Say([string]$t, [bool]$bad) {
  $icon = if ($bad) { [System.Windows.Forms.MessageBoxIcon]::Error } else { [System.Windows.Forms.MessageBoxIcon]::Information }
  $opt = [System.Windows.Forms.MessageBoxOptions]::RtlReading -bor [System.Windows.Forms.MessageBoxOptions]::RightAlign
  [void][System.Windows.Forms.MessageBox]::Show($t, 'גשר למסוף האשראי – תוסף כספית', [System.Windows.Forms.MessageBoxButtons]::OK, $icon, [System.Windows.Forms.MessageBoxDefaultButton]::Button1, $opt)
}
$name = 'com.largepami.pinpad'
$extId = 'mianlmahikfdnffiipdfpojnfjhcipbp'
$reg = 'HKCU:\Software\Google\Chrome\NativeMessagingHosts\' + $name
$dir = Join-Path $env:LOCALAPPDATA 'LargePami\pinpad'
$json = Join-Path $dir ($name + '.json')
try {
  if ($Remove) {
    if (Test-Path -LiteralPath $reg) { Remove-Item -LiteralPath $reg -Recurse -Force }
    if (Test-Path -LiteralPath $json) { Remove-Item -LiteralPath $json -Force }
    Say 'הגשר למסוף הוסר. שום דבר של כספית לא השתנה.' $false
    exit 0
  }
  # המיקום של תוכנת המסוף – מהרישום של כספית עצמה (קריאה בלבד), ואם לא נמצא – המיקום הידוע
  $exe = $null
  foreach ($root in @('HKCU:\Software\Google\Chrome\NativeMessagingHosts', 'HKLM:\Software\Google\Chrome\NativeMessagingHosts', 'HKLM:\Software\WOW6432Node\Google\Chrome\NativeMessagingHosts')) {
    $k = Join-Path $root 'com.google.chrome.valu.pinpad_addon'
    if (-not $exe -and (Test-Path -LiteralPath $k)) {
      $mf = (Get-Item -LiteralPath $k).GetValue('')
      if ($mf -and (Test-Path -LiteralPath $mf)) {
        # 0.1.45: הקובץ של כספית לא תמיד JSON תקני (התקלה "Invalid JSON primitive" במחשב החנות) – קוראים רק את path, ואם לא הצליח – המיקום הידוע
        $p = $null
        try { $p = (Get-Content -LiteralPath $mf -Raw | ConvertFrom-Json).path } catch { $p = $null }
        if (-not $p) { try { $t = [IO.File]::ReadAllText($mf); if ($t -match '"path"\s*:\s*"([^"]+)"') { $p = $Matches[1] -replace '\\\\', '\' } } catch { $p = $null } }
        if ($p -and -not [IO.Path]::IsPathRooted($p)) { $p = Join-Path (Split-Path -Parent $mf) $p }
        try { if ($p -and (Test-Path -LiteralPath $p)) { $exe = [IO.Path]::GetFullPath($p) } } catch { $exe = $null }
      }
    }
  }
  if (-not $exe -and (Test-Path -LiteralPath 'C:\valu\pinpad_addon\PinPadAddon.exe')) { $exe = 'C:\valu\pinpad_addon\PinPadAddon.exe' }
  if (-not $exe) {
    Say 'לא נמצאה תוכנת המסוף של כספית (PinPadAddon.exe) במחשב הזה. ההתקנה לא בוצעה.' $true
    exit 1
  }
  New-Item -ItemType Directory -Force -Path $dir | Out-Null
  $m = [ordered]@{ name = $name; description = 'Large Pami - credit terminal bridge'; path = $exe; type = 'stdio'; allowed_origins = @('chrome-extension://' + $extId + '/') }
  [IO.File]::WriteAllText($json, ($m | ConvertTo-Json), (New-Object System.Text.UTF8Encoding $false))
  New-Item -Path $reg -Force | Out-Null
  Set-Item -LiteralPath $reg -Value $json
  Say ("הגשר למסוף הותקן.`n`nתוכנת המסוף: " + $exe + "`n`nעכשיו: סוגרים את הקופה של כספית, ובחלון הרובוט לוחצים על 'בדיקת חיבור למסוף'.") $false
  exit 0
} catch {
  Say ('ההתקנה נכשלה: ' + $_.Exception.Message) $true
  exit 1
}
