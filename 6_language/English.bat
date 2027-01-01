@echo off
title Qwen language
setlocal
set "ROOT=%~dp0..\8_system"
set "NODE=%ROOT%\bin\windows-x64\qwen-code\node\node.exe"
if not exist "%NODE%" (
  echo ERROR: bundled Node.js not found.
  exit /b 1
)
"%NODE%" "%ROOT%\win-launcher.mjs" language en
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" if not defined PC_NO_PAUSE pause
exit /b %RC%
