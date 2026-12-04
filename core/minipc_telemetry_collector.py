#!/usr/bin/env python3
"""
Mini PC Consolidated Telemetry Hub, Compute Engine & Dashboard Server
---------------------------------------------------------------------
Receives 1 Hz push frames from the HP Z440 Workstation over 1 Gbps LAN,
computes Health Score, Alerts, Pearson Correlations, and 7-Day Baselines,
persists snapshots every 15s (+ immediate debounced event writes) to SQLite WAL,
streams real-time 1 Hz updates over SSE (/api/telemetry/stream), and serves
the Stitch React dashboard (dist/) on port 8085.
"""

from contextlib import contextmanager
import datetime
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import ipaddress
import json
import logging
import math
import mimetypes
import os
import queue
import signal
import sqlite3
import sys
import threading
import time

# ==========================================
# CONFIGURATION
# ==========================================
SNAPSHOT_INTERVAL_SEC = 15.0
STALE_AFTER_SEC = 4.0
OFFLINE_AFTER_SEC = 12.0
RETENTION_DAYS = 30
API_HOST = os.environ.get("TELEMETRY_API_HOST", "0.0.0.0")
API_PORT = int(os.environ.get("TELEMETRY_API_PORT", "8085"))
MAX_CHART_POINTS = 300
BUSY_TIMEOUT_MS = 5000
EVENT_COOLDOWN_SEC = 10.0

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.environ.get("TELEMETRY_DB_PATH", os.path.join(BASE_DIR, "hub_telemetry.db"))


def _resolve_dist_dir():
    for candidate in (
        os.environ.get("STITCH_DIST_DIR", ""),
        os.path.join(BASE_DIR, "dist"),
        os.path.join(os.path.dirname(BASE_DIR), "dist"),
    ):
        if candidate and os.path.isfile(os.path.join(candidate, "index.html")):
            return os.path.abspath(candidate)
    return os.path.join(os.path.dirname(BASE_DIR), "dist")


DIST_DIR = _resolve_dist_dir()

ALLOWED_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("192.168.137.0/24"),
    ipaddress.ip_network("192.168.10.0/24"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
]

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [minipc_hub] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
logger = logging.getLogger("minipc_hub")

# ==========================================
# GLOBAL RUNTIME STATE (STRICTLY SCOPED LOCKS)
# ==========================================
shutdown_event = threading.Event()
state_lock = threading.Lock()
sse_lock = threading.Lock()
sse_clients: set[queue.Queue] = set()
db_write_queue: queue.Queue = queue.Queue(maxsize=256)

latest_state = {
    "workstation": {},
    "minipc": {},
    "alerts": [],
    "health_score": 100,
    "last_ws_ingest_mono": None,
    "last_ws_ingest_iso": None,
    "last_ws_seq": None,
    "last_snapshot_mono": 0.0,
    "workstation_online": False,
    "workstation_stale": True,
}

# Cache for Mini PC self-net delta and 60s baselines/correlations
_prev_mini_cpu = None
_prev_mini_net = None
_prev_mini_net_mono = None
_cached_baselines = None
_cached_baselines_mono = 0.0
_cached_corr = None
_cached_corr_mono = 0.0


# ==========================================
# DATABASE UTILITIES & SINGLE WRITER THREAD
# ==========================================
@contextmanager
def get_db_connection(timeout=10.0):
    conn = sqlite3.connect(DB_PATH, timeout=timeout)
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute(f"PRAGMA busy_timeout={BUSY_TIMEOUT_MS};")
        conn.execute("PRAGMA synchronous=NORMAL;")
        yield conn
    finally:
        conn.close()


def init_db():
    with get_db_connection() as conn:
        cur = conn.cursor()
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                cpu_pct REAL,
                cpu_temp REAL,
                cpu_clock_mhz INTEGER,
                ram_pct REAL,
                ram_used_gb REAL,
                ddr4_bw_pct REAL,
                gpu_util_pct REAL,
                gpu_vram_mb REAL,
                gpu_temp REAL,
                io_total_mbs REAL,
                io_queue_weight REAL,
                ollama_loaded INTEGER,
                ollama_model TEXT,
                prompt_eval_speed REAL,
                eval_speed REAL,
                throughput REAL,
                spend_usd REAL,
                total_tokens INTEGER,
                fresh_tokens INTEGER,
                cache_hit_pct REAL,
                burn_rate REAL
            );
            """
        )
        cur.execute("CREATE INDEX IF NOT EXISTS idx_snapshots_ts ON snapshots(timestamp);")
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                timestamp TEXT NOT NULL,
                event_type TEXT NOT NULL,
                summary TEXT NOT NULL,
                details TEXT
            );
            """
        )
        cur.execute("CREATE INDEX IF NOT EXISTS idx_events_ts ON events(timestamp);")
        conn.commit()


def db_writer_loop():
    """Single serialized writer thread for SQLite WAL to prevent write-lock contention."""
    while not shutdown_event.is_set() or not db_write_queue.empty():
        try:
            item = db_write_queue.get(timeout=0.5)
        except queue.Empty:
            continue
        kind, payload = item
        try:
            with get_db_connection(timeout=10.0) as conn:
                cur = conn.cursor()
                if kind == "snapshot":
                    cur.execute(
                        """
                        INSERT INTO snapshots (
                            timestamp, cpu_pct, cpu_temp, cpu_clock_mhz, ram_pct, ram_used_gb,
                            gpu_util_pct, gpu_vram_mb, gpu_temp, io_total_mbs,
                            ollama_loaded, ollama_model, prompt_eval_speed, eval_speed
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        payload,
                    )
                elif kind == "event":
                    cur.execute(
                        "INSERT INTO events (timestamp, event_type, summary, details) VALUES (?, ?, ?, ?)",
                        payload,
                    )
                conn.commit()
        except Exception as exc:
            logger.error(f"DB writer error ({kind}): {exc}")
        finally:
            db_write_queue.task_done()


def enqueue_db_write(kind: str, payload: tuple):
    try:
        db_write_queue.put_nowait((kind, payload))
    except queue.Full:
        logger.warning(f"DB write queue full; dropping {kind}")


def purge_old_data():
    try:
        with get_db_connection(timeout=20.0) as conn:
            cur = conn.cursor()
            cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=RETENTION_DAYS)).isoformat()
            cur.execute("DELETE FROM snapshots WHERE timestamp < ?", (cutoff,))
            cur.execute("DELETE FROM events WHERE timestamp < ?", (cutoff,))
            conn.commit()
            cur.execute("PRAGMA wal_checkpoint(PASSIVE);")
    except Exception as exc:
        logger.error(f"Retention purge error: {exc}")


# ==========================================
# MINI PC LOCAL SELF-SAMPLING (DEBIAN LINUX)
# ==========================================
def sample_minipc_local() -> dict:
    global _prev_mini_cpu, _prev_mini_net, _prev_mini_net_mono
    now = time.time()
    out = {"timestamp": now}

    # CPU % from /proc/stat
    try:
        with open("/proc/stat", "r", encoding="utf-8") as f:
            parts = f.readline().split()
        if parts and parts[0] == "cpu":
            vals = [int(x) for x in parts[1:]]
            idle = vals[3] + (vals[4] if len(vals) > 4 else 0)
            total = sum(vals)
            if _prev_mini_cpu is not None:
                d_idle = idle - _prev_mini_cpu[0]
                d_total = total - _prev_mini_cpu[1]
                if d_total > 0:
                    out["cpu_pct"] = round(max(0.0, min(100.0, (d_total - d_idle) * 100.0 / d_total)), 1)
            _prev_mini_cpu = (idle, total)
    except Exception:
        pass

    # CPU Temp from sysfs
    for tz in ("/sys/class/thermal/thermal_zone0/temp", "/sys/class/thermal/thermal_zone1/temp"):
        try:
            if os.path.exists(tz):
                with open(tz, "r", encoding="utf-8") as f:
                    val = int(f.read().strip())
                out["cpu_temp_c"] = round(val / 1000.0 if val > 1000 else float(val), 1)
                break
        except Exception:
            pass

    # Memory from /proc/meminfo
    try:
        meminfo = {}
        with open("/proc/meminfo", "r", encoding="utf-8") as f:
            for line in f:
                k, v = line.split(":", 1)
                meminfo[k.strip()] = int(v.strip().split()[0])
        total_kb = meminfo.get("MemTotal", 0)
        avail_kb = meminfo.get("MemAvailable", meminfo.get("MemFree", 0))
        if total_kb > 0:
            used_kb = total_kb - avail_kb
            out["memory"] = {
                "total_gb": round(total_kb / (1024 * 1024), 2),
                "used_gb": round(used_kb / (1024 * 1024), 2),
                "used_pct": round(used_kb * 100.0 / total_kb, 1),
            }
    except Exception:
        pass

    # Disk from os.statvfs('/')
    try:
        if hasattr(os, "statvfs"):
            st = os.statvfs("/")
            total_b = st.f_blocks * st.f_frsize
            free_b = st.f_bavail * st.f_frsize
            if total_b > 0:
                out["storage"] = {
                    "total_gb": round(total_b / (1024 ** 3), 1),
                    "free_gb": round(free_b / (1024 ** 3), 1),
                    "used_pct": round((total_b - free_b) * 100.0 / total_b, 1),
                }
    except Exception:
        pass

    # Network from /proc/net/dev
    try:
        now_mono = time.monotonic()
        cur_net = {}
        net_out = {}
        with open("/proc/net/dev", "r", encoding="utf-8") as f:
            for line in f.readlines()[2:]:
                iface, rest = line.split(":", 1)
                iface = iface.strip()
                if iface == "lo":
                    continue
                cols = rest.split()
                rx_b, tx_b = int(cols[0]), int(cols[8])
                cur_net[iface] = (rx_b, tx_b)
                down_mbps, up_mbps = 0.0, 0.0
                if _prev_mini_net and iface in _prev_mini_net and _prev_mini_net_mono:
                    dt = now_mono - _prev_mini_net_mono
                    if dt > 0.05:
                        down_mbps = round(max(0, rx_b - _prev_mini_net[iface][0]) * 8.0 / (dt * 1_000_000.0), 3)
                        up_mbps = round(max(0, tx_b - _prev_mini_net[iface][1]) * 8.0 / (dt * 1_000_000.0), 3)
                net_out[iface] = {"down_mbps": down_mbps, "up_mbps": up_mbps}
        _prev_mini_net = cur_net
        _prev_mini_net_mono = now_mono
        out["network"] = net_out
    except Exception:
        pass

    return out


# ==========================================
# ALERT & HEALTH SCORE ENGINE (DEBOUNCED)
# ==========================================
class AlertEngine:
    RULES = [
        ("ALERT-RAM-HIGH", "Memory", "HP Z440 RAM Pressure", 88.0, 95.0),
        ("ALERT-VRAM-HIGH", "GPU", "Quadro P400 VRAM Pressure", 88.0, 96.0),
        ("ALERT-GPU-TEMP", "Thermal", "Quadro P400 High Temperature", 78.0, 88.0),
        ("ALERT-CPU-HIGH", "CPU", "HP Z440 Sustained CPU Load", 90.0, 98.0),
    ]

    def __init__(self):
        self.active_states = {}  # rule_id -> (severity, last_write_mono)

    def evaluate(self, ws: dict, ws_stale: bool, ws_online: bool):
        score = 100
        alerts = []
        triggered_events = []
        now_mono = time.monotonic()
        now_ts = time.time()

        if not ws_online or ws_stale:
            score -= 35
            alerts.append(
                {
                    "rule_id": "ALERT-WS-STALE",
                    "title": "Workstation Telemetry Stale / Offline" if not ws_online else "Workstation Push Delayed (>4s)",
                    "severity": "critical" if not ws_online else "warning",
                    "state": "active",
                    "subsystem": "Network / Push",
                    "ts": now_ts,
                    "details": "No 1 Hz frame received from 192.168.137.1 within threshold.",
                }
            )

        mem_pct = ws.get("memory", {}).get("used_pct")
        gpu = ws.get("gpu", {})
        vram_tot = gpu.get("vram_total_mb") or 2048.0
        vram_used = gpu.get("vram_used_mb")
        vram_pct = (vram_used * 100.0 / vram_tot) if (isinstance(vram_used, (int, float)) and vram_tot > 0) else None
        gpu_temp = gpu.get("temp_c")
        cpu_pct = ws.get("cpu", {}).get("usage_pct")

        values = {
            "ALERT-RAM-HIGH": (mem_pct, "%"),
            "ALERT-VRAM-HIGH": (vram_pct, "%"),
            "ALERT-GPU-TEMP": (gpu_temp, "°C"),
            "ALERT-CPU-HIGH": (cpu_pct, "%"),
        }

        for rule_id, subsys, title, warn_t, crit_t in self.RULES:
            val, unit = values[rule_id]
            new_sev = None
            if isinstance(val, (int, float)):
                if val >= crit_t:
                    new_sev = "critical"
                    score -= 20
                elif val >= warn_t:
                    new_sev = "warning"
                    score -= 10

            prev_entry = self.active_states.get(rule_id)
            prev_sev = prev_entry[0] if prev_entry else None
            last_write = prev_entry[1] if prev_entry else 0.0

            if new_sev is not None:
                alerts.append(
                    {
                        "rule_id": rule_id,
                        "title": title,
                        "severity": new_sev,
                        "state": "active",
                        "subsystem": subsys,
                        "ts": now_ts,
                        "details": f"Measured {val:.1f}{unit} (warn {warn_t}{unit}, crit {crit_t}{unit})",
                    }
                )
                # Write immediately on new trigger or escalation (debounced by EVENT_COOLDOWN_SEC)
                if (prev_sev is None or (prev_sev == "warning" and new_sev == "critical")) and (
                    now_mono - last_write >= EVENT_COOLDOWN_SEC
                ):
                    self.active_states[rule_id] = (new_sev, now_mono)
                    triggered_events.append((rule_id, f"{title} ({new_sev.upper()})", f"{val:.1f}{unit}"))
                elif prev_sev is None:
                    self.active_states[rule_id] = (new_sev, last_write)
            elif prev_sev is not None:
                # Resolved
                if now_mono - last_write >= EVENT_COOLDOWN_SEC:
                    triggered_events.append((f"{rule_id}_RESOLVED", f"{title} resolved", f"Returned below {warn_t}{unit}"))
                self.active_states.pop(rule_id, None)

        return max(0, min(100, int(score))), alerts, triggered_events


alert_engine = AlertEngine()


# ==========================================
# PAYLOAD FORMATTERS (UI CONTRACT)
# ==========================================
def _format_uptime(uptime_sec) -> str:
    if not isinstance(uptime_sec, (int, float)) or uptime_sec < 0:
        return "UNAVAILABLE"
    mins = int(uptime_sec // 60)
    days, rem = divmod(mins, 1440)
    hours, mins = divmod(rem, 60)
    return f"{days}d {hours}h" if days > 0 else f"{hours}h {mins}m"


def _sum_net(net_obj):
    if not isinstance(net_obj, dict) or not net_obj:
        return None, None
    rx = tx = 0.0
    found = False
    for nic in net_obj.values():
        if isinstance(nic, dict):
            if isinstance(nic.get("down_mbps"), (int, float)):
                rx += float(nic["down_mbps"])
                found = True
            if isinstance(nic.get("up_mbps"), (int, float)):
                tx += float(nic["up_mbps"])
                found = True
    return (round(rx, 2), round(tx, 2)) if found else (None, None)


def build_ui_payload() -> dict:
    with state_lock:
        ws = dict(latest_state["workstation"])
        mini = dict(latest_state["minipc"])
        alerts = list(latest_state["alerts"])
        health_score = latest_state["health_score"]
        ws_online = latest_state["workstation_online"]
        ws_stale = latest_state["workstation_stale"]
        last_mono = latest_state["last_ws_ingest_mono"]
        seq = latest_state["last_ws_seq"]

    age_sec = round(time.monotonic() - last_mono, 2) if last_mono is not None else None
    ws_quality = "STALE" if (ws_online and ws_stale) else ("LIVE" if ws_online else "UNAVAILABLE")

    ws_rx, ws_tx = _sum_net(ws.get("network"))
    mini_rx, mini_tx = _sum_net(mini.get("network"))
    services = ws.get("services") if isinstance(ws.get("services"), dict) else {}
    srv_vals = list(services.values())
    srv_up = sum(1 for s in srv_vals if isinstance(s, dict) and s.get("online") is True)

    cpu = ws.get("cpu", {})
    mem = ws.get("memory", {})
    gpu = ws.get("gpu", {})
    stor = ws.get("storage", {})
    llama = ws.get("llama", {})
    sensors = ws.get("sensors", {})

    z440_patch = {
        "quality": ws_quality,
        "sourceId": "z440-1hz-push@192.168.137.1",
        "sampledAtIso": ws.get("iso_timestamp") or datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "uptime": _format_uptime(ws.get("uptime_sec")),
        "healthScore": health_score,
        "cpuUtil": cpu.get("usage_pct"),
        "cpuClock": round(cpu["freq_mhz"] / 1000.0, 2) if isinstance(cpu.get("freq_mhz"), (int, float)) else None,
        "cpuTemp": cpu.get("temp_c"),
        "perCorePct": cpu.get("per_core_pct") or [],
        "gpuLoad": gpu.get("util_pct"),
        "gpuTemp": gpu.get("temp_c"),
        "gpuVramUsed": round(gpu["vram_used_mb"] / 1024.0, 2) if isinstance(gpu.get("vram_used_mb"), (int, float)) else None,
        "gpuVramTotal": round(gpu["vram_total_mb"] / 1024.0, 2) if isinstance(gpu.get("vram_total_mb"), (int, float)) else 2.0,
        "gpuPower": gpu.get("power_w"),
        "ramPct": mem.get("used_pct"),
        "ramUsedGb": mem.get("used_gb"),
        "ramFreeGb": mem.get("available_gb"),
        "ramTotalGb": round(mem["total_gb"], 1) if isinstance(mem.get("total_gb"), (int, float)) else 32.0,
        "storagePct": stor.get("c_used_pct"),
        "storageTotalGb": round(stor["c_total_gb"]) if isinstance(stor.get("c_total_gb"), (int, float)) else 512,
        "storageUsedGb": (
            round(stor["c_total_gb"] - stor["c_free_gb"])
            if isinstance(stor.get("c_total_gb"), (int, float)) and isinstance(stor.get("c_free_gb"), (int, float))
            else None
        ),
        "storageReadMbps": stor.get("read_mbps"),
        "storageWriteMbps": stor.get("write_mbps"),
        "activeModel": llama.get("model") or "UNAVAILABLE",
        "concurrentReq": llama.get("slots_active"),
        "tokensPerSec": llama.get("gen_tok_s"),
        "promptEvalTps": llama.get("prompt_tok_s"),
        "netRxMbps": ws_rx,
        "netTxMbps": ws_tx,
        "servicesUp": srv_up if srv_vals else None,
        "servicesTotal": len(srv_vals) if srv_vals else None,
        "sensors": sensors,
    }

    mini_mem = mini.get("memory", {})
    mini_stor = mini.get("storage", {})
    minipc_patch = {
        "verifiedInventory": True,
        "quality": "LIVE" if mini.get("timestamp") else "UNAVAILABLE",
        "sourceId": "minipc-local@192.168.137.50",
        "sampledAtIso": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "healthScore": health_score,
        "cpuUtil": mini.get("cpu_pct"),
        "cpuTemp": mini.get("cpu_temp_c"),
        "ramPct": mini_mem.get("used_pct"),
        "ramUsedGb": mini_mem.get("used_gb"),
        "ramTotalGb": mini_mem.get("total_gb"),
        "ramFreeGb": (
            round(mini_mem["total_gb"] - mini_mem["used_gb"], 2)
            if isinstance(mini_mem.get("total_gb"), (int, float)) and isinstance(mini_mem.get("used_gb"), (int, float))
            else None
        ),
        "storagePct": mini_stor.get("used_pct"),
        "storageTotalGb": mini_stor.get("total_gb"),
        "storageUsedGb": (
            round(mini_stor["total_gb"] - mini_stor["free_gb"], 1)
            if isinstance(mini_stor.get("total_gb"), (int, float)) and isinstance(mini_stor.get("free_gb"), (int, float))
            else None
        ),
        "netRxMbps": mini_rx,
        "netTxMbps": mini_tx,
        "osLabel": "Debian 13 (Minipc)",
    }

    incidents = [
        {
            "id": str(a.get("rule_id")),
            "title": str(a.get("title")),
            "severity": a.get("severity", "info"),
            "status": "active",
            "freshness": "LIVE",
            "sourceId": "minipc-alert-engine@192.168.137.50",
            "isDemoFixture": False,
            "subsystem": str(a.get("subsystem", "Telemetry")),
            "timestamp": datetime.datetime.fromtimestamp(a["ts"], tz=datetime.timezone.utc).isoformat(),
            "acknowledged": False,
            "silenced": False,
            "metrics": [{"label": "Details", "value": str(a.get("details", ""))}],
            "rca": str(a.get("details", "")),
            "notes": [],
        }
        for a in alerts
    ]

    return {
        "connected": True,
        "mode": "minipc_push_1hz",
        "pollCadenceSec": 1.0,
        "collectorSeq": seq,
        "workstationOnline": ws_online,
        "workstationStale": ws_stale,
        "workstationAgeSec": age_sec,
        "healthScore": health_score,
        "profiles": {"z440": z440_patch, "minipc": minipc_patch},
        "incidents": incidents,
    }


def broadcast_sse(payload: dict):
    msg = f"event: telemetry\ndata: {json.dumps(payload, separators=(',', ':'))}\n\n".encode("utf-8")
    with sse_lock:
        clients = list(sse_clients)
    for q in clients:
        if q.full():
            try:
                q.get_nowait()
            except queue.Empty:
                pass
        try:
            q.put_nowait(msg)
        except queue.Full:
            pass


# ==========================================
# MINI PC ANALYTICS: CORRELATIONS & 7D BASELINES
# ==========================================
def compute_correlations() -> dict:
    global _cached_corr, _cached_corr_mono
    now_mono = time.monotonic()
    if _cached_corr is not None and (now_mono - _cached_corr_mono) < 15.0:
        return _cached_corr

    cols = [
        ("cpu_pct", "CPU Load %"),
        ("ram_pct", "RAM Used %"),
        ("gpu_util_pct", "GPU Load %"),
        ("gpu_temp", "GPU Temp °C"),
        ("io_total_mbs", "Disk I/O MB/s"),
    ]
    pairs = []
    try:
        cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=1)).isoformat()
        with get_db_connection(timeout=3.0) as conn:
            rows = conn.execute(
                "SELECT cpu_pct, ram_pct, gpu_util_pct, gpu_temp, io_total_mbs FROM snapshots WHERE timestamp >= ? ORDER BY id DESC LIMIT 240",
                (cutoff,),
            ).fetchall()

        n_rows = len(rows)
        if n_rows >= 5:
            for i in range(len(cols)):
                for j in range(i + 1, len(cols)):
                    xs, ys = [], []
                    for r in rows:
                        if isinstance(r[i], (int, float)) and isinstance(r[j], (int, float)):
                            xs.append(float(r[i]))
                            ys.append(float(r[j]))
                    n = len(xs)
                    if n < 5:
                        continue
                    mx, my = sum(xs) / n, sum(ys) / n
                    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
                    den = math.sqrt(sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys))
                    if den < 1e-9:
                        continue
                    r_val = round(max(-1.0, min(1.0, num / den)), 3)
                    abs_r = abs(r_val)
                    strength = "STRONG" if abs_r >= 0.7 else ("MODERATE" if abs_r >= 0.4 else "WEAK")
                    pairs.append(
                        {
                            "x_label": cols[i][1],
                            "y_label": cols[j][1],
                            "r": r_val,
                            "strength": strength,
                            "direction": "POSITIVE" if r_val >= 0 else "NEGATIVE",
                            "n": n,
                        }
                    )
        pairs.sort(key=lambda p: abs(p["r"]), reverse=True)
    except Exception as exc:
        logger.warning(f"Correlation compute error: {exc}")

    res = {"pairs": pairs[:8]}
    _cached_corr = res
    _cached_corr_mono = now_mono
    return res


def compute_baselines() -> dict:
    global _cached_baselines, _cached_baselines_mono
    now_mono = time.monotonic()
    if _cached_baselines is not None and (now_mono - _cached_baselines_mono) < 60.0:
        return _cached_baselines

    with state_lock:
        ws = dict(latest_state["workstation"])

    cur_vals = {
        "CPU": ws.get("cpu", {}).get("usage_pct"),
        "RAM": ws.get("memory", {}).get("used_pct"),
        "GPU": ws.get("gpu", {}).get("util_pct"),
        "TEMP": ws.get("gpu", {}).get("temp_c"),
    }

    metrics = []
    sample_count = 0
    window_hours = 0.0
    try:
        cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=7)).isoformat()
        with get_db_connection(timeout=3.0) as conn:
            rows = conn.execute(
                "SELECT timestamp, cpu_pct, ram_pct, gpu_util_pct, gpu_temp FROM snapshots WHERE timestamp >= ? ORDER BY id ASC",
                (cutoff,),
            ).fetchall()
        sample_count = len(rows)
        if sample_count >= 2:
            t0 = datetime.datetime.fromisoformat(rows[0][0])
            t1 = datetime.datetime.fromisoformat(rows[-1][0])
            window_hours = round(max(0.0, (t1 - t0).total_seconds() / 3600.0), 1)

        col_map = [("CPU", 1), ("RAM", 2), ("GPU", 3), ("TEMP", 4)]
        for label, idx in col_map:
            vals = [float(r[idx]) for r in rows if isinstance(r[idx], (int, float))]
            cur = cur_vals.get(label)
            if len(vals) >= 2:
                mean = sum(vals) / len(vals)
                var = sum((v - mean) ** 2 for v in vals) / len(vals)
                std = math.sqrt(var)
                z = round((cur - mean) / std, 2) if (isinstance(cur, (int, float)) and std > 1e-6) else 0.0
                metrics.append(
                    {
                        "label": label,
                        "mean": round(mean, 2),
                        "std": round(std, 2),
                        "current": cur,
                        "z_score": z,
                        "samples": len(vals),
                    }
                )
    except Exception as exc:
        logger.warning(f"Baseline compute error: {exc}")

    res = {
        "ready": sample_count >= 10,
        "sample_count": sample_count,
        "sample_window_hours": window_hours,
        "target_window_hours": 168.0,
        "metrics": metrics,
    }
    _cached_baselines = res
    _cached_baselines_mono = now_mono
    return res


# ==========================================
# BACKGROUND WATCHDOG (STALE & 15s SNAPSHOT)
# ==========================================
def watchdog_and_snapshot_loop():
    last_purge = time.monotonic()
    while not shutdown_event.is_set():
        now_mono = time.monotonic()
        need_broadcast = False
        snapshot_row = None

        with state_lock:
            last_ws = latest_state["last_ws_ingest_mono"]
            prev_stale = latest_state["workstation_stale"]
            prev_online = latest_state["workstation_online"]

            if last_ws is not None:
                age = now_mono - last_ws
                new_stale = age > STALE_AFTER_SEC
                new_online = age <= OFFLINE_AFTER_SEC
                if new_stale != prev_stale or new_online != prev_online:
                    latest_state["workstation_stale"] = new_stale
                    latest_state["workstation_online"] = new_online
                    ws_copy = dict(latest_state["workstation"])
                    need_broadcast = True
                else:
                    ws_copy = None
            else:
                ws_copy = None

            if (now_mono - latest_state["last_snapshot_mono"]) >= SNAPSHOT_INTERVAL_SEC and latest_state["workstation_online"]:
                latest_state["last_snapshot_mono"] = now_mono
                ws_snap = dict(latest_state["workstation"])
                cpu = ws_snap.get("cpu", {})
                mem = ws_snap.get("memory", {})
                gpu = ws_snap.get("gpu", {})
                stor = ws_snap.get("storage", {})
                llama = ws_snap.get("llama", {})
                io_tot = (stor.get("read_mbps") or 0.0) + (stor.get("write_mbps") or 0.0)
                snapshot_row = (
                    datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    cpu.get("usage_pct"),
                    cpu.get("temp_c"),
                    int(cpu["freq_mhz"]) if isinstance(cpu.get("freq_mhz"), (int, float)) else None,
                    mem.get("used_pct"),
                    mem.get("used_gb"),
                    gpu.get("util_pct"),
                    gpu.get("vram_used_mb"),
                    gpu.get("temp_c"),
                    round(io_tot, 2),
                    1 if llama.get("online") and llama.get("model") else 0,
                    llama.get("model"),
                    llama.get("prompt_tok_s"),
                    llama.get("gen_tok_s"),
                )

        if snapshot_row is not None:
            enqueue_db_write("snapshot", snapshot_row)

        if need_broadcast and ws_copy is not None:
            score, alerts, events = alert_engine.evaluate(ws_copy, new_stale, new_online)
            with state_lock:
                latest_state["health_score"] = score
                latest_state["alerts"] = alerts
            for ev_type, summary, details in events:
                enqueue_db_write(
                    "event",
                    (datetime.datetime.now(datetime.timezone.utc).isoformat(), ev_type, summary, details),
                )
            broadcast_sse(build_ui_payload())

        if (now_mono - last_purge) >= 86400:
            purge_old_data()
            last_purge = now_mono

        shutdown_event.wait(timeout=1.0)


# ==========================================
# HTTP HANDLER (INGEST, SSE, REST, STATIC DIST)
# ==========================================
class HubAPIHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def _is_ip_allowed(self):
        try:
            ip = ipaddress.ip_address(self.client_address[0])
            return any(ip in net for net in ALLOWED_NETWORKS)
        except Exception:
            return False

    def _send_json(self, code: int, data: dict):
        body = json.dumps(data, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_POST(self):
        if not self._is_ip_allowed():
            self._send_json(403, {"error": "Forbidden"})
            return

        path_clean = self.path.split("?")[0].rstrip("/")
        if path_clean != "/api/ingest/workstation":
            self._send_json(404, {"error": "Not Found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length <= 0 or length > 262144:
                self._send_json(400, {"error": "Invalid Content-Length"})
                return
            raw = self.rfile.read(length)
            ws_frame = json.loads(raw.decode("utf-8"))
            if not isinstance(ws_frame, dict):
                self._send_json(400, {"error": "Payload must be JSON object"})
                return
        except Exception as exc:
            self._send_json(400, {"error": f"Bad JSON: {exc}"})
            return

        mini_frame = sample_minipc_local()
        score, alerts, events = alert_engine.evaluate(ws_frame, ws_stale=False, ws_online=True)

        now_mono = time.monotonic()
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        with state_lock:
            latest_state["workstation"] = ws_frame
            latest_state["minipc"] = mini_frame
            latest_state["health_score"] = score
            latest_state["alerts"] = alerts
            latest_state["last_ws_ingest_mono"] = now_mono
            latest_state["last_ws_ingest_iso"] = now_iso
            latest_state["last_ws_seq"] = ws_frame.get("collector_seq")
            latest_state["workstation_online"] = True
            latest_state["workstation_stale"] = False

        if events:
            for ev_type, summary, details in events:
                enqueue_db_write("event", (now_iso, ev_type, summary, details))
            cpu = ws_frame.get("cpu", {})
            mem = ws_frame.get("memory", {})
            gpu = ws_frame.get("gpu", {})
            stor = ws_frame.get("storage", {})
            llama = ws_frame.get("llama", {})
            io_tot = (stor.get("read_mbps") or 0.0) + (stor.get("write_mbps") or 0.0)
            enqueue_db_write(
                "snapshot",
                (
                    now_iso,
                    cpu.get("usage_pct"),
                    cpu.get("temp_c"),
                    int(cpu["freq_mhz"]) if isinstance(cpu.get("freq_mhz"), (int, float)) else None,
                    mem.get("used_pct"),
                    mem.get("used_gb"),
                    gpu.get("util_pct"),
                    gpu.get("vram_used_mb"),
                    gpu.get("temp_c"),
                    round(io_tot, 2),
                    1 if llama.get("online") and llama.get("model") else 0,
                    llama.get("model"),
                    llama.get("prompt_tok_s"),
                    llama.get("gen_tok_s"),
                ),
            )

        broadcast_sse(build_ui_payload())
        self._send_json(200, {"ok": True, "seq": ws_frame.get("collector_seq")})

    def do_GET(self):
        if not self._is_ip_allowed():
            self._send_json(403, {"error": "Forbidden"})
            return

        path_clean = self.path.split("?")[0].rstrip("/") or "/"
        qs = self.path.split("?")[1] if "?" in self.path else ""

        if path_clean == "/api/telemetry/stream":
            self._handle_sse()
            return

        if path_clean in ("/api/telemetry", "/api/status"):
            self._send_json(200, build_ui_payload())
            return

        if path_clean in ("/api/correlations", "/api/telemetry/correlations"):
            self._send_json(200, compute_correlations())
            return

        if path_clean in ("/api/baselines", "/api/telemetry/baselines"):
            self._send_json(200, compute_baselines())
            return

        if path_clean in ("/api/alerts", "/api/telemetry/alerts"):
            with state_lock:
                alerts = list(latest_state["alerts"])
            self._send_json(200, {"alerts": alerts})
            return

        if path_clean in ("/history", "/api/history", "/api/telemetry/history"):
            self._handle_history(qs)
            return

        if path_clean == "/events":
            self._handle_events()
            return

        if path_clean == "/health":
            self._send_json(
                200,
                {
                    "status": "healthy",
                    "mode": "minipc_push_1hz",
                    "workstation_online": latest_state["workstation_online"],
                    "workstation_stale": latest_state["workstation_stale"],
                    "dist_available": os.path.isdir(DIST_DIR),
                },
            )
            return

        self._serve_static(path_clean)

    def _handle_sse(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()

        client_q: queue.Queue = queue.Queue(maxsize=2)
        with sse_lock:
            sse_clients.add(client_q)

        try:
            # Send immediate initial snapshot
            init_msg = f"event: telemetry\ndata: {json.dumps(build_ui_payload(), separators=(',', ':'))}\n\n".encode("utf-8")
            self.wfile.write(init_msg)
            self.wfile.flush()

            while not shutdown_event.is_set():
                try:
                    msg = client_q.get(timeout=5.0)
                    self.wfile.write(msg)
                    self.wfile.flush()
                except queue.Empty:
                    self.wfile.write(b": keepalive\n\n")
                    self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            with sse_lock:
                sse_clients.discard(client_q)

    def _handle_history(self, qs: str):
        hours = 1
        limit = MAX_CHART_POINTS
        for param in qs.split("&"):
            if param.startswith("range="):
                val = param.split("=")[-1].strip().lower()
                hours = {"1h": 1, "24h": 24, "7d": 168, "30d": 720}.get(val, 1)
            elif param.startswith("limit="):
                try:
                    limit = max(10, min(1000, int(param.split("=")[-1])))
                except ValueError:
                    pass
        cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=hours)).isoformat()
        try:
            with get_db_connection(timeout=5.0) as conn:
                rows = conn.execute(
                    """
                    SELECT timestamp, cpu_pct, cpu_temp, ram_pct, gpu_util_pct, gpu_vram_mb, ollama_model, eval_speed
                    FROM snapshots WHERE timestamp >= ? ORDER BY id DESC LIMIT ?
                    """,
                    (cutoff, limit),
                ).fetchall()
            rows.reverse()
            self._send_json(
                200,
                {
                    "records": [
                        {
                            "ts": r[0],
                            "cpu": r[1],
                            "cpu_temp": r[2],
                            "ram": r[3],
                            "gpu": r[4],
                            "vram": r[5],
                            "model": r[6],
                            "eval_speed": r[7],
                        }
                        for r in rows
                    ]
                },
            )
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def _handle_events(self):
        try:
            with get_db_connection(timeout=5.0) as conn:
                rows = conn.execute(
                    "SELECT timestamp, event_type, summary, details FROM events ORDER BY id DESC LIMIT 100"
                ).fetchall()
            self._send_json(
                200,
                {
                    "events": [
                        {"ts": r[0], "type": r[1], "summary": r[2], "details": r[3]} for r in rows
                    ]
                },
            )
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def _serve_static(self, path_clean: str):
        if not os.path.isdir(DIST_DIR):
            self._send_json(404, {"error": "Dashboard dist/ not deployed"})
            return
        rel = path_clean.lstrip("/") or "index.html"
        target = os.path.abspath(os.path.join(DIST_DIR, rel))
        if not target.startswith(DIST_DIR) or not os.path.isfile(target):
            target = os.path.join(DIST_DIR, "index.html")
        if not os.path.isfile(target):
            self._send_json(404, {"error": "index.html missing"})
            return
        mime, _ = mimetypes.guess_type(target)
        with open(target, "rb") as f:
            data = f.read()
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, format, *args):
        return


class ThreadedHubServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def _handle_signal(sig, _frame):
    shutdown_event.set()


def main():
    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    init_db()
    purge_old_data()

    writer_thread = threading.Thread(target=db_writer_loop, daemon=True, name="SQLite-Writer")
    writer_thread.start()

    watchdog_thread = threading.Thread(target=watchdog_and_snapshot_loop, daemon=True, name="Watchdog")
    watchdog_thread.start()

    server = ThreadedHubServer((API_HOST, API_PORT), HubAPIHandler)
    logger.info(f"Mini PC Hub listening on http://{API_HOST}:{API_PORT} (dist={DIST_DIR})")
    try:
        server.serve_forever(poll_interval=0.5)
    finally:
        shutdown_event.set()
        server.shutdown()
        server.server_close()
        writer_thread.join(timeout=3.0)


if __name__ == "__main__":
    main()
