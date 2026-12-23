@echo off
rem Large Pami - run once. Installs the printer reset (Windows asks for administrator approval), then restarts the print helper.
powershell.exe -NoProfile -Command "try { $p = Start-Process powershell.exe -Verb RunAs -Wait -PassThru -ArgumentList '-NoProfile -ExecutionPolicy Bypass -File \"%~dp0edb-helper-reset.ps1\" -Install'; exit $p.ExitCode } catch { exit 1 }"
if errorlevel 1 (
  echo.
  echo FAILED - the printer reset was not installed. Take a photo of this window.
  pause
  exit /b 1
)
call "%~dp0edb-helper-stop.bat"
call "%~dp0edb-helper.bat"
echo.
echo OK - installed. You can close this window.
pause
