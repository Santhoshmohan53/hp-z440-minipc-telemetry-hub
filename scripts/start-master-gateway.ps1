$ErrorActionPreference = 'Stop'
$base = 'C:\Users\user\AppData\Local\MiniPC_Gateway'
$python = 'C:\Users\user\AppData\Local\Programs\Python\Python310\pythonw.exe'
$script = Join-Path $base 'lan_gateway.py'
Start-Process -FilePath $python -ArgumentList ('"' + $script + '"') -WorkingDirectory $base -WindowStyle Hidden
