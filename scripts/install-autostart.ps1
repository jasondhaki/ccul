# One-time setup: run CMCCUL automatically when this Windows user logs on.
#   powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
# Remove with: Unregister-ScheduledTask -TaskName "CMCCUL Server" -Confirm:$false
$script = Join-Path $PSScriptRoot "start-server.ps1"
$action = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`"" -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
Register-ScheduledTask -TaskName "CMCCUL Server" -Action $action -Trigger $trigger -Settings $settings -Description "CMCCUL core banking app on port 3123 (served over Tailscale)" -Force | Out-Null
Write-Output "Installed: 'CMCCUL Server' starts at logon of $env:USERNAME. Logs: logs\server.log"
