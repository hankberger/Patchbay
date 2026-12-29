@echo off
setlocal
cd /d "%~dp0"
if exist "%ProgramFiles%\nodejs\node.exe" set "PATH=%ProgramFiles%\nodejs;%PATH%"
where.exe node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 24.12 or later, then open Play.cmd again.
  pause
  exit /b 1
)
if not exist node_modules\gltf-validator\package.json (
  echo Installing Patchbay's locked dependencies...
  call npm.cmd ci --ignore-scripts --no-fund
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node.exe scripts/launch.ts
if errorlevel 1 pause
