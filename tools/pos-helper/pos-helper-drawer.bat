@echo off
rem Large Pami - receipt printer helper: opens the cash drawer only (no paper). The app is not needed.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0pos-helper.ps1" -TestDrawer
pause
