import os
import paramiko

HOST = os.environ.get("MINIPC_SSH_HOST", "192.168.137.50")
USER = os.environ.get("MINIPC_SSH_USER", "ghost_mini")
PASSWORD = os.environ.get("MINIPC_SSH_PASS")

ssh = paramiko.SSHClient()
ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
ssh.connect(
    HOST,
    username=USER,
    password=PASSWORD,
    look_for_keys=True,
    allow_agent=True,
    timeout=6,
)

script = """
set -e
mkdir -p /home/ghost_mini/Desktop

# 1. Option 1: Web HUD
cat << 'EOF' > /home/ghost_mini/Desktop/Option1_Workstation_Web_HUD.desktop
[Desktop Entry]
Version=1.0
Type=Application
Name=Option 1: Workstation Web HUD
Comment=Real-time graphical gauges, Xeon 12-core meters & Quadro P400 GPU
Exec=/usr/bin/google-chrome --app=http://192.168.137.1:8080/stats
Icon=utilities-system-monitor
Terminal=false
Categories=System;Monitor;
EOF

# 2. Option 2: Terminal HUD
cat << 'EOF' > /home/ghost_mini/Desktop/Option2_Workstation_Terminal_HUD.desktop
[Desktop Entry]
Version=1.0
Type=Application
Name=Option 2: Workstation Terminal HUD
Comment=High-density terminal mission control telemetry
Exec=/usr/bin/qterminal -e python3 /home/ghost_mini/workstation_terminal_hud.py
Icon=utilities-terminal
Terminal=false
Categories=System;Monitor;
EOF

# 3. Option 3: Hardware Blueprint
cat << 'EOF' > /home/ghost_mini/Desktop/Option3_Hardware_Blueprint.desktop
[Desktop Entry]
Version=1.0
Type=Application
Name=Option 3: Hardware Blueprint & Sensors
Comment=Deep hardware specs, motherboard topology & sensor diagnostics
Exec=/usr/bin/google-chrome --app=http://192.168.137.1:8080/hardware
Icon=preferences-system
Terminal=false
Categories=System;Settings;
EOF

chmod +x /home/ghost_mini/Desktop/*.desktop
echo "SHORTCUTS_CREATED_SUCCESSFULLY"
"""

stdin, stdout, stderr = ssh.exec_command(script)
print("OUT:", stdout.read().decode())
print("ERR:", stderr.read().decode())
ssh.close()
