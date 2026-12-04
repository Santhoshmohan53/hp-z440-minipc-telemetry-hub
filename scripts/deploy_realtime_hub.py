#!/usr/bin/env python3
"""
Deploy the 1 Hz Push Mini PC Hub (core/minipc_telemetry_collector.py + dist/)
to /home/ghost_mini/telemetry_capture on 192.168.137.50, restart the systemd
user service (telemetry-capture.service), and start z440_telemetry_pusher.py
detached on the HP Z440 Workstation.
"""

import os
import posixpath
import subprocess
import sys
import paramiko

HOST = os.environ.get("MINIPC_SSH_HOST", "192.168.137.50")
USER = os.environ.get("MINIPC_SSH_USER", "ghost_mini")
PASSWORD = os.environ.get("MINIPC_SSH_PASS")

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL_COLLECTOR = os.path.join(ROOT_DIR, "core", "minipc_telemetry_collector.py")
LOCAL_DIST = os.path.join(ROOT_DIR, "dist")
LOCAL_PUSHER = os.path.join(ROOT_DIR, "core", "z440_telemetry_pusher.py")

REMOTE_CAPTURE_DIR = f"/home/{USER}/telemetry_capture"
REMOTE_HUB_DIST_DIR = f"/home/{USER}/telemetry-hub/dist"


def connect_ssh():
    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    ssh.connect(HOST, username=USER, password=PASSWORD, look_for_keys=True, allow_agent=True, timeout=8)
    return ssh


def sftp_mkdir_p(sftp, remote_dir):
    parts = []
    cur = remote_dir
    while cur not in ("", "/"):
        parts.append(cur)
        cur = posixpath.dirname(cur)
    for d in reversed(parts):
        try:
            sftp.stat(d)
        except FileNotFoundError:
            sftp.mkdir(d)


def upload_dir(sftp, local_dir, remote_dir):
    sftp_mkdir_p(sftp, remote_dir)
    for root, _dirs, files in os.walk(local_dir):
        rel = os.path.relpath(root, local_dir).replace("\\", "/")
        target_dir = remote_dir if rel == "." else posixpath.join(remote_dir, rel)
        sftp_mkdir_p(sftp, target_dir)
        for fname in files:
            sftp.put(os.path.join(root, fname), posixpath.join(target_dir, fname))


def main():
    ssh = connect_ssh()
    try:
        print(f"Deploying to {USER}@{HOST}:{REMOTE_CAPTURE_DIR}")
        ssh.exec_command(
            f"cp -n {REMOTE_CAPTURE_DIR}/telemetry_collector.py {REMOTE_CAPTURE_DIR}/telemetry_collector.py.bak_pre_1hz 2>/dev/null || true"
        )
        sftp = ssh.open_sftp()
        sftp_mkdir_p(sftp, REMOTE_CAPTURE_DIR)
        sftp.put(LOCAL_COLLECTOR, posixpath.join(REMOTE_CAPTURE_DIR, "telemetry_collector.py"))
        upload_dir(sftp, LOCAL_DIST, posixpath.join(REMOTE_CAPTURE_DIR, "dist"))
        upload_dir(sftp, LOCAL_DIST, REMOTE_HUB_DIST_DIR)
        sftp.close()

        _, stdout, stderr = ssh.exec_command(
            "systemctl --user restart telemetry-capture.service && systemctl --user is-active telemetry-capture.service"
        )
        out = stdout.read().decode().strip()
        err = stderr.read().decode().strip()
        print(f"telemetry-capture.service status: {out}")
        if err:
            print(f"stderr: {err}")
    finally:
        ssh.close()

    # Restart Workstation 1 Hz pusher detached
    if sys.platform == "win32":
        pythonw = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
        exe = pythonw if os.path.exists(pythonw) else sys.executable
        subprocess.Popen(
            [exe, LOCAL_PUSHER],
            creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
            close_fds=True,
        )
        print("Started z440_telemetry_pusher.py detached on Workstation.")


if __name__ == "__main__":
    main()
