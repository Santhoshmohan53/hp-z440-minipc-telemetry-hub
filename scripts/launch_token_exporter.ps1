$listening = Get-NetTCPConnection -LocalPort 9470 -State Listen -ErrorAction SilentlyContinue
if (-not $listening) {
    $cmd = '"C:\Users\user\AppData\Local\Programs\Python\Python310\pythonw.exe" "C:\Users\user\Documents\My Workspace\TOOLS\prometheus-3.15.1.windows-amd64\token_metrics_exporter.py"'
    $dir = "C:\Users\user\Documents\My Workspace\TOOLS\prometheus-3.15.1.windows-amd64"
    $class = [wmiclass]"Win32_Process"
    $result = $class.Create($cmd, $dir, $null)
    Write-Output "Launched Token Exporter with PID $($result.ProcessId)"
} else {
    Write-Output "Token Exporter already listening on port 9470."
}
