@echo off
rem Large Pami - stops the receipt printer helper (only the PowerShell running pos-helper.ps1).
powershell.exe -NoProfile -Command "Get-CimInstance Win32_Process -Filter \"Name='powershell.exe'\" | Where-Object { $_.CommandLine -like '*pos-helper.ps1*' -and $_.CommandLine -notlike '*-Test*' -and $_.ProcessId -ne $PID } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Stopped.
timeout /t 2 /nobreak >nul
