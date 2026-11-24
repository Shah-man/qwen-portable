@echo off
rem offline-start/Windows.bat - OFFLINE launcher (Windows): runs Qwen Code on
rem the LOCAL Qwen3-1.7B model via llama.cpp. No password, no internet needed.
rem Portable: everything on the USB, nothing installed on the host.
title Qwen Code (offline local)
cd /d "%~dp0.."
set "ROOT=%CD%\system"
if not exist "%ROOT%\offline-chat.mjs" goto :missing
if not exist "%CD%\offline\models\Qwen3-1.7B-Q4_K_M.gguf" goto :missing
"%ROOT%\bin\windows-x64\qwen-code\node\node.exe" "%ROOT%\offline-chat.mjs" "%ROOT%" windows-x64 %*
if errorlevel 1 pause
exit /b %ERRORLEVEL%
:missing
echo Offline kit not found (offline\models + system\offline-run.mjs).
pause
exit /b 1