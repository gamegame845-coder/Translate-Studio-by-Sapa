Set-Location -LiteralPath $PSScriptRoot

$stdout = Join-Path $PSScriptRoot "server.out.log"
$stderr = Join-Path $PSScriptRoot "server.err.log"

node server.js 1>> $stdout 2>> $stderr
