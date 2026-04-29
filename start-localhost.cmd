@echo off
cd /d "%~dp0"

if exist server.pid (
  set /p EXISTING_PID=<server.pid
  tasklist /FI "PID eq %EXISTING_PID%" | find "%EXISTING_PID%" >nul 2>&1
  if not errorlevel 1 (
    echo Translate Studio by Sapa is already running on PID %EXISTING_PID%.
    exit /b 0
  )
)

start "" powershell.exe -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "%~dp0run-server-hidden.ps1"
echo Translate Studio by Sapa start requested on http://localhost:3000
