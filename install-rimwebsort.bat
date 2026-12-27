@echo off
setlocal EnableExtensions EnableDelayedExpansion
cd /d "%~dp0"

set "CHECK_ONLY=0"
set "NO_PAUSE=0"
set "WITH_PYTHON=0"
set "WITH_TODDS=0"
set "EXIT_CODE=0"
set "NODE_OK=0"
set "NODE_VER="
set "NPM_VER="
set "HAS_WINGET=0"

:parse_args
if "%~1"=="" goto :args_done
if /i "%~1"=="--check" set "CHECK_ONLY=1"
if /i "%~1"=="--no-pause" set "NO_PAUSE=1"
if /i "%~1"=="--with-python" set "WITH_PYTHON=1"
if /i "%~1"=="--with-todds" set "WITH_TODDS=1"
shift
goto :parse_args

:args_done
where winget >nul 2>&1
if not errorlevel 1 set "HAS_WINGET=1"

echo ==================================================
echo RimWebSort Dependency ^& Environment Setup
echo ==================================================

call :find_node
if "%NODE_OK%"=="1" (
  echo [OK] Node.js !NODE_VER! detected ^(requires ^>= 22.12.0^).
) else (
  if "%CHECK_ONLY%"=="1" (
    echo [FAIL] Node.js 22.12.0+ is missing or outdated.
    set "EXIT_CODE=1"
    goto :finish
  )
  call :install_node
  if errorlevel 1 (
    set "EXIT_CODE=1"
    goto :finish
  )
)

for /f "delims=" %%V in ('call npm.cmd -v 2^>nul') do set "NPM_VER=%%V"
if not defined NPM_VER (
  echo [FAIL] npm was not found alongside Node.js.
  set "EXIT_CODE=1"
  goto :finish
)
echo [OK] npm !NPM_VER! detected.

if "%CHECK_ONLY%"=="1" (
  if exist "node_modules" (
    echo [OK] node_modules directory exists.
  ) else (
    echo [INFO] node_modules directory has not been installed yet.
  )
  if exist "dist\server\src\index.js" (
    echo [OK] Production build ^(dist\server\src\index.js^) exists.
  ) else (
    echo [INFO] Production build has not been generated yet.
  )
) else (
  call :install_npm_deps
  if errorlevel 1 (
    set "EXIT_CODE=1"
    goto :finish
  )
)

call :check_python
call :check_todds
goto :finish

:find_node
set "NODE_OK=0"
set "NODE_VER="
where node >nul 2>&1
if errorlevel 1 (
  if exist "%ProgramFiles%\nodejs\node.exe" (
    set "PATH=%ProgramFiles%\nodejs;!PATH!"
  ) else if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" (
    set "PATH=%LOCALAPPDATA%\Programs\nodejs;!PATH!"
  )
)
where node >nul 2>&1
if errorlevel 1 goto :eof

for /f "delims=" %%V in ('node -v 2^>nul') do set "NODE_VER=%%V"
if not defined NODE_VER goto :eof

set "NODE_MAJ="
set "NODE_MIN="
for /f "tokens=1,2 delims=v." %%A in ("!NODE_VER!") do (
  set "NODE_MAJ=%%A"
  set "NODE_MIN=%%B"
)
if not defined NODE_MAJ goto :eof
if not defined NODE_MIN set "NODE_MIN=0"
if !NODE_MAJ! GTR 22 (
  set "NODE_OK=1"
) else if !NODE_MAJ! EQU 22 if !NODE_MIN! GEQ 12 (
  set "NODE_OK=1"
)
goto :eof

:install_node
if not "%HAS_WINGET%"=="1" (
  echo [FAIL] Node.js 22.12+ is required, and winget is not available.
  echo Install Node.js 22 LTS or newer manually from https://nodejs.org/ and re-run this script.
  exit /b 1
)
echo [STEP] Installing Node.js LTS via winget ^(OpenJS.NodeJS.LTS^)...
winget install --id OpenJS.NodeJS.LTS --exact --source winget --accept-package-agreements --accept-source-agreements
if errorlevel 1 (
  echo [FAIL] winget installation of Node.js LTS failed.
  echo Install Node.js 22 LTS or newer manually from https://nodejs.org/ and re-run this script.
  exit /b 1
)
call :refresh_path
call :find_node
if not "%NODE_OK%"=="1" (
  echo [FAIL] Node.js was installed, but node ^>= 22.12.0 is not reachable in this shell yet.
  echo Close this window, open a new terminal, and run install-rimwebsort.bat again.
  exit /b 1
)
echo [OK] Node.js !NODE_VER! is ready.
exit /b 0

:refresh_path
set "SYS_PATH="
set "USR_PATH="
for /f "tokens=2,*" %%A in ('reg query "HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment" /v Path 2^>nul ^| findstr /i "Path"') do set "SYS_PATH=%%B"
for /f "tokens=2,*" %%A in ('reg query "HKCU\Environment" /v Path 2^>nul ^| findstr /i "Path"') do set "USR_PATH=%%B"
if defined SYS_PATH if defined USR_PATH (
  set "PATH=!SYS_PATH!;!USR_PATH!;!PATH!"
) else if defined SYS_PATH (
  set "PATH=!SYS_PATH!;!PATH!"
) else if defined USR_PATH (
  set "PATH=!USR_PATH!;!PATH!"
)
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;!PATH!"
if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "PATH=%LOCALAPPDATA%\Programs\nodejs;!PATH!"
goto :eof

:install_npm_deps
if exist "server\src\index.ts" (
  echo [STEP] Source checkout detected. Installing npm dependencies...
  call npm.cmd ci --ignore-scripts --no-audit --no-fund
  if errorlevel 1 (
    echo [FAIL] npm install failed.
    exit /b 1
  )
  echo [STEP] Building RimWebSort production bundle...
  call npm.cmd run build
  if errorlevel 1 (
    echo [FAIL] npm run build failed.
    exit /b 1
  )
) else (
  echo [STEP] Portable package detected. Installing production npm dependencies...
  call npm.cmd ci --ignore-scripts --omit=dev --no-audit --no-fund
  if errorlevel 1 (
    echo [FAIL] npm install --omit=dev failed.
    exit /b 1
  )
)
echo [OK] RimWebSort dependencies are ready.
exit /b 0

:check_python
set "PY_OK=0"
where py >nul 2>&1
if not errorlevel 1 (
  py -3 -c "import sys, struct; raise SystemExit(0 if sys.version_info >= (3, 10) and struct.calcsize('P') * 8 == 64 else 1)" >nul 2>&1
  if not errorlevel 1 set "PY_OK=1"
)
if "%PY_OK%"=="0" (
  where python >nul 2>&1
  if not errorlevel 1 (
    python -c "import sys, struct; raise SystemExit(0 if sys.version_info >= (3, 10) and struct.calcsize('P') * 8 == 64 else 1)" >nul 2>&1
    if not errorlevel 1 set "PY_OK=1"
  )
)
if "%PY_OK%"=="1" (
  echo [OK] 64-bit Python 3.10+ found ^(Steam Workshop subscribe/unsubscribe ready^).
  goto :eof
)
echo [OPTIONAL] 64-bit Python 3.10+ not found ^(required only for direct Steam subscribe/unsubscribe^).
if "%CHECK_ONLY%"=="1" goto :eof
if "%HAS_WINGET%"=="0" (
  echo           Install Python 3.12 ^(64-bit^) from https://www.python.org/ if you want direct Steam UGC actions.
  goto :eof
)
set "DO_PY=0"
if "%WITH_PYTHON%"=="1" (
  set "DO_PY=1"
) else if "%NO_PAUSE%"=="0" (
  set "ANS="
  set /p "ANS=Install optional Python 3.12 (64-bit) via winget? [y/N]: "
  if /i "!ANS!"=="y" set "DO_PY=1"
  if /i "!ANS!"=="yes" set "DO_PY=1"
)
if "%DO_PY%"=="1" (
  echo [STEP] Installing Python 3.12 ^(64-bit^) via winget...
  winget install --id Python.Python.3.12 --exact --source winget --accept-package-agreements --accept-source-agreements
  if errorlevel 1 (
    echo [WARN] Python installation failed or was cancelled. Continuing without Python.
  ) else (
    echo [OK] Python 3.12 installation finished.
  )
)
goto :eof

:check_todds
if exist "tools\todds\todds.exe" (
  echo [OK] todds texture optimizer found ^(tools\todds\todds.exe^).
  goto :eof
)
echo [OPTIONAL] tools\todds\todds.exe not found ^(required only for DDS texture optimization^).
if "%CHECK_ONLY%"=="1" goto :eof
set "DO_TODDS=0"
if "%WITH_TODDS%"=="1" (
  set "DO_TODDS=1"
) else if "%NO_PAUSE%"=="0" (
  set "ANS="
  set /p "ANS=Install optional todds 0.4.1 texture optimizer? [y/N]: "
  if /i "!ANS!"=="y" set "DO_TODDS=1"
  if /i "!ANS!"=="yes" set "DO_TODDS=1"
)
if "%DO_TODDS%"=="1" (
  echo [STEP] Installing todds 0.4.1...
  call npm.cmd run install:todds
  if errorlevel 1 (
    echo [WARN] todds installation failed. You can retry later with npm.cmd run install:todds.
  ) else (
    echo [OK] todds 0.4.1 installed in tools\todds.
  )
)
goto :eof

:finish
echo.
if "%EXIT_CODE%"=="0" (
  if "%CHECK_ONLY%"=="1" (
    echo Environment check completed successfully.
  ) else (
    echo Setup complete. Run start-rimwebsort.bat to launch RimWebSort.
  )
) else (
  echo Setup finished with errors ^(exit code %EXIT_CODE%^).
)
if "%NO_PAUSE%"=="0" pause
endlocal & exit /b %EXIT_CODE%
