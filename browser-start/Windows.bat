@echo off
rem browser-start/Windows.bat — open the portable browser (cookies on the USB).
rem On Windows Qwen shows the auth link in the terminal (NO_BROWSER=1);
rem open this browser and paste the link here. Nothing is written to the host.
title Qwen portable browser
cd /d "%~dp0.."
powershell -NoProfile -ExecutionPolicy Bypass -File "%CD%\system\browser-open.ps1" %*