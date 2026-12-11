# Run once as Administrator to register LibreHardwareMonitor at logon (elevated) and start it immediately.
$ErrorActionPreference = 'Stop'
$exe = 'C:\Tools\LibreHardwareMonitor\LibreHardwareMonitor.exe'
if (-not (Test-Path $exe)) {
    throw "LibreHardwareMonitor not found at $exe"
}
schtasks /create /tn "LibreHardwareMonitor" /tr "`"$exe`"" /sc ONLOGON /rl HIGHEST /f
schtasks /run /tn "LibreHardwareMonitor"
Start-Sleep -Seconds 3
Invoke-RestMethod 'http://127.0.0.1:8086/data.json' -TimeoutSec 3 | Out-Null
Write-Host "LibreHardwareMonitor is running and serving http://127.0.0.1:8086/data.json"
