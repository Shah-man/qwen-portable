@echo off
rem Remove one portable QWEN folder. Works from cmd.exe and WinPE.
setlocal
set "ROOT=%~dp0.."
set "NODE=%ROOT%\8_system\bin\windows-x64\qwen-code\node\node.exe"
set "QWEN_UNINSTALL_KEEP_BAT=%~f0"
if not exist "%NODE%" goto :old_bootstrap
"%NODE%" "%ROOT%\8_system\win-launcher.mjs" uninstall %*
exit /b %ERRORLEVEL%
:old_bootstrap
where powershell >nul 2>&1
if errorlevel 1 (
  echo ERROR: bundled Node.js and PowerShell are unavailable.
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall-qwen-portable.ps1" %*
exit /b %ERRORLEVEL%
