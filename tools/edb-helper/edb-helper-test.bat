@echo off
rem Large Pami - edible print helper: prints ONE test page (colored bars, "EDB TEST", 10 cm rulers) on the L130,
rem through the same printing code the app uses. The app is not needed. Details are written to edb-helper.log.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0edb-helper.ps1" -TestPrint
pause
