@echo off
cd /d "%~dp0"

if exist discord-bot-watchdog.pid (
  set /p WATCHDOG_PID=<discord-bot-watchdog.pid
  taskkill /PID %WATCHDOG_PID% /T /F >nul 2>&1
  del /f /q discord-bot-watchdog.pid >nul 2>&1
)

if exist discord-bot.pid (
  set /p BOT_PID=<discord-bot.pid
  taskkill /PID %BOT_PID% /T /F >nul 2>&1
  del /f /q discord-bot.pid >nul 2>&1
)

echo Discord translation bot stop requested.
