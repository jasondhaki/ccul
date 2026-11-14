# Starts CMCCUL at Windows logon (registered as the "CMCCUL Server" scheduled task by scripts/install-autostart.ps1).
# Waits for Docker + the cmccul-pg database, then runs the production build on port 3123.
# Tailscale `serve` (configured once) keeps https://<pc>.<tailnet>.ts.net pointing at that port across reboots.
$ErrorActionPreference = "Continue"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
New-Item -ItemType Directory -Force -Path "$root\logs" | Out-Null
$log = "$root\logs\server.log"
function Log($m) { "$(Get-Date -Format 'dd-MM-yyyy HH:mm:ss')  $m" | Out-File -Append -Encoding utf8 $log }

# Already running? (e.g. the task was started twice) -> nothing to do.
if (Get-NetTCPConnection -LocalPort 3123 -State Listen -ErrorAction SilentlyContinue) { Log "Port 3123 already in use; not starting a second copy."; exit 0 }

# Docker Desktop starts with Windows; wait up to 5 minutes for it, then for the database.
$deadline = (Get-Date).AddMinutes(5)
while ((Get-Date) -lt $deadline) {
  docker info *> $null
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep -Seconds 5
}
docker start cmccul-pg *> $null
while ((Get-Date) -lt $deadline) {
  docker exec cmccul-pg pg_isready -U cmccul *> $null
  if ($LASTEXITCODE -eq 0) { break }
  Start-Sleep -Seconds 3
}
if ($LASTEXITCODE -ne 0) { Log "Database not ready after 5 minutes; starting anyway." }

Log "Starting CMCCUL on port 3123"
# Restart the server if it ever exits (crash, out of memory); the scheduled task itself runs once per logon.
while ($true) {
  cmd /c "npx next start -p 3123 >> `"$log`" 2>&1"  # cmd keeps the log UTF-8 (PowerShell 5.1 redirection writes UTF-16)
  Log "Server exited (code $LASTEXITCODE); restarting in 10 seconds."
  Start-Sleep -Seconds 10
}
