@echo off
rem pq.bat - short command launcher for Portable Qwen Code on Windows.
setlocal
set "ROOT=%~dp0"
if /i "%~1"=="update" goto :update
"%ROOT%8_system\bin\windows-x64\qwen-code\node\node.exe" "%ROOT%8_system\pq.mjs" %*
exit /b %ERRORLEVEL%
:update
set "NODE=%ROOT%8_system\bin\windows-x64\qwen-code\node\node.exe"
if not exist "%NODE%" goto :update_cold
rem Run from a disposable copy outside QWEN: a full update replaces the
rem bundled node.exe, and Windows cannot delete a running executable.
rem Direct Node also handles Esc/Ctrl+C during the build without cmd.exe's
rem "Terminate batch job (Y/N)?" question from an intermediate PowerShell.
set "UPD=%TEMP%\qwen-update-%RANDOM%-%RANDOM%"
mkdir "%UPD%" >nul 2>&1
if errorlevel 1 goto :update_cold
copy /y "%NODE%" "%UPD%\node.exe" >nul 2>&1
if errorlevel 1 goto :update_cleanup_cold
"%UPD%\node.exe" "%ROOT%5_setup\install-qwen-portable.mjs" %2 %3 %4 %5 %6 %7 %8 %9
set "RC=%ERRORLEVEL%"
rmdir /s /q "%UPD%" >nul 2>&1
exit /b %RC%
:update_cleanup_cold
rmdir /s /q "%UPD%" >nul 2>&1
:update_cold
powershell -NoProfile -ExecutionPolicy Bypass -File "%ROOT%5_setup\install-qwen-portable.ps1" %2 %3 %4 %5 %6 %7 %8 %9
exit /b %ERRORLEVEL%
