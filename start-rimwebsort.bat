@echo off
cd /d "%~dp0"
rem Read the whole block before a fast-forward can replace this batch file.
(
where node >nul 2>&1
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "PATH=%ProgramFiles%\nodejs;%PATH%"
  ) else if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
    set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
  )
)
where node >nul 2>&1
if errorlevel 1 (
  echo Node.js 22.12+ is required to run RimWebSort.
  echo Run install-rimwebsort.bat first to install Node.js and dependencies.
  pause
  exit /b 1
)
if exist ".git" if exist "server\scripts\update-app.mjs" (
  node server\scripts\update-app.mjs --startup
  if errorlevel 1 exit /b 1
)
if not exist "node_modules" (
  echo Installing dependencies...
  call npm.cmd ci --ignore-scripts || exit /b 1
)
if not exist "dist\server\src\security\http.js" set "RWS_BUILD_REQUIRED=1"
if not exist "dist\server\src\index.js" set "RWS_BUILD_REQUIRED=1"
if defined RWS_BUILD_REQUIRED (
  echo Building RimWebSort...
  call npm.cmd run build || exit /b 1
)
node dist\server\src\index.js
exit /b
)
