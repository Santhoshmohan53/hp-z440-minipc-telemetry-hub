#!/usr/bin/env python3
"""
Deploy the 1 Hz Push Mini PC Hub (core/minipc_telemetry_collector.py + dist/)
to /home/ghost_mini/telemetry_capture on 192.168.137.50 with:
  - Fresh Vite build from checked-out commit + Git SHA verification
  - SSH host key verification (RejectPolicy + system known_hosts)
  - Pre-deployment code, dist/, and SQLite hot backup
  - Non-destructive schema migration + PRAGMA integrity_check
  - Post-deployment /health & build_sha verification with automatic rollback
  - Clean restart of z440_telemetry_pusher.py on Windows
"""

import json
import os
import posixpath
import subprocess
import sys

HOST = os.environ.get("MINIPC_SSH_HOST", "192.168.137.50")
USER = os.environ.get("MINIPC_SSH_USER", "ghost_mini")
API_PORT = int(os.environ.get("TELEMETRY_API_PORT", "8085"))

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
LOCAL_COLLECTOR = os.path.join(ROOT_DIR, "core", "minipc_telemetry_collector.py")
LOCAL_DIST = os.path.join(ROOT_DIR, "dist")
LOCAL_PUSHER = os.path.join(ROOT_DIR, "core", "z440_telemetry_pusher.py")

REMOTE_CAPTURE_DIR = f"/home/{USER}/telemetry_capture"
REMOTE_HUB_DIST_DIR = f"/home/{USER}/telemetry-hub/dist"

SSH_OPTS = [
    "-o", "BatchMode=yes",
    "-o", "StrictHostKeyChecking=yes",
    "-o", "ConnectTimeout=10",
]
SSH_TARGET = f"{USER}@{HOST}"


def get_git_sha() -> str:
    return subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT_DIR, text=True).strip()


def build_frontend(expected_sha: str):
    npm_cmd = "npm.cmd" if sys.platform == "win32" else "npm"
    print(f"Building frontend dist/ for commit {expected_sha}...")
    subprocess.run([npm_cmd, "run", "build"], cwd=ROOT_DIR, check=True)
    ver_path = os.path.join(LOCAL_DIST, "version.json")
    if not os.path.isfile(ver_path):
        raise RuntimeError("dist/version.json missing after build")
    with open(ver_path, "r", encoding="utf-8") as f:
        ver = json.load(f)
    if ver.get("gitSha") != expected_sha:
        raise RuntimeError(f"Build SHA mismatch: {ver.get('gitSha')} != {expected_sha}")
    print(f"Verified dist/version.json gitSha={expected_sha}")


def run_ssh(cmd: str) -> tuple[int, str, str]:
    proc = subprocess.run(
        ["ssh", *SSH_OPTS, SSH_TARGET, cmd],
        capture_output=True,
        text=True,
        check=False,
    )
    return proc.returncode, proc.stdout.strip(), proc.stderr.strip()


def scp_file(local_path: str, remote_path: str):
    subprocess.run(
        ["scp", *SSH_OPTS, local_path, f"{SSH_TARGET}:{remote_path}"],
        check=True,
    )


def upload_dir(local_dir: str, remote_dir: str):
    remote_parent = posixpath.dirname(remote_dir.rstrip("/"))
    code, out, err = run_ssh(f"rm -rf {remote_dir} && mkdir -p {remote_parent}")
    if code != 0:
        raise RuntimeError(f"Failed preparing remote directory {remote_dir}: code={code} out={out} err={err}")
    subprocess.run(
        ["scp", "-r", *SSH_OPTS, local_dir, f"{SSH_TARGET}:{remote_parent}/"],
        check=True,
    )


def rollback(sha: str):
    print(f"ROLLBACK triggered for {sha}...")
    cmd = (
        f"cp -f {REMOTE_CAPTURE_DIR}/telemetry_collector.py.bak_{sha} {REMOTE_CAPTURE_DIR}/telemetry_collector.py 2>/dev/null || true; "
        f"if [ -d {REMOTE_CAPTURE_DIR}/dist.bak_{sha} ]; then rm -rf {REMOTE_CAPTURE_DIR}/dist && mv {REMOTE_CAPTURE_DIR}/dist.bak_{sha} {REMOTE_CAPTURE_DIR}/dist; fi; "
        f"if [ -f {REMOTE_CAPTURE_DIR}/hub_telemetry.db.bak_{sha} ]; then cp -f {REMOTE_CAPTURE_DIR}/hub_telemetry.db.bak_{sha} {REMOTE_CAPTURE_DIR}/hub_telemetry.db; fi; "
        "systemctl --user restart telemetry-capture.service"
    )
    run_ssh(cmd)


def main():
    sha = get_git_sha()
    build_frontend(sha)

    print(f"Creating pre-deployment backups on {SSH_TARGET}:{REMOTE_CAPTURE_DIR}...")
    backup_cmd = (
        f"mkdir -p {REMOTE_CAPTURE_DIR} && "
        f"cp -f {REMOTE_CAPTURE_DIR}/telemetry_collector.py {REMOTE_CAPTURE_DIR}/telemetry_collector.py.bak_{sha} 2>/dev/null || true; "
        f"rm -rf {REMOTE_CAPTURE_DIR}/dist.bak_{sha} && cp -r {REMOTE_CAPTURE_DIR}/dist {REMOTE_CAPTURE_DIR}/dist.bak_{sha} 2>/dev/null || true; "
        f"python3 -c \"import sqlite3; s=sqlite3.connect('{REMOTE_CAPTURE_DIR}/hub_telemetry.db'); d=sqlite3.connect('{REMOTE_CAPTURE_DIR}/hub_telemetry.db.bak_{sha}'); s.backup(d); d.close(); s.close(); print(sqlite3.connect('{REMOTE_CAPTURE_DIR}/hub_telemetry.db.bak_{sha}').execute('PRAGMA integrity_check').fetchone()[0])\""
    )
    code, out, err = run_ssh(backup_cmd)
    if code != 0 or "ok" not in out:
        raise RuntimeError(f"Pre-deploy DB backup failed: code={code} out={out} err={err}")
    print(f"Pre-deploy backup integrity: {out}")

    scp_file(LOCAL_COLLECTOR, posixpath.join(REMOTE_CAPTURE_DIR, "telemetry_collector.py"))
    upload_dir(LOCAL_DIST, posixpath.join(REMOTE_CAPTURE_DIR, "dist"))
    upload_dir(LOCAL_DIST, REMOTE_HUB_DIST_DIR)

    code, out, err = run_ssh(
        f"python3 {REMOTE_CAPTURE_DIR}/telemetry_collector.py --migrate-only && "
        f"python3 -c \"import sqlite3; print(sqlite3.connect('{REMOTE_CAPTURE_DIR}/hub_telemetry.db').execute('PRAGMA integrity_check').fetchone()[0])\""
    )
    if code != 0 or "ok" not in out:
        rollback(sha)
        raise RuntimeError(f"Migration failed: code={code} out={out} err={err}")

    code, out, err = run_ssh(
        "systemctl --user restart telemetry-capture.service && sleep 2 && systemctl --user is-active telemetry-capture.service"
    )
    if code != 0 or "active" not in out:
        rollback(sha)
        raise RuntimeError(f"Service restart failed: {out} {err}")

    # Post-deploy /health & build_sha check
    health_cmd = (
        f"python3 -c \"import urllib.request, json; "
        f"r=json.loads(urllib.request.urlopen('http://{HOST}:{API_PORT}/health', timeout=4).read().decode()); "
        f"print(json.dumps(r)); "
        f"assert r['status']=='healthy' and r['db_writable'] and r['build_sha']=='{sha}'\""
    )
    code, out, err = run_ssh(health_cmd)
    if code != 0:
        rollback(sha)
        raise RuntimeError(f"Post-deploy health check failed: {out} {err}")
    print(f"Post-deploy health verified: {out}")

    # Restart Workstation 1 Hz pusher cleanly on Windows
    if sys.platform == "win32":
        subprocess.run(
            ["powershell", "-NoProfile", "-Command",
             "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*z440_telemetry_pusher.py*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"],
            check=False,
        )
        pythonw = os.path.join(os.path.dirname(sys.executable), "pythonw.exe")
        exe = pythonw if os.path.exists(pythonw) else sys.executable
        subprocess.Popen(
            [exe, LOCAL_PUSHER],
            creationflags=subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP,
            close_fds=True,
        )
        print("Restarted z440_telemetry_pusher.py detached on Workstation.")


if __name__ == "__main__":
    main()
