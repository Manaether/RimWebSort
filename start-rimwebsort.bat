@echo off
cd /d "%~dp0"
if not exist "node_modules" (
  echo Installing dependencies...
  call npm.cmd install || exit /b 1
)
if not exist "dist\server\src\index.js" (
  echo Building RimWebSort...
  call npm.cmd run build || exit /b 1
)
echo Starting RimWebSort on http://127.0.0.1:4173 ...
start "" http://127.0.0.1:4173
node dist\server\src\index.js
