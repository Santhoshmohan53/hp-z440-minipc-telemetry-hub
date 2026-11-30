#!/usr/bin/env python3
"""
Standalone Minimal HTTP Proxy Relay (:3128)
-------------------------------------------
Extracted from lan_gateway.py so Mini PC proxy traffic is isolated from
telemetry restarts and adds near-zero CPU overhead.
"""

import os
import select
import socket
import threading

PROXY_HOST = os.environ.get("PROXY_HOST", "0.0.0.0")
PROXY_PORT = int(os.environ.get("PROXY_PORT", "3128"))


def _relay(a: socket.socket, b: socket.socket):
    try:
        while True:
            r, _, _ = select.select([a, b], [], [], 60.0)
            if not r:
                break
            for s in r:
                data = s.recv(65536)
                if not data:
                    return
                (b if s is a else a).sendall(data)
    except Exception:
        pass
    finally:
        for s in (a, b):
            try:
                s.close()
            except Exception:
                pass


def _handle_client(client: socket.socket):
    remote = None
    try:
        req = client.recv(8192)
        if not req:
            client.close()
            return
        first_line = req.split(b"\r\n", 1)[0].decode("latin-1", "ignore")
        parts = first_line.split()
        if len(parts) < 2:
            client.close()
            return
        method, target = parts[0], parts[1]
        if method.upper() == "CONNECT":
            host, _, port_str = target.partition(":")
            port = int(port_str or 443)
            remote = socket.create_connection((host, port), timeout=10.0)
            client.sendall(b"HTTP/1.1 200 Connection Established\r\n\r\n")
        else:
            if target.startswith("http://"):
                rest = target[7:]
                host_port, _, path = rest.partition("/")
                host, _, port_str = host_port.partition(":")
                port = int(port_str or 80)
                remote = socket.create_connection((host, port), timeout=10.0)
                rebuilt = f"{method} /{path} HTTP/1.1\r\n".encode("latin-1") + req.split(b"\r\n", 1)[1]
                remote.sendall(rebuilt)
            else:
                client.close()
                return
        _relay(client, remote)
    except Exception:
        for s in (client, remote):
            if s:
                try:
                    s.close()
                except Exception:
                    pass


def main():
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    srv.bind((PROXY_HOST, PROXY_PORT))
    srv.listen(128)
    while True:
        client, _ = srv.accept()
        threading.Thread(target=_handle_client, args=(client,), daemon=True).start()


if __name__ == "__main__":
    main()
