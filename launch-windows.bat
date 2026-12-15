@echo off
setlocal
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo Node.js 22 or newer is required to run Cadence Finance.
  echo Download the LTS installer from https://nodejs.org/ and run this file again.
  echo.
  pause
  exit /b 1
)

node --no-warnings bin\cadence-desktop.js
if errorlevel 1 (
  echo.
  echo Cadence Finance exited with an error.
  pause
  exit /b 1
)
