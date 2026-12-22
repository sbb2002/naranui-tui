@echo off
cd /d "%~dp0"
if not exist node_modules\electron\cli.js (
  call npm.cmd ci --no-audit --no-fund
  if errorlevel 1 (pause & exit /b 1)
)
rem Without the bundled Herdr Core the app still runs, on its basic terminal.
python -B scripts\package.py vendor
set ELECTRON_RUN_AS_NODE=
call npm.cmd start
if errorlevel 1 pause
