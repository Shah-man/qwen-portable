@echo off
rem install-qwen-portable.bat - double-click installer for Windows 10 1803+ / 11.
rem Runs install-qwen-portable.ps1, which fetches Node and hands over to install-qwen-portable.mjs.
setlocal EnableDelayedExpansion
cd /d "%~dp0"

rem --- Administrator privilege check ---
net session >nul 2>&1
if errorlevel 1 (
  if /i "%~1"=="--elevated" (
    powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0..\8_system\say.ps1" setup_admin_failed
    exit /b 1
  )

  powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0..\8_system\say.ps1" setup_requesting_admin
  set "QWEN_BAT=%~f0"
  set "QWEN_DIR=%~dp0"
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$cmd = 'cd /d \"' + $env:QWEN_DIR + '\" && call \"' + $env:QWEN_BAT + '\" --elevated'; Start-Process -FilePath 'cmd.exe' -Verb RunAs -ArgumentList '/d','/k',$cmd"
  exit /b 0
)

rem Filter out internal --elevated flag so it is not forwarded to the installer scripts
set "FORWARD_ARGS="
for %%A in (%*) do (
  if /i not "%%~A"=="--elevated" (
    set "FORWARD_ARGS=!FORWARD_ARGS! %%A"
  )
)

cd /d "%~dp0"
where powershell >nul 2>&1
if errorlevel 1 (
  "%~dp0..\8_system\bin\windows-x64\qwen-code\node\node.exe" "%~dp0..\8_system\say.mjs" setup_powershell_missing
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-qwen-portable.ps1"!FORWARD_ARGS!
set RC=%ERRORLEVEL%
if not "%RC%"=="0" (
  echo.
  powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0..\8_system\say.ps1" setup_build_failed "%RC%"
)
exit /b %RC%
