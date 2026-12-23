<#
  Large Pami - printer reset (23.12.2026). For a Samsung laser printer that Windows keeps showing as "out of paper"
  after paper was added: the same effect as unplugging and replugging the USB cable, plus a restart of the print queue service.
  Jobs that wait in the queue stay there and are sent again.

  edb-helper-reset.ps1 -Install   (administrator, once) copies this file to Program Files and registers the scheduled task
                                  "LargePamiPrinterReset" (runs as SYSTEM, no schedule, a signed-in user may only start it).
  edb-helper-reset.ps1            the reset itself - run only by that task. It takes no parameters from the caller.
  The copy in Program Files is the one that runs, so that a program without administrator rights cannot change it.
#>
param([switch]$Install, [switch]$Uninstall)
$ErrorActionPreference = 'Stop'
$Task = 'LargePamiPrinterReset'
$Dir = Join-Path $env:ProgramFiles 'LargePamiPrinterReset'

if ($Uninstall) {
  try { Unregister-ScheduledTask -TaskName $Task -Confirm:$false } catch { }
  Remove-Item -LiteralPath $Dir -Recurse -Force -ErrorAction SilentlyContinue
  Write-Host 'Removed.'; exit 0
}

if ($Install) {
  try {
    New-Item -ItemType Directory -Path $Dir -Force | Out-Null
    $dst = Join-Path $Dir 'edb-helper-reset.ps1'
    Copy-Item -LiteralPath $MyInvocation.MyCommand.Path -Destination $dst -Force
    $a = New-ScheduledTaskAction -Execute "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$dst`""
    $p = New-ScheduledTaskPrincipal -UserId 'S-1-5-18' -LogonType ServiceAccount -RunLevel Highest
    $s = New-ScheduledTaskSettingsSet -ExecutionTimeLimit (New-TimeSpan -Minutes 3) -MultipleInstances IgnoreNew -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
    Register-ScheduledTask -TaskName $Task -Action $a -Principal $p -Settings $s -Force | Out-Null
    # signed-in users: read and start only (no change)
    $svc = New-Object -ComObject 'Schedule.Service'; $svc.Connect()
    $svc.GetFolder('\').GetTask($Task).SetSecurityDescriptor('D:(A;;FA;;;SY)(A;;FA;;;BA)(A;;GRGX;;;IU)', 0)
    Write-Host 'OK: printer reset installed.'; exit 0
  } catch { Write-Host "FAILED: $($_.Exception.Message)"; exit 1 }
}

# ---- the reset ----
$log = Join-Path $Dir 'reset.log'
function Log([string]$m) {
  try { if ((Test-Path $log) -and (Get-Item $log).Length -gt 200KB) { Remove-Item $log -Force }; Add-Content -Path $log -Value ((Get-Date).ToString('yyyy-MM-dd HH:mm:ss') + '  ' + $m) } catch { }
}
try {
  Log 'reset: start'
  Stop-Service -Name Spooler -Force
  # Samsung (USB vendor 04E8) devices that use the Windows USB printer driver only - never a phone or another Samsung device
  $dev = @(Get-CimInstance Win32_PnPEntity -Filter "Service='usbprint'" | Where-Object { $_.DeviceID -like 'USB\VID_04E8*' })
  Log "reset: $($dev.Count) Samsung USB printer(s)"
  foreach ($d in $dev) {
    try { Disable-PnpDevice -InstanceId $d.DeviceID -Confirm:$false; Start-Sleep -Seconds 2 } catch { Log "disable failed: $($_.Exception.Message)" }
    finally {
      for ($i = 0; $i -lt 3; $i++) { try { Enable-PnpDevice -InstanceId $d.DeviceID -Confirm:$false; Log "restarted $($d.DeviceID)"; break } catch { Log "enable failed: $($_.Exception.Message)"; Start-Sleep -Seconds 2 } }
    }
  }
} catch { Log "error: $($_.Exception.Message)" }
finally {
  for ($i = 0; $i -lt 5; $i++) { try { Start-Service -Name Spooler; break } catch { Log "spooler start failed: $($_.Exception.Message)"; Start-Sleep -Seconds 2 } }
  Log "reset: end, spooler $((Get-Service Spooler).Status)"
}
