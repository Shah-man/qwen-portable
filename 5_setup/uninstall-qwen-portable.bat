@echo off
rem uninstall-qwen-portable.bat - localized Windows uninstaller wrapper.
rem All logic and Unicode text live in the PowerShell script and messages.tsv.
rem Keep this file ASCII-only and do not change the console code page.
setlocal
set "QWEN_UNINSTALL_KEEP_BAT=%~f0"
set "QWEN_REMOVE_DIR=%~dp0.."
rem The folder being removed contains this BAT. Leave it before deletion so
rem cmd.exe does not hold QWEN\5_setup as its current directory.
cd /d "%TEMP%"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall-qwen-portable.ps1" %*
set "RC=%ERRORLEVEL%"
if not defined QWEN_NO_PAUSE (
  echo.
  pause
)
rem PowerShell leaves only this running BAT and its parent folders. After this
rem cmd.exe exits, a detached helper removes that small skeleton: cmd cannot
rem delete its own running batch file without printing a "file not found" error.
if "%RC%"=="0" if exist "%QWEN_UNINSTALL_KEEP_BAT%" (
  cd /d "%TEMP%"
  start "" /b cmd.exe /d /c "ping -n 3 127.0.0.1 >nul & rmdir /s /q "%QWEN_REMOVE_DIR%" >nul 2>nul"
)
exit /b %RC%
