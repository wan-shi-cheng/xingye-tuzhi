@echo off
REM One-click static build using the bundled Node runtime.
setlocal
set "NODE=%~dp0.tools\node\node.exe"
set "NPM=%~dp0.tools\node\npm.cmd"
set "PATH=%~dp0.tools\node;%PATH%"
if not exist "%NODE%" (
  echo Bundled Node not found. Install Node.js 22.23.4+ from https://nodejs.org
  pause
  exit /b 1
)
call "%NPM%" run build
pause
