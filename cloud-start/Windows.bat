@echo off
rem cloud-start/Windows.bat - portable Qwen Code CLOUD launcher (Windows x64).
rem Double-click opens a console window. Messages are ASCII on purpose.
rem No VPN: Qwen works from Russia directly. If there is no internet, offers
rem the offline helper. Temp files go to %TEMP%\pc-qwen-* and are removed on
rem exit. The program runs straight from the drive; nothing is installed.

setlocal EnableExtensions DisableDelayedExpansion
title Qwen Code (portable)

rem Drop inherited QWEN*/DASHSCOPE*/OPENAI* variables (host settings, keys).
for /f "delims==" %%V in ('set QWEN 2^>nul') do set "%%V="
for /f "delims==" %%V in ('set DASHSCOPE 2^>nul') do set "%%V="
for /f "delims==" %%V in ('set OPENAI 2^>nul') do set "%%V="

rem Launchers live in cloud-start/; everything else is one level up.
set "TOP=%~dp0.."
set "ROOT=%TOP%\system"
set "BIN=%ROOT%\bin\windows-x64"
set "QWEN=%BIN%\qwen-code"
set "T="
set "RC=1"

rem ------------------------------------------------------------ checks
set "ARCH=%PROCESSOR_ARCHITECTURE%"
if defined PROCESSOR_ARCHITEW6432 set "ARCH=%PROCESSOR_ARCHITEW6432%"
if /i "%ARCH%"=="AMD64" goto :arch_ok
if /i "%ARCH%"=="ARM64" goto :arch_arm
echo ERROR: unsupported processor architecture: %ARCH%
goto :fail
:arch_arm
echo Note: Windows on ARM - running the x64 build under emulation.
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
echo ERROR: binaries are missing in "%ROOT%". Run build.sh first.
goto :fail
:no_tar
echo ERROR: %TAR% not found. Windows 10 1803+ is required.
goto :fail
:no_secret
echo ERROR: secret.age / key.age not found. Create them with system/init-secret.sh (on Linux).
goto :fail
:checks_ok

rem ------------------------------------------------------------ offline rescue
rem No internet? Point the user at the offline-start launcher and stop. Do NOT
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
echo Internet is not available.
echo Start the offline helper manually from the offline-start folder:
echo   offline-start\Windows.bat
echo.
pause >nul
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
echo ==^> Temp folder: "%T%"
echo     (on Windows this is on the disk, not in RAM; it is deleted on exit)
goto :temp_ok
:no_temp
echo ERROR: cannot create a temp folder in "%TEMP%".
goto :fail
:temp_ok

rem ------------------------------------------------------------ client update
if not exist "%ROOT%\update-client.mjs" goto :update_done
if exist "%BIN%\.update" rmdir /s /q "%BIN%\.update" 2>nul
if exist "%QWEN%.old" rmdir /s /q "%QWEN%.old" 2>nul
echo ==^> Checking for client updates
mkdir "%BIN%\.update" 2>nul
"%QWEN%\node\node.exe" "%ROOT%\update-client.mjs" "%BIN%" "%BIN%\.update"
if not exist "%BIN%\.update\READY" goto :update_done
set /p NEWVER=<"%BIN%\.update\READY"
echo ==^> Updating client to v%NEWVER%
move "%QWEN%" "%QWEN%.old" >nul 2>&1 || goto :update_fail
move "%BIN%\.update\qwen-code" "%QWEN%" >nul 2>&1 || goto :update_fail
rmdir /s /q "%QWEN%.old" 2>nul
echo     client updated to v%NEWVER%
goto :update_done
:update_fail
if not exist "%QWEN%" if exist "%QWEN%.old" move "%QWEN%.old" "%QWEN%" >nul 2>&1
echo     could not update the client, keeping the current version
:update_done
if exist "%BIN%\.update" rmdir /s /q "%BIN%\.update" 2>nul

rem ------------------------------------------------------------ secrets
echo ==^> Decrypting secrets (enter your password)
set /a TRIES=0
:decrypt
set /a TRIES+=1
"%BIN%\age.exe" -d -i "%ROOT%\key.age" -o "%T%\s\secret.tar" "%ROOT%\secret.age" 2>"%T%\s\age.err"
if not errorlevel 1 goto :decrypted
del /f /q "%T%\s\secret.tar" 2>nul
findstr /l /c:"incorrect passphrase" "%T%\s\age.err" >nul 2>&1 || goto :age_failed
if %TRIES% lss 3 echo     Wrong password, try again.
if %TRIES% lss 3 goto :decrypt
echo ERROR: wrong password, 3 attempts.
goto :fail
:age_failed
type "%T%\s\age.err"
echo ERROR: could not decrypt secret.age, see the age message above.
goto :fail
:decrypted
del /f /q "%T%\s\age.err" 2>nul
"%TAR%" -xf "%T%\s\secret.tar" -C "%T%\s" >nul 2>&1
del /f /q "%T%\s\secret.tar" 2>nul

rem ------------------------------------------------------------ config
set "WK=%TOP%\work"
if not exist "%WK%" mkdir "%WK%"
xcopy /e /i /q /y "%ROOT%\defaults" "%T%\config" >nul 2>&1
if not exist "%T%\s\subscription_credentials.json" goto :no_creds
copy /y "%T%\s\subscription_credentials.json" "%T%\config\subscription_credentials.json" >nul
goto :creds_ok
:no_creds
echo     No login in the secret: run /auth inside Qwen on the first start.
echo     The login is saved back to secret.age automatically on exit.
:creds_ok

rem ------------------------------------------------------------ model check
echo ==^> Checking that the model is up to date
"%QWEN%\node\node.exe" "%ROOT%\check-model.mjs" "%T%\config\settings.json"

rem ------------------------------------------------------------ environment
set "QWEN_HOME=%T%\config"
set "QWEN_RUNTIME_DIR=%T%\runtime"
rem Windows ignores the BROWSER hook, so suppress the host browser: Qwen shows
rem the auth link in the terminal; open it in browser-start\Windows.bat (the
rem portable browser, cookies on the USB). Only when the browser is present.
if exist "%ROOT%\browser\windows-x64\chrome.exe" set "NO_BROWSER=1"

rem ------------------------------------------------------------ run
echo ==^> Starting Qwen Code in "%WK%"
echo.
pushd "%WK%"
call "%QWEN%\bin\qwen.cmd" %*
set "RC=%ERRORLEVEL%"
popd

rem ------------------------------------------------------------ save login back
if not exist "%T%\config\subscription_credentials.json" goto :save_done
if not exist "%ROOT%\key.pub" goto :save_done
if not exist "%T%\s\subscription_credentials.json" goto :save_do
fc /b "%T%\config\subscription_credentials.json" "%T%\s\subscription_credentials.json" >nul 2>&1 && goto :save_done
:save_do
echo ==^> Saving the Qwen login back to the drive
"%TAR%" --format ustar --uid 0 --gid 0 --uname root --gname root -cf "%T%\s\new.tar" -C "%T%\config" subscription_credentials.json >nul 2>&1 || goto :save_fail
"%BIN%\age.exe" -R "%ROOT%\key.pub" -o "%ROOT%\secret.age.part" "%T%\s\new.tar" >nul 2>&1 || goto :save_fail
move /y "%ROOT%\secret.age.part" "%ROOT%\secret.age" >nul || goto :save_fail
del /f /q "%T%\s\new.tar" 2>nul
echo     secret.age updated
goto :save_done
:save_fail
del /f /q "%T%\s\new.tar" "%ROOT%\secret.age.part" 2>nul
echo     could not update secret.age (login kept for this run only)
:save_done
echo ==^> Exiting: deleting temp files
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
if exist "%T%" echo WARNING: could not delete "%T%" - remove it by hand.
:cleanup_done
if not "%RC%"=="0" pause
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