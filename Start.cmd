@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"
if "%DEJ_PORT%"=="" set "DEJ_PORT=4187"
set "URL=http://127.0.0.1:%DEJ_PORT%/"

where node.exe >nul 2>&1
if errorlevel 1 (
  echo [Dej] Node.js 20 or newer is required. Install it from https://nodejs.org/
  pause
  exit /b 1
)

node.exe -e "process.exit(Number(process.versions.node.split('.')[0]) < 20 ? 1 : 0)"
if errorlevel 1 (
  echo [Dej] Please upgrade Node.js to version 20 or newer.
  pause
  exit /b 1
)

if /i "%~1"=="--now" goto :start_server

:menu
cls
for /f "delims=" %%S in ('node.exe server.cjs --dm-status') do set "DM_STATE=%%S"
if "%DM_STATE%"=="SET" (
  set "DM_LABEL=SET (Password Protected)"
) else (
  set "DM_LABEL=NOT SET (Open Local DM)"
)
echo ====================================================
echo   Dej D^&D Server Console  (%URL%)
echo   DM Password: %DM_LABEL%
echo ====================================================
echo   [1] Start Server ^& Open Browser  (default)
echo   [2] Set / Change DM Password
echo   [3] Remove DM Password (open local DM)
echo   [4] Rotate DM Key (invalidate old ?gm= links)
echo   [0] Exit
echo ====================================================
set "CHOICE=1"
set /p "CHOICE=Choose an option [1]: "
if "%CHOICE%"=="" set "CHOICE=1"
if "%CHOICE%"=="1" goto :start_server
if "%CHOICE%"=="2" goto :set_dm_pass
if "%CHOICE%"=="3" goto :clear_dm_pass
if "%CHOICE%"=="4" goto :rotate_dm_key
if "%CHOICE%"=="0" exit /b 0
echo Invalid choice.
timeout /t 1 /nobreak >nul
goto :menu

:set_dm_pass
echo.
echo Setting / changing DM password (typing is hidden)...
echo Minimum 4 characters. Works even while server is already running!
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$s=Read-Host -AsSecureString 'Enter new DM password'; $b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Runtime.InteropServices.Marshal]::PtrToStringAuto($b)} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)}"`) do set "P1=%%P"
if "%P1%"=="" (
  echo Cancelled: empty password.
  pause
  goto :menu
)
for /f "usebackq delims=" %%P in (`powershell -NoProfile -Command "$s=Read-Host -AsSecureString 'Confirm DM password'; $b=[Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try {[Runtime.InteropServices.Marshal]::PtrToStringAuto($b)} finally {[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)}"`) do set "P2=%%P"
if not "%P1%"=="%P2%" (
  set "P1="
  set "P2="
  echo ERROR: Passwords do not match!
  pause
  goto :menu
)
set "DEJ_DM_PASS=%P1%"
set "P1="
set "P2="
node.exe server.cjs --dm-set
set "ERR=%ERRORLEVEL%"
set "DEJ_DM_PASS="
if not "%ERR%"=="0" (
  echo Failed to update DM password.
) else (
  echo.
  echo [OK] DM password saved ^(hashed with scrypt^). Old DM sessions were logged out.
)
pause
goto :menu

:clear_dm_pass
echo.
set "CONF="
set /p "CONF=Remove DM password and allow open local DM? (y/N): "
if /i not "%CONF%"=="y" goto :menu
node.exe server.cjs --dm-clear
echo [OK] DM password removed.
pause
goto :menu

:rotate_dm_key
echo.
set "CONF="
set /p "CONF=Generate a new data\admin.key? Old ?gm= links will stop working. (y/N): "
if /i not "%CONF%"=="y" goto :menu
node.exe server.cjs --dm-rotate-key
echo [OK] DM key rotated. Restart the server if it is currently running.
pause
goto :menu

:start_server
where curl.exe >nul 2>&1
if not errorlevel 1 (
  curl.exe --silent --fail --max-time 2 "%URL%api/import-sheet/status" >nul 2>&1
  if not errorlevel 1 (
    echo [Dej] Server is already running. Opening browser...
    start "" "%URL%"
    exit /b 0
  )
)
echo.
echo [Dej] Starting server on %URL%
echo [Dej] Keep this window open while playing. Press Ctrl+C to stop.
echo [Dej] To change DM password later, run Start.cmd again and choose [2].
start "" /b cmd /c "timeout /t 2 /nobreak >nul & start %URL%"
node.exe server.cjs
if errorlevel 1 (
  echo [Dej] Server stopped with an error.
)
pause
endlocal
