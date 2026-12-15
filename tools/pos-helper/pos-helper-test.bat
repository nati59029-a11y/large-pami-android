@echo off
rem Large Pami - receipt printer helper: prints ONE short test receipt (POS HELPER TEST + cut). The app is not needed.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0pos-helper.ps1" -TestPrint
pause
