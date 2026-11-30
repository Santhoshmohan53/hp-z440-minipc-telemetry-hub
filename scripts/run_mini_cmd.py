import os
import sys
import paramiko

HOST = os.environ.get("MINIPC_SSH_HOST", "192.168.137.50")
USER = os.environ.get("MINIPC_SSH_USER", "ghost_mini")


def run(cmd):
    """Execute a command on the MiniPC via SSH key auth or MINIPC_SSH_PASS."""
    password = os.environ.get("MINIPC_SSH_PASS")
    ssh = paramiko.SSHClient()
    ssh.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    try:
        ssh.connect(
            HOST,
            username=USER,
            password=password,
            look_for_keys=True,
            allow_agent=True,
            timeout=6,
        )
    except paramiko.AuthenticationException as exc:
        if not password:
            raise RuntimeError(
                "SSH key authentication failed and MINIPC_SSH_PASS is not set."
            ) from exc
        raise
    try:
        stdin, stdout, stderr = ssh.exec_command(cmd)
        out = stdout.read().decode("utf-8", errors="replace")
        err = stderr.read().decode("utf-8", errors="replace")
    finally:
        ssh.close()
    if out:
        sys.stdout.buffer.write(out.encode("utf-8", errors="replace"))
        sys.stdout.buffer.flush()
    if err:
        sys.stderr.buffer.write(err.encode("utf-8", errors="replace"))
        sys.stderr.buffer.flush()

if __name__ == "__main__":
    if len(sys.argv) > 1:
        run(sys.argv[1])
