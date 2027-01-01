@echo off
rem Portable Qwen secrets manager. Temp data stays on the drive.
setlocal
set "ROOT=%~dp0.."
set "NODE=%ROOT%\8_system\bin\windows-x64\qwen-code\node\node.exe"
if not exist "%NODE%" (
  echo ERROR: bundled Node.js not found.
  exit /b 1
)
"%NODE%" "%ROOT%\8_system\win-launcher.mjs" secrets %*
exit /b %ERRORLEVEL%
