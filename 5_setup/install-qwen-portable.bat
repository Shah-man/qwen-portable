@echo off
rem Portable Qwen Code installer/updater. The Node path also works from WinPE.
setlocal
set "ROOT=%~dp0.."
set "NODE=%ROOT%\8_system\bin\windows-x64\qwen-code\node\node.exe"
if exist "%NODE%" goto :node_install
where powershell >nul 2>&1
if errorlevel 1 (
  echo ERROR: bundled Node.js and PowerShell are unavailable.
  exit /b 1
)
rem Cold source checkout: PowerShell bootstraps the first Node/Qwen download.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-qwen-portable.ps1" %*
exit /b %ERRORLEVEL%
:node_install
"%NODE%" "%ROOT%\8_system\win-launcher.mjs" install %*
exit /b %ERRORLEVEL%
