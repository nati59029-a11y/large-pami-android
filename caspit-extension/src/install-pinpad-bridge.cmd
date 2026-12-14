@echo off
rem Large Pami - Caspit extension: one-time setup of the credit terminal bridge (test). "install-pinpad-bridge.cmd remove" uninstalls.
if /i "%~1"=="remove" (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0pinpad\install.ps1" -Remove
) else (
  powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0pinpad\install.ps1"
)
