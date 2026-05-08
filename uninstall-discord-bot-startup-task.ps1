$taskName = "Translate Studio Discord Bot"

if (Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false
  Write-Output "Removed startup task: $taskName"
} else {
  Write-Output "Startup task was not installed: $taskName"
}
