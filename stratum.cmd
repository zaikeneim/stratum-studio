@echo off
rem Launches Stratum Studio.
rem   stratum          release build if present, otherwise development mode (tauri dev)
rem   stratum dev      always development mode, with hot reload
rem   stratum build    builds the release executable and installers, then launches it
setlocal
cd /d "%~dp0"
set "PATH=%USERPROFILE%\.cargo\bin;%PATH%"
set "EXE=src-tauri\target\release\stratum-studio.exe"

if not exist node_modules (
  echo Installing dependencies...
  call npm install || exit /b 1
)

if /i "%~1"=="build" (
  call npm run tauri build || exit /b 1
  start "" "%EXE%"
  exit /b 0
)

if /i not "%~1"=="dev" if exist "%EXE%" (
  start "" "%EXE%"
  exit /b 0
)

rem A Vite dev server already on port 1420 (another "stratum dev") is reused instead of failing.
netstat -ano | findstr /r /c:":1420 .*LISTENING" >nul && (
  echo Dev server already running on http://localhost:1420: reusing it.
  call npm run tauri dev -- --config scripts\tauri-dev-reuse.json
  exit /b
)
call npm run tauri dev
