@echo off
rem pq.bat - single Windows entry point for all Portable Qwen Code modes.
setlocal
set "ROOT=%~dp0"
set "NODE=%ROOT%8_system\bin\windows-x64\qwen-code\node\node.exe"
if not exist "%NODE%" (
  echo ERROR: bundled Node.js not found.
  exit /b 1
)
"%NODE%" "%ROOT%8_system\win-launcher.mjs" pq %*
exit /b %ERRORLEVEL%
