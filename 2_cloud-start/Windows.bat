@echo off
rem Console code page: Qwen CLI writes UTF-8; cmd defaults to OEM (866)
rem and shows mojibake. Switch to UTF-8 and restore it on exit.
for /f "tokens=2 delims=:" %%C in ('chcp') do set "PC_OLDCP=%%C"
set "PC_OLDCP=%PC_OLDCP: =%"
chcp 65001 >nul
rem 2_cloud-start/Windows.bat - portable Qwen Code CLOUD launcher (Windows x64).
rem Double-click opens a console window. This batch stays ASCII; localized
rem messages come from 8_system/say.mjs (or say.ps1 when Node is unavailable).
rem No VPN: Qwen works from Russia directly. If there is no internet, offers
rem the offline helper. Temp files go to %TEMP%\pc-qwen-* and are removed on
rem exit. The program runs straight from the drive; nothing is installed.

setlocal EnableExtensions DisableDelayedExpansion
title Qwen Code (portable)

rem Drop inherited QWEN*/DASHSCOPE*/OPENAI* variables (host settings, keys).
for /f "delims==" %%V in ('set QWEN 2^>nul') do set "%%V="
for /f "delims==" %%V in ('set DASHSCOPE 2^>nul') do set "%%V="
for /f "delims==" %%V in ('set OPENAI 2^>nul') do set "%%V="

rem Launchers live in 2_cloud-start/; everything else is one level up.
set "TOP=%~dp0.."
set "ROOT=%TOP%\8_system"
set "BIN=%ROOT%\bin\windows-x64"
set "QWEN=%BIN%\qwen-code"
set "NODE=%QWEN%\node\node.exe"
set "T="
set "RC=1"

rem ------------------------------------------------------------ checks
set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
if /i "%ARCH%"=="AMD64" goto :arch_ok
if /i "%ARCH%"=="ARM64" goto :arch_arm
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%\say.ps1" win_arch_unsupported "%ARCH%"
goto :fail
:arch_arm
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%\say.ps1" win_arm_note
:arch_ok

set "TAR=%SystemRoot%\System32\tar.exe"
if not exist "%QWEN%\node\node.exe" goto :no_bin
if not exist "%QWEN%\lib\cli-entry.js" goto :no_bin
if not exist "%BIN%\age.exe" goto :no_bin
if not exist "%TAR%" goto :no_tar
if not exist "%ROOT%\secret.age" goto :no_secret
if not exist "%ROOT%\key.age" goto :no_secret
goto :checks_ok
:no_bin
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%\say.ps1" win_bin_missing "%ROOT%"
goto :fail
:no_tar
powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%\say.ps1" win_tar_missing "%TAR%"
goto :fail
:no_secret
"%NODE%" "%ROOT%\secrets.mjs" --first-run
if errorlevel 1 goto :fail
if not exist "%ROOT%\secret.age" goto :no_secret
if not exist "%ROOT%\key.age" goto :no_secret
goto :checks_ok
:checks_ok

rem ------------------------------------------------------------ offline rescue
rem No internet? Point the user at the 3_offline-start launcher and stop. Do NOT
rem start the helper inline here: on some hosts it loads slowly and the window
rem looks hung. pause >nul keeps the window open without a prompt; the user
rem decides when to close it.
rem Connectivity: any HTTP response (even 4xx/5xx) means the network is up;
rem curl -f would misread rate-limits/server errors as "no internet". Try the
rem API host, then a fallback.
"%SystemRoot%\System32\curl.exe" -s --max-time 10 -o nul https://api.qwen.ai/compatible-mode/v1/models >nul 2>&1
if not errorlevel 1 goto :online
"%SystemRoot%\System32\curl.exe" -s --max-time 10 -o nul https://chat.qwen.ai >nul 2>&1
if not errorlevel 1 goto :online
echo.
"%NODE%" "%ROOT%\say.mjs" win_no_internet
"%NODE%" "%ROOT%\say.mjs" win_offline_hint
echo   3_offline-start\Windows.bat
echo.
pause >nul
if defined PC_OLDCP chcp %PC_OLDCP% >nul
endlocal & exit /b 0
:online

rem ------------------------------------------------------------ temp folder
for /d %%D in ("%TEMP%\pc-qwen-*") do call :sweep "%%~fD"

:mktemp
set "T=%TEMP%\pc-qwen-%RANDOM%%RANDOM%"
if exist "%T%" goto :mktemp
mkdir "%T%" 2>nul || goto :no_temp
mkdir "%T%\config" "%T%\runtime" "%T%\tmp" "%T%\s" 2>nul
powershell -NoProfile -NonInteractive -Command "$p=(Get-CimInstance Win32_Process -Filter 'ProcessId=$PID').ParentProcessId; Set-Content -LiteralPath '%T%\owner.pid' -Value $p" >nul 2>&1
if exist "%ROOT%\cleanup-watch.ps1" powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%ROOT%\cleanup-watch.ps1" >nul 2>&1
"%NODE%" "%ROOT%\say.mjs" win_temp_folder "%T%"
"%NODE%" "%ROOT%\say.mjs" win_temp_note
goto :temp_ok
:no_temp
"%NODE%" "%ROOT%\say.mjs" win_temp_fail "%TEMP%"
goto :fail
:temp_ok

rem ------------------------------------------------------------ client update
if not exist "%ROOT%\update-client.mjs" goto :update_done
if exist "%BIN%\.update" rmdir /s /q "%BIN%\.update" 2>nul
if exist "%QWEN%.old" rmdir /s /q "%QWEN%.old" 2>nul
"%NODE%" "%ROOT%\say.mjs" win_update_check
mkdir "%BIN%\.update" 2>nul
"%QWEN%\node\node.exe" "%ROOT%\update-client.mjs" "%BIN%" "%BIN%\.update"
if not exist "%BIN%\.update\READY" goto :update_done
set /p NEWVER=<"%BIN%\.update\READY"
"%NODE%" "%ROOT%\say.mjs" win_updating "%NEWVER%"
move "%QWEN%" "%QWEN%.old" >nul 2>&1 || goto :update_fail
move "%BIN%\.update\qwen-code" "%QWEN%" >nul 2>&1 || goto :update_fail
rmdir /s /q "%QWEN%.old" 2>nul
"%NODE%" "%ROOT%\say.mjs" win_updated "%NEWVER%"
goto :update_done
:update_fail
if not exist "%QWEN%" if exist "%QWEN%.old" move "%QWEN%.old" "%QWEN%" >nul 2>&1
"%NODE%" "%ROOT%\say.mjs" win_update_failed
:update_done
if exist "%BIN%\.update" rmdir /s /q "%BIN%\.update" 2>nul

rem ------------------------------------------------------------ secrets
"%NODE%" "%ROOT%\say.mjs" win_decrypt
set /a TRIES=0
:decrypt
set /a TRIES+=1
"%BIN%\age.exe" -d -i "%ROOT%\key.age" -o "%T%\s\secret.tar" "%ROOT%\secret.age" 2>"%T%\s\age.err"
if not errorlevel 1 goto :decrypted
del /f /q "%T%\s\secret.tar" 2>nul
findstr /l /c:"incorrect passphrase" "%T%\s\age.err" >nul 2>&1 || goto :age_failed
if %TRIES% lss 3 "%NODE%" "%ROOT%\say.mjs" win_wrong_password_retry
if %TRIES% lss 3 goto :decrypt
"%NODE%" "%ROOT%\say.mjs" win_wrong_password_3
goto :fail
:age_failed
type "%T%\s\age.err"
"%NODE%" "%ROOT%\say.mjs" win_decrypt_failed
goto :fail
:decrypted
del /f /q "%T%\s\age.err" 2>nul
"%TAR%" -xf "%T%\s\secret.tar" -C "%T%\s" >nul 2>&1
del /f /q "%T%\s\secret.tar" 2>nul

rem ------------------------------------------------------------ config
set "WK=%TOP%\9_work"
if not exist "%WK%" mkdir "%WK%"
xcopy /e /i /q /y "%ROOT%\defaults" "%T%\config" >nul 2>&1
if not exist "%T%\s\subscription_credentials.json" goto :no_creds
copy /y "%T%\s\subscription_credentials.json" "%T%\config\subscription_credentials.json" >nul
goto :creds_ok
:no_creds
"%NODE%" "%ROOT%\say.mjs" win_no_login
"%NODE%" "%ROOT%\say.mjs" win_login_autosave
:creds_ok

rem ------------------------------------------------------------ model check
"%NODE%" "%ROOT%\say.mjs" win_model_check
"%QWEN%\node\node.exe" "%ROOT%\check-model.mjs" "%T%\config\settings.json"

rem ------------------------------------------------------------ environment
set "QWEN_HOME=%T%\config"
set "QWEN_RUNTIME_DIR=%T%\runtime"
rem Qwen ignores BROWSER on Windows. Preload our narrow hook that redirects
rem only PowerShell Start-Process auth URLs to the portable Chromium.
if not exist "%ROOT%\browser\windows-x64\chrome.exe" goto :after_browser_hook
if not exist "%ROOT%\lib\qwen-browser-hook.cjs" goto :after_browser_hook
set "PC_USE_PORTABLE_HOOK=1"
"%NODE%" "%ROOT%\say.mjs" win_login_browser_hint
:after_browser_hook

rem ------------------------------------------------------------ run
"%NODE%" "%ROOT%\say.mjs" win_starting "%WK%"
echo.
pushd "%WK%"
set "QWEN_CODE_LAUNCHER_PATH=%QWEN%\bin\qwen.cmd"
if defined PC_USE_PORTABLE_HOOK (
    "%NODE%" --require "%ROOT%\lib\qwen-browser-hook.cjs" "%QWEN%\lib\cli-entry.js" %*
) else (
    call "%QWEN%\bin\qwen.cmd" %*
)
set "RC=%ERRORLEVEL%"
popd

rem ------------------------------------------------------------ save login back
if not exist "%T%\config\subscription_credentials.json" goto :save_done
if not exist "%ROOT%\key.pub" goto :save_done
if not exist "%T%\s\subscription_credentials.json" goto :save_do
fc /b "%T%\config\subscription_credentials.json" "%T%\s\subscription_credentials.json" >nul 2>&1 && goto :save_done
:save_do
"%NODE%" "%ROOT%\say.mjs" win_saving_login
"%TAR%" --format ustar --uid 0 --gid 0 --uname root --gname root -cf "%T%\s\new.tar" -C "%T%\config" subscription_credentials.json >nul 2>&1 || goto :save_fail
"%BIN%\age.exe" -R "%ROOT%\key.pub" -o "%ROOT%\secret.age.part" "%T%\s\new.tar" >nul 2>&1 || goto :save_fail
move /y "%ROOT%\secret.age.part" "%ROOT%\secret.age" >nul || goto :save_fail
del /f /q "%T%\s\new.tar" 2>nul
"%NODE%" "%ROOT%\say.mjs" win_secret_updated
goto :save_done
:save_fail
del /f /q "%T%\s\new.tar" "%ROOT%\secret.age.part" 2>nul
"%NODE%" "%ROOT%\say.mjs" win_secret_save_failed
:save_done
"%NODE%" "%ROOT%\say.mjs" win_exiting
goto :cleanup

rem ------------------------------------------------------------ cleanup
:fail
set "RC=1"
:cleanup
if not defined T goto :cleanup_done
if not exist "%T%" goto :cleanup_done
ping -n 2 127.0.0.1 >nul
rmdir /s /q "%T%" 2>nul
if not exist "%T%" goto :cleanup_done
ping -n 3 127.0.0.1 >nul
rmdir /s /q "%T%" 2>nul
if exist "%T%" "%NODE%" "%ROOT%\say.mjs" win_cleanup_warning "%T%"
:cleanup_done
if not "%RC%"=="0" pause
if defined PC_OLDCP chcp %PC_OLDCP% >nul
endlocal & exit /b %RC%

rem ------------------------------------------------------------ helpers
:sweep
setlocal
set "SW=%~1"
set "SWP="
if exist "%SW%\owner.pid" set /p SWP=<"%SW%\owner.pid"
if not defined SWP goto :sweep_old
tasklist /fi "PID eq %SWP%" 2>nul | find /i "%SWP%" >nul && goto :sweep_end
goto :sweep_rm
:sweep_old
forfiles /p "%SW%\.." /m "%~nx1" /d -1 /c "cmd /c rmdir /s /q @path" >nul 2>&1
goto :sweep_end
:sweep_rm
rmdir /s /q "%SW%" 2>nul
:sweep_end
endlocal
goto :eof
