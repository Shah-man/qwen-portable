@echo off
title Qwen language
set "ROOT=%~dp0..\8_system"
set "NODE=%ROOT%\bin\windows-x64\qwen-code\node\node.exe"
if not exist "%NODE%" goto :missing
"%NODE%" "%ROOT%\set-lang.mjs" ru
set "RC=%ERRORLEVEL%"
if not "%RC%"=="0" goto :failed
ping -n 3 127.0.0.1 >nul
goto :done
:failed
pause
goto :done
:missing
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%\say.ps1" win_node_missing
pause
set "RC=1"
:done
exit /b %RC%
