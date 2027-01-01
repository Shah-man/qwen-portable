@echo off
rem Portable Qwen Code cloud launcher. All logic is shared with WinPE.
setlocal
set "ROOT=%~dp0.."
set "NODE=%ROOT%\8_system\bin\windows-x64\qwen-code\node\node.exe"
if not exist "%NODE%" (
  echo ERROR: bundled Node.js not found.
  exit /b 1
)
"%NODE%" "%ROOT%\8_system\win-launcher.mjs" cloud %*
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" if not defined PC_NO_PAUSE pause
exit /b %RC%
