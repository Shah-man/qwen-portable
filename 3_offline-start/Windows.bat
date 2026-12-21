@echo off
rem Console code page: Qwen CLI writes UTF-8; cmd defaults to OEM (866)
rem and shows mojibake. Switch to UTF-8 and restore it on exit.
for /f "tokens=2 delims=:" %%C in ('chcp') do set "PC_OLDCP=%%C"
set "PC_OLDCP=%PC_OLDCP: =%"
chcp 65001 >nul
rem 3_offline-start/Windows.bat - OFFLINE launcher (Windows): runs Qwen Code on
rem the LOCAL Qwen3-1.7B model via llama.cpp. No password, no internet needed.
rem Portable: everything on the USB, nothing installed on the host.
title Qwen Code (offline local)
cd /d "%~dp0.."
set "ROOT=%CD%\8_system"
if not exist "%ROOT%\offline-chat.mjs" goto :missing
if not exist "%CD%\7_offline\models\Qwen3-1.7B-Q4_K_M.gguf" goto :missing
"%ROOT%\bin\windows-x64\qwen-code\node\node.exe" "%ROOT%\offline-chat.mjs" "%ROOT%" windows-x64 %*
if errorlevel 1 pause
if defined PC_OLDCP chcp %PC_OLDCP% >nul
exit /b %ERRORLEVEL%
:missing
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%\say.ps1" win_offline_missing
pause
if defined PC_OLDCP chcp %PC_OLDCP% >nul
exit /b 1
