@echo off
rem Local offline Qwen3 model. Works from cmd.exe and WinPE without PowerShell.
setlocal
set "ROOT=%~dp0.."
set "NODE=%ROOT%\8_system\bin\windows-x64\qwen-code\node\node.exe"
if not exist "%NODE%" (
  echo ERROR: bundled Node.js not found.
  exit /b 1
)
"%NODE%" "%ROOT%\8_system\win-launcher.mjs" offline %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" if not defined PC_NO_PAUSE pause
exit /b %RC%
