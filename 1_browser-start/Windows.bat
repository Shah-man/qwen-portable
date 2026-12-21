@echo off
rem Console code page: Qwen CLI writes UTF-8; cmd defaults to OEM (866)
rem and shows mojibake. Switch to UTF-8 and restore it on exit.
for /f "tokens=2 delims=:" %%C in ('chcp') do set "PC_OLDCP=%%C"
set "PC_OLDCP=%PC_OLDCP: =%"
chcp 65001 >nul
rem 1_browser-start/Windows.bat - open the portable browser (cookies on the USB).
rem On Windows Qwen shows the auth link in the terminal (NO_BROWSER=1);
rem open this browser and paste the link here. Nothing is written to the host.
title Qwen portable browser
cd /d "%~dp0.."
if not exist "%CD%\8_system\key.age" (
  "%CD%\8_system\bin\windows-x64\qwen-code\node\node.exe" "%CD%\8_system\secrets.mjs" --first-run
  if errorlevel 1 exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%CD%\8_system\browser-open.ps1" %*
