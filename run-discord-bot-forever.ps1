Set-Location -LiteralPath $PSScriptRoot

$watchdogPid = Join-Path $PSScriptRoot "discord-bot-watchdog.pid"
$stdout = Join-Path $PSScriptRoot "discord-bot.out.log"
$stderr = Join-Path $PSScriptRoot "discord-bot.err.log"

Set-Content -LiteralPath $watchdogPid -Value $PID -Encoding ASCII

try {
  while ($true) {
    $startedAt = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    "[$startedAt] Starting Discord bot." | Add-Content -LiteralPath $stdout

    node discord-bot.js 1>> $stdout 2>> $stderr

    $exitCode = $LASTEXITCODE
    $stoppedAt = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
    "[$stoppedAt] Discord bot exited with code $exitCode. Restarting in 5 seconds." | Add-Content -LiteralPath $stdout

    Start-Sleep -Seconds 5
  }
} finally {
  if (Test-Path $watchdogPid) {
    Remove-Item -LiteralPath $watchdogPid -Force
  }
}
