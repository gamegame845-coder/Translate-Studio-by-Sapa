@echo off
cd /d "%~dp0"

if not exist server.pid (
  echo No running server PID file was found.
  exit /b 0
)

set /p SERVER_PID=<server.pid
taskkill /PID %SERVER_PID% /T /F >nul 2>&1

if exist server.pid del /f /q server.pid >nul 2>&1

echo Translate Studio by Sapa stop requested.
