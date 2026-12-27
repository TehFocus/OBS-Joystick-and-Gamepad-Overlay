@echo off
title Stick Overlay
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel%==0 (
  py -3 stick_overlay.py %*
) else (
  python stick_overlay.py %*
)
if errorlevel 1 (
  echo.
  echo If Python is missing, install it from https://www.python.org/downloads/ and try again.
)
pause
