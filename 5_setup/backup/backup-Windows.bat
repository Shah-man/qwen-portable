@echo off
rem backup-Windows.bat - QWEN backup menu in QWEN; restores this backup when run inside a backup.
setlocal
set "HERE=%~dp0"
set "INST=%HERE%installer\5_setup\install-qwen-portable.bat"
if exist "%INST%" goto :restore
if exist "%HERE%..\..\8_system\start.sh" goto :menu
echo Error: run this from QWEN\5_setup\backup or from a QWEN backup folder.
exit /b 1

:menu
call "%HERE%..\..\pq.bat" backup %*
exit /b %ERRORLEVEL%

:restore
set "LANG=en"
if exist "%HERE%lang.conf" (
  for /f "usebackq tokens=1,* delims==" %%A in ("%HERE%lang.conf") do (
    if /i "%%A"=="LANG" set "LANG=%%B"
  )
)
set "TARGET_NAME=QWEN"
if exist "%HERE%target-name.txt" set /p TARGET_NAME=<"%HERE%target-name.txt"
set "DEST=%~dp0..\%TARGET_NAME%"
call "%INST%" "%DEST%" --lang %LANG% --restore "%HERE%"
exit /b %ERRORLEVEL%
