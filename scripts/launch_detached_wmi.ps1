$wmi = [wmiclass]"Win32_Process"
$cmd = '"C:\Users\user\AppData\Local\Programs\Python\Python310\pythonw.exe" "C:\Users\user\AppData\Local\MiniPC_Gateway\lan_gateway.py"'
$dir = "C:\Users\user\AppData\Local\MiniPC_Gateway"
$res = $wmi.Create($cmd, $dir, $null)
Write-Host "WMI ReturnCode:" $res.ReturnValue "PID:" $res.ProcessId
