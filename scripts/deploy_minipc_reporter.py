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

reporter_code = r'''#!/usr/bin/env python3
import time
import json
import urllib.request
import os

WORKSTATION_URL = "http://192.168.137.1:8080/api/minipc_report"

def get_net_bytes():
    stats = {}
    try:
        with open("/proc/net/dev", "r") as f:
            lines = f.readlines()[2:]
        for line in lines:
            parts = line.strip().split(":")
            if len(parts) == 2:
                iface = parts[0].strip()
                vals = [int(x) for x in parts[1].split()]
                if iface in ["enp1s0", "wlxc025e9176bb5"]:
                    stats[iface] = (vals[0], vals[8])  # (rx_bytes, tx_bytes)
    except Exception:
        pass
    return stats

def get_cpu_temp():
    try:
        with open("/sys/class/thermal/thermal_zone0/temp", "r") as f:
            return round(int(f.read().strip()) / 1000.0, 1)
    except Exception:
        return 43.0

def main():
    prev_bytes = get_net_bytes()
    prev_time = time.time()
    
    while True:
        time.sleep(1.0)
        now = time.time()
        dt = max(0.001, now - prev_time)
        cur_bytes = get_net_bytes()
        temp_c = get_cpu_temp()

        lan_down = 0.0
        lan_up = 0.0
        wifi_down = 0.0
        wifi_up = 0.0

        if "enp1s0" in cur_bytes and "enp1s0" in prev_bytes:
            din = max(0, cur_bytes["enp1s0"][0] - prev_bytes["enp1s0"][0])
            dout = max(0, cur_bytes["enp1s0"][1] - prev_bytes["enp1s0"][1])
            lan_down = round((din * 8) / (dt * 1_000_000), 2)
            lan_up = round((dout * 8) / (dt * 1_000_000), 2)

        if "wlxc025e9176bb5" in cur_bytes and "wlxc025e9176bb5" in prev_bytes:
            din = max(0, cur_bytes["wlxc025e9176bb5"][0] - prev_bytes["wlxc025e9176bb5"][0])
            dout = max(0, cur_bytes["wlxc025e9176bb5"][1] - prev_bytes["wlxc025e9176bb5"][1])
            wifi_down = round((din * 8) / (dt * 1_000_000), 2)
            wifi_up = round((dout * 8) / (dt * 1_000_000), 2)

        prev_bytes = cur_bytes
        prev_time = now

        payload = {
            "cpu_temp_c": temp_c,
            "lan": {
                "name": "Wired 1 Gbps LAN (enp1s0)",
                "down_mbps": lan_down,
                "up_mbps": lan_up
            },
            "wifi": {
                "name": "Wi-Fi (wlxc025e9176bb5)",
                "down_mbps": wifi_down,
                "up_mbps": wifi_up
            }
        }

        try:
            req = urllib.request.Request(
                WORKSTATION_URL,
                data=json.dumps(payload).encode("utf-8"),
                headers={"Content-Type": "application/json"}
            )
            with urllib.request.urlopen(req, timeout=1.5) as resp:
                pass
        except Exception:
            pass

if __name__ == "__main__":
    main()
'''

sftp = ssh.open_sftp()
with sftp.file('/home/ghost_mini/minipc_telemetry_reporter.py', 'w') as f:
    f.write(reporter_code)
sftp.close()

# Make executable and launch in background
cmd = "chmod +x /home/ghost_mini/minipc_telemetry_reporter.py && killall -9 minipc_telemetry_reporter.py 2>/dev/null || true; nohup /home/ghost_mini/minipc_telemetry_reporter.py >/dev/null 2>&1 &"
stdin, stdout, stderr = ssh.exec_command(cmd)
stdout.read()

# Add to autostart so it runs forever on boot
autostart_entry = """[Desktop Entry]
Type=Application
Name=MiniPC Telemetry Reporter
Exec=/home/ghost_mini/minipc_telemetry_reporter.py
Hidden=false
NoDisplay=false
X-GNOME-Autostart-enabled=true
"""
with ssh.open_sftp().file('/home/ghost_mini/.config/autostart/minipc-reporter.desktop', 'w') as f:
    f.write(autostart_entry)

ssh.close()
print("Deployed and started minipc_telemetry_reporter.py on Mini PC.")
