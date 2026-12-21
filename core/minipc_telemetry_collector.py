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

import argparse
from collections import deque
from contextlib import contextmanager
import datetime
import hmac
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
API_HOST = os.environ.get("TELEMETRY_API_HOST", "127.0.0.1")
API_PORT = int(os.environ.get("TELEMETRY_API_PORT", "8085"))
INGEST_TOKEN = os.environ.get("TELEMETRY_INGEST_TOKEN", "")
ADMIN_TOKEN = os.environ.get("TELEMETRY_ADMIN_TOKEN", "")
ALLOWED_ORIGINS = {
    o.strip()
    for o in os.environ.get(
        "ALLOWED_ORIGINS",
        "http://192.168.137.50:8085,http://127.0.0.1:8085,http://localhost:3000,http://127.0.0.1:3000",
    ).split(",")
    if o.strip()
}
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
    ipaddress.ip_network(cidr.strip())
    for cidr in os.environ.get("TELEMETRY_ALLOWED_CIDRS", "127.0.0.0/8,192.168.137.0/24").split(",")
    if cidr.strip()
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
    "clock_skew_sec": None,
    "persisted_clock_skew_sec": None,
    "ws_mono_offset": None,
    "db_ok": True,
}
_seen_sample_ids: deque = deque(maxlen=1024)
_seen_sample_set: set[str] = set()

# Cache for Mini PC self-net delta and 60s baselines/correlations
_prev_mini_cpu = None
_prev_mini_net = None
_prev_mini_net_mono = None
_cached_baselines = None
_cached_baselines_mono = 0.0
_cached_corr = None
_cached_corr_mono = 0.0
_api_metrics_lock = threading.Lock()
_api_latencies_ms: deque = deque(maxlen=2000)
_api_timestamps_mono: deque = deque()
_api_counts = {"total": 0, "2xx": 0, "4xx": 0, "5xx": 0}
_api_route_stats: dict[tuple[str, str], dict] = {}


def _pct(sorted_vals: list[float], p: float) -> float | None:
    if not sorted_vals:
        return None
    idx = min(len(sorted_vals) - 1, max(0, int(math.ceil(p * len(sorted_vals))) - 1))
    return round(sorted_vals[idx], 2)


def _record_api_metric(method: str, route: str, status_code: int, latency_ms: float):
    now_m = time.monotonic()
    cutoff = now_m - 60.0
    m_upper = (method or "GET").upper()
    lat = round(max(0.0, latency_ms), 2)
    with _api_metrics_lock:
        _api_counts["total"] += 1
        if 200 <= status_code < 300:
            _api_counts["2xx"] += 1
        elif 400 <= status_code < 500:
            _api_counts["4xx"] += 1
        elif status_code >= 500:
            _api_counts["5xx"] += 1
        _api_latencies_ms.append(lat)
        _api_timestamps_mono.append(now_m)
        while _api_timestamps_mono and _api_timestamps_mono[0] < cutoff:
            _api_timestamps_mono.popleft()
        st = _api_route_stats.setdefault(
            (m_upper, route),
            {
                "method": m_upper,
                "path": route,
                "count": 0,
                "count_2xx": 0,
                "count_4xx": 0,
                "count_5xx": 0,
                "latencies": deque(maxlen=1000),
                "timestamps": deque(),
            },
        )
        st["count"] += 1
        if 200 <= status_code < 300:
            st["count_2xx"] += 1
        elif 400 <= status_code < 500:
            st["count_4xx"] += 1
        elif status_code >= 500:
            st["count_5xx"] += 1
        st["latencies"].append(lat)
        st["timestamps"].append(now_m)
        while st["timestamps"] and st["timestamps"][0] < cutoff:
            st["timestamps"].popleft()


def _get_api_metrics() -> dict:
    now_m = time.monotonic()
    cutoff = now_m - 60.0
    with _api_metrics_lock:
        while _api_timestamps_mono and _api_timestamps_mono[0] < cutoff:
            _api_timestamps_mono.popleft()
        lats = sorted(_api_latencies_ms)
        tot = _api_counts["total"]
        c2xx = _api_counts["2xx"]
        c4xx = _api_counts["4xx"]
        c5xx = _api_counts["5xx"]
        recent_count = len(_api_timestamps_mono)
        routes_out = []
        for (_m, _p), st in sorted(_api_route_stats.items(), key=lambda kv: kv[1]["count"], reverse=True):
            while st["timestamps"] and st["timestamps"][0] < cutoff:
                st["timestamps"].popleft()
            r_lats = sorted(st["latencies"])
            r_recent = len(st["timestamps"])
            routes_out.append(
                {
                    "method": st["method"],
                    "path": st["path"],
                    "count": st["count"],
                    "count_2xx": st["count_2xx"],
                    "count_4xx": st["count_4xx"],
                    "count_5xx": st["count_5xx"],
                    "errors": st["count_5xx"],
                    "rps": round(r_recent / 60.0, 3),
                    "p50_ms": _pct(r_lats, 0.50),
                    "p95_ms": _pct(r_lats, 0.95),
                    "p99_ms": _pct(r_lats, 0.99),
                }
            )
    with sse_lock:
        active_sse = len(sse_clients)
    with state_lock:
        db_ok = latest_state["db_ok"]
        ws_online = latest_state["workstation_online"]
        ws_stale = latest_state["workstation_stale"]
    ingestion_status = "OFFLINE" if not ws_online else ("STALE" if ws_stale else "LIVE")
    if not lats:
        return {
            "total_requests": tot,
            "count_2xx": c2xx,
            "count_4xx": c4xx,
            "count_5xx": c5xx,
            "error_count": c5xx,
            "rps": round(recent_count / 60.0, 3),
            "window_sec": 60,
            "sample_population": 0,
            "active_sse_connections": active_sse,
            "db_write_status": "OK" if db_ok else "ERROR",
            "db_queue_depth": db_write_queue.qsize(),
            "collector_ingestion_status": ingestion_status,
            "avg_latency_ms": None,
            "p50_latency_ms": None,
            "p95_latency_ms": None,
            "p99_latency_ms": None,
            "routes": routes_out,
        }
    return {
        "total_requests": tot,
        "count_2xx": c2xx,
        "count_4xx": c4xx,
        "count_5xx": c5xx,
        "error_count": c5xx,
        "rps": round(recent_count / 60.0, 3),
        "window_sec": 60,
        "sample_population": len(lats),
        "active_sse_connections": active_sse,
        "db_write_status": "OK" if db_ok else "ERROR",
        "db_queue_depth": db_write_queue.qsize(),
        "collector_ingestion_status": ingestion_status,
        "avg_latency_ms": round(sum(lats) / len(lats), 2),
        "p50_latency_ms": _pct(lats, 0.50),
        "p95_latency_ms": _pct(lats, 0.95),
        "p99_latency_ms": _pct(lats, 0.99),
        "routes": routes_out,
    }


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
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version INTEGER PRIMARY KEY,
                name TEXT NOT NULL,
                applied_utc TEXT NOT NULL
            );
            """
        )
        cur.execute(
            """
            CREATE TABLE IF NOT EXISTS snapshots (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                sample_id TEXT,
                timestamp TEXT NOT NULL,
                source_ts_utc TEXT,
                collector_ts_utc TEXT,
                clock_skew_sec REAL,
                quality TEXT DEFAULT 'LIVE',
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
    migrate_db()


def migrate_db():
    """Apply non-destructive schema migrations while preserving all existing rows."""
    now_utc = datetime.datetime.now(datetime.timezone.utc).isoformat()
    with get_db_connection() as conn:
        cur = conn.cursor()
        applied = {
            row[0] for row in cur.execute("SELECT version FROM schema_migrations").fetchall()
        }
        if 1 not in applied:
            existing_cols = {
                row[1] for row in cur.execute("PRAGMA table_info(snapshots)").fetchall()
            }
            for col_name, col_def in (
                ("sample_id", "TEXT"),
                ("source_ts_utc", "TEXT"),
                ("collector_ts_utc", "TEXT"),
                ("clock_skew_sec", "REAL"),
                ("quality", "TEXT DEFAULT 'LIVE'"),
            ):
                if col_name not in existing_cols:
                    cur.execute(f"ALTER TABLE snapshots ADD COLUMN {col_name} {col_def};")
            cur.execute(
                "CREATE UNIQUE INDEX IF NOT EXISTS idx_snapshots_sample_id ON snapshots(sample_id) WHERE sample_id IS NOT NULL;"
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS machines (
                    machine_id TEXT PRIMARY KEY,
                    name TEXT NOT NULL,
                    os TEXT,
                    host_ip TEXT,
                    last_seen_utc TEXT,
                    status TEXT NOT NULL DEFAULT 'UNKNOWN'
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS metric_definitions (
                    metric_id TEXT PRIMARY KEY,
                    unit TEXT NOT NULL,
                    source TEXT NOT NULL,
                    warn_threshold REAL,
                    crit_threshold REAL
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS collection_health (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts_utc TEXT NOT NULL,
                    machine_id TEXT NOT NULL,
                    source_name TEXT NOT NULL,
                    status TEXT NOT NULL,
                    error_message TEXT,
                    latency_ms REAL
                );
                """
            )
            cur.execute("CREATE INDEX IF NOT EXISTS idx_collection_health_ts ON collection_health(ts_utc);")
            cur.execute(
                "INSERT INTO schema_migrations (version, name, applied_utc) VALUES (?, ?, ?)",
                (1, "v1_canonical_timestamps_idempotency_machines", now_utc),
            )
        if 2 not in applied:
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS inference_sessions (
                    session_id TEXT PRIMARY KEY,
                    machine_id TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    model TEXT NOT NULL,
                    started_utc TEXT NOT NULL,
                    last_seen_utc TEXT NOT NULL,
                    state TEXT NOT NULL
                );
                """
            )
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS inference_requests (
                    request_id TEXT PRIMARY KEY,
                    ts_utc TEXT NOT NULL,
                    engine TEXT NOT NULL,
                    model TEXT NOT NULL,
                    prompt_tokens INTEGER,
                    gen_tokens INTEGER,
                    prompt_tok_s REAL,
                    gen_tok_s REAL,
                    duration_ms REAL
                );
                """
            )
            cur.execute("CREATE INDEX IF NOT EXISTS idx_inf_req_ts ON inference_requests(ts_utc);")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS incidents (
                    incident_id TEXT PRIMARY KEY,
                    machine_id TEXT NOT NULL,
                    metric TEXT NOT NULL,
                    trigger_value REAL,
                    threshold REAL,
                    first_observed_utc TEXT NOT NULL,
                    last_observed_utc TEXT NOT NULL,
                    state TEXT NOT NULL,
                    severity TEXT NOT NULL,
                    acknowledged INTEGER NOT NULL DEFAULT 0,
                    silenced_until_utc TEXT,
                    supporting_evidence TEXT,
                    recovery_evidence TEXT,
                    notes_json TEXT NOT NULL DEFAULT '[]'
                );
                """
            )
            cur.execute("CREATE INDEX IF NOT EXISTS idx_incidents_state ON incidents(state);")
            cur.execute(
                """
                CREATE TABLE IF NOT EXISTS audit_log (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    ts_utc TEXT NOT NULL,
                    actor TEXT NOT NULL,
                    action TEXT NOT NULL,
                    target TEXT NOT NULL,
                    prev_state TEXT,
                    next_state TEXT,
                    details TEXT
                );
                """
            )
            cur.execute("CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts_utc);")
            cur.execute(
                "INSERT INTO schema_migrations (version, name, applied_utc) VALUES (?, ?, ?)",
                (2, "v2_inference_incidents_audit", now_utc),
            )
        conn.commit()
        row = cur.execute(
            "SELECT clock_skew_sec FROM snapshots WHERE clock_skew_sec IS NOT NULL ORDER BY id DESC LIMIT 1"
        ).fetchone()
        with state_lock:
            latest_state["persisted_clock_skew_sec"] = float(row[0]) if row and row[0] is not None else None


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
                        INSERT OR IGNORE INTO snapshots (
                            sample_id, timestamp, source_ts_utc, collector_ts_utc, clock_skew_sec, quality,
                            cpu_pct, cpu_temp, cpu_clock_mhz, ram_pct, ram_used_gb,
                            gpu_util_pct, gpu_vram_mb, gpu_temp, io_total_mbs,
                            ollama_loaded, ollama_model, prompt_eval_speed, eval_speed
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        payload,
                    )
                elif kind == "event":
                    cur.execute(
                        "INSERT INTO events (timestamp, event_type, summary, details) VALUES (?, ?, ?, ?)",
                        payload,
                    )
                elif kind == "inference_request":
                    cur.execute(
                        """
                        INSERT OR IGNORE INTO inference_requests (
                            request_id, ts_utc, engine, model, prompt_tokens, gen_tokens,
                            prompt_tok_s, gen_tok_s, duration_ms
                        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                        """,
                        payload,
                    )
                conn.commit()
                with state_lock:
                    latest_state["db_ok"] = True
        except Exception as exc:
            logger.error(f"DB writer error ({kind}): {exc}")
            with state_lock:
                latest_state["db_ok"] = False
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
            audit_cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=90)).isoformat()
            cur.execute("DELETE FROM snapshots WHERE timestamp < ?", (cutoff,))
            cur.execute("DELETE FROM events WHERE timestamp < ?", (cutoff,))
            cur.execute("DELETE FROM inference_requests WHERE timestamp < ?", (cutoff,))
            cur.execute("DELETE FROM collection_health WHERE timestamp < ?", (cutoff,))
            cur.execute("DELETE FROM audit_log WHERE ts_utc < ?", (audit_cutoff,))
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
# HEALTH SCORES (3 DOCUMENTED SCORES)
# ==========================================
def _score_linear(val, warn_t: float, crit_t: float) -> float | None:
    if not isinstance(val, (int, float)) or isinstance(val, bool) or not math.isfinite(val):
        return None
    if val <= warn_t:
        return 100.0
    if val >= crit_t:
        return 0.0
    return round(100.0 * (crit_t - float(val)) / (crit_t - warn_t), 1)


def compute_health_scores(ws: dict, mini: dict, ws_online: bool, ws_stale: bool, db_ok: bool) -> dict:
    cpu = ws.get("cpu", {})
    mem = ws.get("memory", {})
    gpu = ws.get("gpu", {})
    vram_tot = gpu.get("vram_total_mb")
    vram_used = gpu.get("vram_used_mb")
    vram_pct = (vram_used * 100.0 / vram_tot) if (isinstance(vram_used, (int, float)) and isinstance(vram_tot, (int, float)) and vram_tot > 0) else None

    hw_specs = [
        ("cpu_util", 0.20, cpu.get("usage_pct") if ws_online else None, 75.0, 98.0),
        ("cpu_temp", 0.20, cpu.get("temp_c") if ws_online else None, 75.0, 95.0),
        ("gpu_temp", 0.20, gpu.get("temp_c") if ws_online else None, 75.0, 90.0),
        ("ram_pct", 0.20, mem.get("used_pct") if ws_online else None, 80.0, 96.0),
        ("vram_pct", 0.20, vram_pct if ws_online else None, 85.0, 98.0),
    ]
    hw_comps = []
    hw_missing = []
    hw_w_sum = 0.0
    hw_v_sum = 0.0
    for name, weight, val, wt, ct in hw_specs:
        sc = _score_linear(val, wt, ct)
        qual = "UNAVAILABLE" if sc is None else ("STALE" if ws_stale else "LIVE")
        if sc is None:
            hw_missing.append(name)
        else:
            hw_w_sum += weight
            hw_v_sum += sc * weight
        hw_comps.append({"metric": name, "weight": weight, "value": val, "score": sc, "quality": qual})
    hw_score = round(hw_v_sum / hw_w_sum) if hw_w_sum > 0 else None
    hw_cov = round(hw_w_sum * 100.0, 1)

    mon_specs = [
        ("z440_online", 0.35, 100.0 if ws_online else 0.0, "LIVE" if ws_online else "UNAVAILABLE"),
        ("z440_fresh", 0.25, 100.0 if (ws_online and not ws_stale) else 0.0, "LIVE" if (ws_online and not ws_stale) else "STALE"),
        ("sqlite_db_ok", 0.20, 100.0 if db_ok else 0.0, "LIVE" if db_ok else "ERROR"),
        ("sensor_coverage", 0.20, hw_cov, "CALCULATED"),
    ]
    mon_score = round(sum(w * sc for _, w, sc, _ in mon_specs))
    mon_comps = [{"metric": m, "weight": w, "value": sc, "score": sc, "quality": q} for m, w, sc, q in mon_specs]

    llama = ws.get("llama", {}) if ws_online else {}
    svcs = ws.get("services") if (ws_online and isinstance(ws.get("services"), dict)) else {}
    crit_svcs = [s for s in svcs.values() if isinstance(s, dict) and s.get("critical")]
    crit_up_pct = (
        round(sum(1 for s in crit_svcs if s.get("online")) * 100.0 / len(crit_svcs), 1)
        if crit_svcs
        else None
    )
    wl_specs = [
        ("llama_reachable", 0.50, (100.0 if llama.get("online") else 0.0) if ws_online else None),
        ("critical_services", 0.50, crit_up_pct),
    ]
    wl_comps = []
    wl_missing = []
    wl_w_sum = 0.0
    wl_v_sum = 0.0
    for name, weight, sc in wl_specs:
        if sc is None:
            wl_missing.append(name)
        else:
            wl_w_sum += weight
            wl_v_sum += sc * weight
        wl_comps.append({"metric": name, "weight": weight, "value": sc, "score": sc, "quality": "LIVE" if sc is not None else "UNAVAILABLE"})
    wl_score = round(wl_v_sum / wl_w_sum) if wl_w_sum > 0 else None

    return {
        "hardwareHealth": {
            "score": hw_score,
            "coveragePct": hw_cov,
            "formula": "weighted_mean(available_hardware_sensors) [missing excluded, never 100%]",
            "missingMetrics": hw_missing,
            "components": hw_comps,
        },
        "monitoringHealth": {
            "score": mon_score,
            "coveragePct": 100.0,
            "formula": "0.35*z440_online + 0.25*z440_fresh + 0.20*sqlite_db_ok + 0.20*sensor_coverage",
            "missingMetrics": [],
            "components": mon_comps,
        },
        "workloadHealth": {
            "score": wl_score,
            "coveragePct": round(wl_w_sum * 100.0, 1),
            "formula": "weighted_mean(llama_reachable, critical_services)",
            "missingMetrics": wl_missing,
            "components": wl_comps,
        },
    }


# ==========================================
# PERSISTENT ALERT & INCIDENT ENGINE (HYSTERESIS)
# ==========================================
class AlertEngine:
    # (rule_id, subsys, title, warn_enter, warn_exit, crit_enter, crit_exit)
    RULES = [
        ("ALERT-RAM-HIGH", "Memory", "HP Z440 RAM Pressure", 88.0, 84.0, 95.0, 91.0),
        ("ALERT-VRAM-HIGH", "GPU", "Quadro P400 VRAM Pressure", 88.0, 84.0, 96.0, 92.0),
        ("ALERT-GPU-TEMP", "Thermal", "Quadro P400 High Temperature", 78.0, 74.0, 88.0, 84.0),
        ("ALERT-CPU-HIGH", "CPU", "HP Z440 Sustained CPU Load", 90.0, 85.0, 98.0, 94.0),
    ]
    STREAK_REQUIRED = 2

    def __init__(self):
        self.lock = threading.Lock()
        self.incidents: dict[str, dict] = {}
        self.breach_streaks: dict[str, int] = {}
        self.recover_streaks: dict[str, int] = {}

    def load_from_db(self):
        try:
            with get_db_connection(timeout=5.0) as conn:
                rows = conn.execute(
                    """
                    SELECT incident_id, machine_id, metric, trigger_value, threshold,
                           first_observed_utc, last_observed_utc, state, severity,
                           acknowledged, silenced_until_utc, supporting_evidence, recovery_evidence, notes_json
                    FROM incidents
                    """
                ).fetchall()
            with self.lock:
                self.incidents.clear()
                for r in rows:
                    self.incidents[r[0]] = {
                        "incident_id": r[0],
                        "machine_id": r[1],
                        "metric": r[2],
                        "trigger_value": r[3],
                        "threshold": r[4],
                        "first_observed_utc": r[5],
                        "last_observed_utc": r[6],
                        "state": r[7],
                        "severity": r[8],
                        "acknowledged": bool(r[9]),
                        "silenced_until_utc": r[10],
                        "supporting_evidence": r[11] or "",
                        "recovery_evidence": r[12] or "",
                        "notes": json.loads(r[13] or "[]"),
                    }
        except Exception as exc:
            logger.warning(f"Failed loading incidents from DB: {exc}")

    def _upsert_incident_db(self, inc: dict):
        try:
            with get_db_connection(timeout=5.0) as conn:
                conn.execute("BEGIN IMMEDIATE;")
                conn.execute(
                    """
                    INSERT INTO incidents (
                        incident_id, machine_id, metric, trigger_value, threshold,
                        first_observed_utc, last_observed_utc, state, severity,
                        acknowledged, silenced_until_utc, supporting_evidence, recovery_evidence, notes_json
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(incident_id) DO UPDATE SET
                        trigger_value=excluded.trigger_value,
                        threshold=excluded.threshold,
                        last_observed_utc=excluded.last_observed_utc,
                        state=excluded.state,
                        severity=excluded.severity,
                        acknowledged=excluded.acknowledged,
                        silenced_until_utc=excluded.silenced_until_utc,
                        supporting_evidence=excluded.supporting_evidence,
                        recovery_evidence=excluded.recovery_evidence,
                        notes_json=excluded.notes_json
                    """,
                    (
                        inc["incident_id"],
                        inc["machine_id"],
                        inc["metric"],
                        inc["trigger_value"],
                        inc["threshold"],
                        inc["first_observed_utc"],
                        inc["last_observed_utc"],
                        inc["state"],
                        inc["severity"],
                        1 if inc["acknowledged"] else 0,
                        inc["silenced_until_utc"],
                        inc["supporting_evidence"],
                        inc["recovery_evidence"],
                        json.dumps(inc["notes"]),
                    ),
                )
                conn.commit()
        except Exception as exc:
            logger.error(f"Incident DB upsert error: {exc}")

    def mutate(self, incident_id: str, action: str, value=None, note_text: str = "", actor: str = "operator", silence_minutes: int = 60) -> tuple[int, dict]:
        now_utc = datetime.datetime.now(datetime.timezone.utc)
        now_iso = now_utc.isoformat()
        with self.lock:
            inc = self.incidents.get(incident_id)
            if not inc:
                return 404, {"error": f"Incident '{incident_id}' not found"}

            prev_state = f"state={inc['state']},ack={inc['acknowledged']},silenced={inc['silenced_until_utc']}"
            changed = False

            if action == "acknowledge":
                target = bool(value) if isinstance(value, bool) else not inc["acknowledged"]
                if inc["acknowledged"] != target:
                    inc["acknowledged"] = target
                    changed = True
            elif action == "silence":
                if inc["state"] == "resolved":
                    return 409, {"error": "Cannot silence a resolved incident"}
                target = bool(value) if isinstance(value, bool) else (inc["silenced_until_utc"] is None)
                new_until = (now_utc + datetime.timedelta(minutes=max(1, silence_minutes))).isoformat() if target else None
                if (inc["silenced_until_utc"] is not None) != target:
                    inc["silenced_until_utc"] = new_until
                    changed = True
            elif action == "resolve":
                target_state = value if value in ("resolved", "active") else ("active" if inc["state"] == "resolved" else "resolved")
                if inc["state"] != target_state:
                    inc["state"] = target_state
                    if target_state == "resolved":
                        inc["recovery_evidence"] = inc.get("recovery_evidence") or f"Resolved by {actor} at {now_iso}"
                    changed = True
            elif action == "add_note":
                txt = (note_text or "").strip()[:500]
                if not txt:
                    return 400, {"error": "noteText is required"}
                inc["notes"].insert(0, {"author": actor, "time": now_iso, "text": txt})
                changed = True
            else:
                return 400, {"error": f"Unsupported action '{action}'"}

            inc_snapshot = dict(inc)
            if changed:
                inc_snapshot["notes"] = list(inc.get("notes") or [])
            next_state = f"state={inc['state']},ack={inc['acknowledged']},silenced={inc['silenced_until_utc']}"

        # Perform SQLite writes outside self.lock so disk stalls never block evaluate() or SSE.
        if changed:
            self._upsert_incident_db(inc_snapshot)
            try:
                with get_db_connection(timeout=5.0) as conn:
                    conn.execute(
                        "INSERT INTO audit_log (ts_utc, actor, action, target, prev_state, next_state, details) VALUES (?, ?, ?, ?, ?, ?, ?)",
                        (now_iso, actor, action, incident_id, prev_state, next_state, note_text[:200] if note_text else None),
                    )
                    conn.commit()
            except Exception as exc:
                logger.error(f"Audit log error: {exc}")

        return 200, {"ok": True, "changed": changed, "id": incident_id, "incident": inc_snapshot}

    def get_ui_incidents(self) -> list[dict]:
        now_utc = datetime.datetime.now(datetime.timezone.utc)
        with self.lock:
            out = []
            for inc in self.incidents.values():
                sil_until = inc.get("silenced_until_utc")
                is_silenced = False
                if isinstance(sil_until, str) and sil_until:
                    dt = _parse_iso_utc(sil_until)
                    is_silenced = bool(dt and dt > now_utc)
                out.append({
                    "id": inc["incident_id"],
                    "title": inc["metric"],
                    "severity": inc["severity"],
                    "status": "resolved" if inc["state"] == "resolved" else "active",
                    "state": inc["state"],
                    "freshness": "UNKNOWN" if inc["state"] == "UNKNOWN" else "LIVE",
                    "sourceId": "minipc-alert-engine@192.168.137.50",
                    "isDemoFixture": False,
                    "subsystem": inc["machine_id"],
                    "timestamp": inc["last_observed_utc"],
                    "firstObserved": inc["first_observed_utc"],
                    "acknowledged": inc["acknowledged"],
                    "silenced": is_silenced,
                    "silencedUntil": sil_until,
                    "metrics": [{"label": "Trigger / Threshold", "value": f"{inc['trigger_value'] if inc['trigger_value'] is not None else 'OFFLINE'} / {inc['threshold']}"}],
                    "rca": inc["supporting_evidence"],
                    "recoveryEvidence": inc["recovery_evidence"],
                    "notes": list(inc["notes"]),
                })
            return out

    def evaluate(self, ws: dict, ws_stale: bool, ws_online: bool):
        triggered_events = []
        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

        mem_pct = ws.get("memory", {}).get("used_pct")
        gpu = ws.get("gpu", {})
        vram_tot = gpu.get("vram_total_mb")
        vram_used = gpu.get("vram_used_mb")
        vram_pct = (vram_used * 100.0 / vram_tot) if (isinstance(vram_used, (int, float)) and isinstance(vram_tot, (int, float)) and vram_tot > 0) else None
        gpu_temp = gpu.get("temp_c")
        cpu_pct = ws.get("cpu", {}).get("usage_pct")

        values = {
            "ALERT-RAM-HIGH": (mem_pct, "%"),
            "ALERT-VRAM-HIGH": (vram_pct, "%"),
            "ALERT-GPU-TEMP": (gpu_temp, "°C"),
            "ALERT-CPU-HIGH": (cpu_pct, "%"),
        }

        with self.lock:
            # Handle workstation offline/stale incident
            ws_inc = self.incidents.get("ALERT-WS-STALE")
            if not ws_online or ws_stale:
                sev = "critical" if not ws_online else "warning"
                ev = "Workstation offline (>12s)" if not ws_online else "Workstation push delayed (>4s)"
                if not ws_inc or ws_inc["state"] == "resolved":
                    ws_inc = {
                        "incident_id": "ALERT-WS-STALE",
                        "machine_id": "z440",
                        "metric": "Workstation Connectivity",
                        "trigger_value": None,
                        "threshold": STALE_AFTER_SEC,
                        "first_observed_utc": now_iso,
                        "last_observed_utc": now_iso,
                        "state": "active",
                        "severity": sev,
                        "acknowledged": False,
                        "silenced_until_utc": None,
                        "supporting_evidence": ev,
                        "recovery_evidence": "",
                        "notes": ws_inc["notes"] if ws_inc else [],
                    }
                    self.incidents["ALERT-WS-STALE"] = ws_inc
                    self._upsert_incident_db(ws_inc)
                    triggered_events.append(("ALERT-WS-STALE", ev, ev))
                else:
                    ws_inc["last_observed_utc"] = now_iso
                    ws_inc["severity"] = sev
                    ws_inc["supporting_evidence"] = ev
            elif ws_inc and ws_inc["state"] == "active":
                ws_inc["state"] = "resolved"
                ws_inc["last_observed_utc"] = now_iso
                ws_inc["recovery_evidence"] = f"Workstation heartbeat resumed at {now_iso}"
                self._upsert_incident_db(ws_inc)
                triggered_events.append(("ALERT-WS-STALE_RESOLVED", "Workstation online", now_iso))

            for rule_id, subsys, title, w_enter, w_exit, c_enter, c_exit in self.RULES:
                val, unit = values[rule_id]
                inc = self.incidents.get(rule_id)

                # Missing reading -> never trigger or clear; mark UNKNOWN if active (RCA-08)
                if not ws_online or not isinstance(val, (int, float)) or not math.isfinite(val):
                    if inc and inc["state"] == "active":
                        inc["state"] = "UNKNOWN"
                        inc["last_observed_utc"] = now_iso
                        self._upsert_incident_db(inc)
                    continue

                if val >= c_enter:
                    breach_sev, thresh = "critical", c_enter
                elif val >= w_enter:
                    breach_sev, thresh = "warning", w_enter
                else:
                    breach_sev, thresh = None, None

                if breach_sev is not None:
                    self.recover_streaks[rule_id] = 0
                    self.breach_streaks[rule_id] = self.breach_streaks.get(rule_id, 0) + 1
                    if self.breach_streaks[rule_id] >= self.STREAK_REQUIRED:
                        if not inc or inc["state"] == "resolved":
                            inc = {
                                "incident_id": rule_id,
                                "machine_id": "z440",
                                "metric": title,
                                "trigger_value": round(float(val), 2),
                                "threshold": thresh,
                                "first_observed_utc": now_iso,
                                "last_observed_utc": now_iso,
                                "state": "active",
                                "severity": breach_sev,
                                "acknowledged": False,
                                "silenced_until_utc": None,
                                "supporting_evidence": f"Measured {val:.1f}{unit} >= {thresh}{unit} for {self.breach_streaks[rule_id]} samples",
                                "recovery_evidence": "",
                                "notes": inc["notes"] if inc else [],
                            }
                            self.incidents[rule_id] = inc
                            self._upsert_incident_db(inc)
                            triggered_events.append((rule_id, f"{title} ({breach_sev.upper()})", f"{val:.1f}{unit}"))
                        else:
                            inc["state"] = "active"
                            inc["last_observed_utc"] = now_iso
                            inc["trigger_value"] = round(float(val), 2)
                            if inc["severity"] == "warning" and breach_sev == "critical":
                                inc["severity"] = "critical"
                                inc["threshold"] = c_enter
                            self._upsert_incident_db(inc)
                else:
                    self.breach_streaks[rule_id] = 0
                    if inc and inc["state"] in ("active", "UNKNOWN"):
                        exit_thresh = c_exit if inc["severity"] == "critical" else w_exit
                        if val <= exit_thresh:
                            self.recover_streaks[rule_id] = self.recover_streaks.get(rule_id, 0) + 1
                            if self.recover_streaks[rule_id] >= self.STREAK_REQUIRED:
                                inc["state"] = "resolved"
                                inc["last_observed_utc"] = now_iso
                                inc["recovery_evidence"] = f"Measured {val:.1f}{unit} <= exit {exit_thresh}{unit}"
                                self._upsert_incident_db(inc)
                                triggered_events.append((f"{rule_id}_RESOLVED", f"{title} resolved", inc["recovery_evidence"]))

        return self.get_ui_incidents(), triggered_events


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


def _calc_io_total(stor: dict):
    r = stor.get("read_mbps")
    w = stor.get("write_mbps")
    if isinstance(r, (int, float)) and isinstance(w, (int, float)):
        return round(float(r) + float(w), 2)
    if isinstance(r, (int, float)):
        return round(float(r), 2)
    if isinstance(w, (int, float)):
        return round(float(w), 2)
    return None


def _build_snapshot_tuple(ws_snap: dict, collector_iso: str, clock_skew_sec, quality: str = "LIVE") -> tuple:
    cpu = ws_snap.get("cpu", {})
    mem = ws_snap.get("memory", {})
    gpu = ws_snap.get("gpu", {})
    stor = ws_snap.get("storage", {})
    llama = ws_snap.get("llama", {})
    source_iso = ws_snap.get("source_timestamp") or ws_snap.get("iso_timestamp") or collector_iso
    return (
        ws_snap.get("sample_id"),
        collector_iso,
        source_iso,
        collector_iso,
        clock_skew_sec,
        quality,
        cpu.get("usage_pct"),
        cpu.get("temp_c"),
        int(cpu["freq_mhz"]) if isinstance(cpu.get("freq_mhz"), (int, float)) else None,
        mem.get("used_pct"),
        mem.get("used_gb"),
        gpu.get("util_pct"),
        gpu.get("vram_used_mb"),
        gpu.get("temp_c"),
        _calc_io_total(stor),
        1 if llama.get("online") and llama.get("model") else 0,
        llama.get("model"),
        llama.get("prompt_tok_s"),
        llama.get("gen_tok_s"),
    )


def _metric_envelope(
    metric: str,
    value,
    unit: str,
    source: str,
    source_ts: str | None,
    collector_ts: str | None,
    age_seconds: float | None,
    quality: str,
) -> dict:
    valid = quality == "LIVE" and value is not None
    return {
        "metric": metric,
        "value": value,
        "unit": unit,
        "source": source,
        "source_timestamp": source_ts,
        "collector_timestamp": collector_ts,
        "quality": quality,
        "age_seconds": age_seconds,
        "valid": valid,
    }


def _contract_field(value, unit: str, source: str, quality: str, timestamp: str | None, reason: str | None = None) -> dict:
    return {
        "value": value,
        "unit": unit,
        "source": source,
        "quality": quality,
        "timestamp": timestamp,
        "reason": reason,
    }


def build_ui_payload() -> dict:
    with state_lock:
        ws = dict(latest_state["workstation"])
        mini = dict(latest_state["minipc"])
        alerts = list(latest_state["alerts"])
        ws_online = latest_state["workstation_online"]
        ws_stale = latest_state["workstation_stale"]
        last_mono = latest_state["last_ws_ingest_mono"]
        last_ingest_iso = latest_state["last_ws_ingest_iso"]
        clock_skew_sec = latest_state["clock_skew_sec"]
        db_ok = latest_state["db_ok"]
        seq = latest_state["last_ws_seq"]

    health_scores = compute_health_scores(ws, mini, ws_online, ws_stale, db_ok)
    comp_score = health_scores["monitoringHealth"]["score"] if health_scores["hardwareHealth"]["score"] is None else round(
        0.5 * health_scores["hardwareHealth"]["score"] + 0.5 * health_scores["monitoringHealth"]["score"]
    )
    with state_lock:
        latest_state["health_score"] = comp_score
    health_score = comp_score

    now_dt = datetime.datetime.now(datetime.timezone.utc)
    now_iso = now_dt.isoformat()
    age_sec = round(time.monotonic() - last_mono, 2) if last_mono is not None else None
    ws_quality = "STALE" if (ws_online and ws_stale) else ("LIVE" if ws_online else "UNAVAILABLE")

    ws_rx, ws_tx = _sum_net(ws.get("network"))
    mini_rx, mini_tx = _sum_net(mini.get("network"))
    services = ws.get("services") if isinstance(ws.get("services"), dict) else {}
    srv_vals = list(services.values())
    srv_up = sum(1 for s in srv_vals if isinstance(s, dict) and s.get("online") is True)
    srv_crit_items = [(k, s) for k, s in services.items() if isinstance(s, dict) and s.get("critical")]
    srv_opt_items = [(k, s) for k, s in services.items() if isinstance(s, dict) and not s.get("critical")]
    srv_crit_up = sum(1 for _, s in srv_crit_items if s.get("online") is True)
    srv_opt_up = sum(1 for _, s in srv_opt_items if s.get("online") is True)
    offline_critical = sorted(k for k, s in srv_crit_items if not s.get("online"))
    offline_optional = sorted(k for k, s in srv_opt_items if not s.get("online"))

    cpu = ws.get("cpu", {})
    mem = ws.get("memory", {})
    gpu = ws.get("gpu", {})
    stor = ws.get("storage", {})
    llama = ws.get("llama", {})
    ollama = ws.get("ollama") or {"online": False, "state": "STOPPED", "models": []}
    sensors = ws.get("sensors", {})
    sensor_sources = ws.get("sensor_sources") or {}
    os_info = ws.get("os_info") or {}
    tcp_summary = ws.get("tcp_summary") or {}
    firewall = ws.get("firewall") or {}
    mem_layers = ws.get("memory_layers") or {}
    agents_data = ws.get("agents") or {"configured": False, "status": "NOT_CONFIGURED", "discovered_processes": []}

    vols = stor.get("volumes") or []
    disks = stor.get("disks") or []
    stor_total_gb = round(sum(float(v["total_gb"]) for v in vols if isinstance(v.get("total_gb"), (int, float))), 1) if vols else None
    stor_used_gb = round(sum(float(v["total_gb"]) - float(v.get("free_gb", 0)) for v in vols if isinstance(v.get("total_gb"), (int, float))), 1) if vols else None
    stor_pct = round(stor_used_gb * 100.0 / stor_total_gb, 1) if (stor_total_gb and stor_used_gb is not None) else stor.get("c_used_pct")
    if not ws_online:
        stor_total_gb = None
        stor_used_gb = None
        stor_pct = None

    def _hwinfo_quality(val, supported_key: str | None = None) -> str:
        if not ws_online:
            return "STALE" if last_mono is not None else "UNSUPPORTED"
        if val is not None:
            return "STALE" if ws_stale else "LIVE"
        lhm_up = bool(sensor_sources.get("lhm_available"))
        hwinfo_up = bool(sensor_sources.get("hwinfo_available"))
        if not lhm_up and not hwinfo_up:
            return "NOT_RUNNING" if (sensor_sources.get("lhm_error") or sensor_sources.get("hwinfo_error")) else "UNSUPPORTED"
        if supported_key and not sensor_sources.get(supported_key):
            return "UNSUPPORTED"
        return "UNSUPPORTED"

    field_sources = sensor_sources.get("field_sources") if isinstance(sensor_sources.get("field_sources"), dict) else {}
    default_sensor_src = sensor_sources.get("sensor_provider") or ("LHM" if sensor_sources.get("lhm_available") else "HWiNFO")
    if default_sensor_src == "LHM+HWiNFO":
        default_sensor_src = "LHM"

    def _sensor_src(key: str) -> str:
        return str(field_sources.get(key) or default_sensor_src)

    def _sensor_ts(key: str) -> str | None:
        src = _sensor_src(key)
        if src == "LHM":
            return sensor_sources.get("lhm_last_ok_iso") or sensors.get("source_timestamp")
        return sensor_sources.get("hwinfo_last_ok_iso") or sensors.get("source_timestamp")

    def _sensor_err(key: str, val, fallback_msg: str) -> str | None:
        if val is not None:
            return None
        src = _sensor_src(key)
        if src == "LHM" and sensor_sources.get("lhm_available"):
            if key in ("cpu_fan_rpm", "system_fan_rpm"):
                return "Not exposed by HP Z440 NPCD379H via LHM"
            return fallback_msg
        err = sensor_sources.get("lhm_error") if src == "LHM" else sensor_sources.get("hwinfo_error")
        return err or fallback_msg

    ws_source_iso = ws.get("source_timestamp") or ws.get("iso_timestamp")
    ws_source_dt = _parse_iso_utc(ws_source_iso) if isinstance(ws_source_iso, str) else None
    hwinfo_ts = sensor_sources.get("lhm_last_ok_iso") or sensor_sources.get("hwinfo_last_ok_iso") or sensors.get("source_timestamp")
    gpu_ts = gpu.get("source_timestamp") or ws_source_iso
    cpu_ts = cpu.get("source_timestamp") or ws_source_iso
    mem_ts = mem.get("source_timestamp") or ws_source_iso

    # Enrich disk inventory with LHM SSD temperatures/life/power-on-hours when matched by model
    lhm_drive_temps = sensors.get("drive_temps") if isinstance(sensors.get("drive_temps"), dict) else {}
    if lhm_drive_temps and disks:
        enriched_disks = []
        for d in disks:
            d_copy = dict(d)
            d_model = str(d_copy.get("model") or "").strip().lower()
            for entry in lhm_drive_temps.values():
                if not isinstance(entry, dict):
                    continue
                e_model = str(entry.get("model") or "").strip().lower()
                if d_model and e_model and (d_model in e_model or e_model in d_model):
                    if d_copy.get("temp_c") is None and entry.get("temp_c") is not None:
                        d_copy["temp_c"] = entry["temp_c"]
                        d_copy["temp_source"] = "LHM"
                    if d_copy.get("life_pct") is None and entry.get("life_pct") is not None:
                        d_copy["life_pct"] = entry["life_pct"]
                    if d_copy.get("power_on_hours") is None and entry.get("power_on_hours") is not None:
                        d_copy["power_on_hours"] = entry["power_on_hours"]
                    break
            enriched_disks.append(d_copy)
        disks = enriched_disks

    z440_contract = {
        "cpu_temp": _contract_field(sensors.get("cpu_temp_c") if ws_online else None, "°C", _sensor_src("cpu_temp_c"), _hwinfo_quality(sensors.get("cpu_temp_c") if ws_online else None), _sensor_ts("cpu_temp_c"), _sensor_err("cpu_temp_c", sensors.get("cpu_temp_c"), "Sensor not exposed")),
        "cpu_package_power": _contract_field(sensors.get("package_power_w") if ws_online else None, "W", _sensor_src("package_power_w"), _hwinfo_quality(sensors.get("package_power_w") if ws_online else None), _sensor_ts("package_power_w"), _sensor_err("package_power_w", sensors.get("package_power_w"), "Sensor not exposed")),
        "cpu_vcore": _contract_field(sensors.get("vcore_v") if ws_online else None, "V", _sensor_src("vcore_v"), _hwinfo_quality(sensors.get("vcore_v") if ws_online else None), _sensor_ts("vcore_v"), _sensor_err("vcore_v", sensors.get("vcore_v"), "Sensor not exposed")),
        "cpu_fan_rpm": _contract_field(sensors.get("cpu_fan_rpm") if ws_online else None, "RPM", _sensor_src("cpu_fan_rpm"), _hwinfo_quality(sensors.get("cpu_fan_rpm") if ws_online else None), _sensor_ts("cpu_fan_rpm"), _sensor_err("cpu_fan_rpm", sensors.get("cpu_fan_rpm"), "Sensor not exposed")),
        "system_fan_rpm": _contract_field(sensors.get("system_fan_rpm") if ws_online else None, "RPM", _sensor_src("system_fan_rpm"), _hwinfo_quality(sensors.get("system_fan_rpm") if ws_online else None), _sensor_ts("system_fan_rpm"), _sensor_err("system_fan_rpm", sensors.get("system_fan_rpm"), "Sensor not exposed")),
        "vrm_temp": _contract_field(sensors.get("vrm_temp_c") if ws_online else None, "°C", _sensor_src("vrm_temp_c"), _hwinfo_quality(sensors.get("vrm_temp_c") if ws_online else None, "vrm_temp_supported"), hwinfo_ts, "Sensor not exposed by hardware" if sensors.get("vrm_temp_c") is None else None),
        "pch_temp": _contract_field(sensors.get("pch_temp_c") if ws_online else None, "°C", _sensor_src("pch_temp_c"), _hwinfo_quality(sensors.get("pch_temp_c") if ws_online else None, "pch_temp_supported"), hwinfo_ts, "Sensor not exposed by hardware" if sensors.get("pch_temp_c") is None else None),
        "psu_power": _contract_field(sensors.get("psu_power_w") if ws_online else None, "W", _sensor_src("psu_power_w"), _hwinfo_quality(sensors.get("psu_power_w") if ws_online else None, "psu_telemetry_supported"), hwinfo_ts, "PSU telemetry not exposed" if sensors.get("psu_power_w") is None else None),
        "gpu_temp": _contract_field(gpu.get("temp_c") if ws_online else None, "°C", "NVML", "STALE" if ws_stale else ("LIVE" if (ws_online and gpu.get("temp_c") is not None) else "UNSUPPORTED"), gpu_ts, None if gpu.get("temp_c") is not None else "NVML unavailable"),
        "gpu_power": _contract_field(gpu.get("power_w") if (ws_online and gpu.get("power_supported")) else None, "W", "NVML", "STALE" if (ws_stale and gpu.get("power_w") is not None) else ("LIVE" if (ws_online and gpu.get("power_w") is not None) else "UNSUPPORTED"), gpu_ts, None if gpu.get("power_supported") else "Not supported by Quadro P400 driver"),
        "cpu_util": _contract_field(cpu.get("usage_pct") if ws_online else None, "%", "Win32_GetSystemTimes", "STALE" if ws_stale else ("LIVE" if (ws_online and cpu.get("usage_pct") is not None) else "ERROR"), cpu_ts),
        "ram_pct": _contract_field(mem.get("used_pct") if ws_online else None, "%", "Win32_GlobalMemoryStatusEx", "STALE" if ws_stale else ("LIVE" if (ws_online and mem.get("used_pct") is not None) else "ERROR"), mem_ts),
        "llama_state": _contract_field(llama.get("runtime_state") or llama.get("state") or "STOPPED", "", "llama.cpp", "NOT_RUNNING" if not llama.get("online") else ("STALE" if ws_stale else "LIVE"), llama.get("source_timestamp")),
    }

    mini_ts = mini.get("timestamp")
    mini_source_iso = (
        datetime.datetime.fromtimestamp(mini_ts, tz=datetime.timezone.utc).isoformat()
        if isinstance(mini_ts, (int, float))
        else None
    )

    def _calc_metric_age_and_quality(group_dict: dict, val, max_age_sec: float = STALE_AFTER_SEC) -> tuple[float | None, str]:
        if not ws_online:
            return age_sec, "UNAVAILABLE"
        if val is None:
            return age_sec, "UNAVAILABLE"
        g_qual = group_dict.get("quality") if isinstance(group_dict, dict) else None
        if g_qual in ("ERROR", "UNKNOWN", "UNAVAILABLE"):
            return age_sec, g_qual
        src_ts = group_dict.get("source_timestamp") if isinstance(group_dict, dict) else None
        m_age = age_sec
        if isinstance(src_ts, str) and src_ts:
            dt = _parse_iso_utc(src_ts)
            if dt is not None:
                if ws_source_dt is not None:
                    metric_lag = max(0.0, (ws_source_dt - dt).total_seconds())
                    raw_age = (age_sec or 0.0) + metric_lag
                else:
                    raw_age = (now_dt - dt).total_seconds() - (clock_skew_sec or 0.0)
                m_age = round(max(0.0, raw_age), 2)
        if ws_stale or g_qual == "STALE" or (m_age is not None and m_age > max_age_sec):
            return m_age, "STALE"
        return m_age, "LIVE"

    z440_patch = {
        "quality": ws_quality,
        "sourceId": "z440-1hz-push@192.168.137.1",
        "sampledAtIso": ws_source_iso,
        "collectorTimestampIso": last_ingest_iso,
        "clockSkewSec": clock_skew_sec,
        "uptime": _format_uptime(ws.get("uptime_sec")) if ws_online else "OFFLINE",
        "healthScore": health_score,
        "cpuModel": cpu.get("name") or "Intel Xeon E5-1650 v4",
        "cpuBaseMhz": cpu.get("base_mhz"),
        "cpuUtil": cpu.get("usage_pct") if ws_online else None,
        "cpuClock": round(cpu["freq_mhz"] / 1000.0, 2) if (ws_online and isinstance(cpu.get("freq_mhz"), (int, float))) else None,
        "cpuTemp": (sensors.get("cpu_temp_c") if sensors.get("cpu_temp_c") is not None else cpu.get("temp_c")) if ws_online else None,
        "cpuTjMaxC": sensors.get("tjmax_c") if ws_online else None,
        "cpuPower": sensors.get("package_power_w") if ws_online else None,
        "cpuVcore": sensors.get("vcore_v") if ws_online else None,
        "cpuFanRpm": sensors.get("cpu_fan_rpm") if ws_online else None,
        "sysFanRpm": sensors.get("system_fan_rpm") if ws_online else None,
        "vrmTemp": sensors.get("vrm_temp_c") if ws_online else None,
        "pchTemp": sensors.get("pch_temp_c") if ws_online else None,
        "psuPower": sensors.get("psu_power_w") if ws_online else None,
        "discoveredSensors": sensors.get("discovered_sensors") or [],
        "hwinfoLastOkIso": sensor_sources.get("hwinfo_last_ok_iso"),
        "hwinfoError": sensor_sources.get("hwinfo_error"),
        "cpuInterruptRate": cpu.get("interrupt_rate") if ws_online else None,
        "cpuContextSwitchesSec": cpu.get("context_switches_sec") if ws_online else None,
        "cpuQueueLen": cpu.get("processor_queue_len") if ws_online else None,
        "perCorePct": (cpu.get("per_core_pct") or []) if ws_online else [],
        "perCoreMhz": (cpu.get("per_core_mhz") or []) if ws_online else [],
        "gpuModel": gpu.get("name") or "NVIDIA Quadro P400",
        "gpuDriverVersion": gpu.get("driver_version") if ws_online else None,
        "gpuPciBusId": gpu.get("pci_bus_id") if ws_online else None,
        "gpuPciVendorId": gpu.get("pci_vendor_id") if ws_online else None,
        "gpuPciDeviceId": gpu.get("pci_device_id") if ws_online else None,
        "gpuLoad": gpu.get("util_pct") if ws_online else None,
        "gpuComputeLoad": gpu.get("util_pct") if ws_online else None,
        "gpuMemCtrlLoad": gpu.get("mem_util_pct") if ws_online else None,
        "gpuTemp": gpu.get("temp_c") if ws_online else None,
        "gpuHotSpot": sensors.get("gpu_hot_spot_c") if ws_online else None,
        "gpuFanRpm": sensors.get("gpu_fan_rpm") if ws_online else None,
        "sensorProvider": sensor_sources.get("sensor_provider") if ws_online else None,
        "lhmAvailable": bool(sensor_sources.get("lhm_available")) if ws_online else False,
        "lhmLastOkIso": sensor_sources.get("lhm_last_ok_iso"),
        "lhmError": sensor_sources.get("lhm_error"),
        "driveTemps": lhm_drive_temps if ws_online else {},
        "gpuVramUsed": round(gpu["vram_used_mb"] / 1024.0, 2) if (ws_online and isinstance(gpu.get("vram_used_mb"), (int, float))) else None,
        "gpuVramTotal": round(gpu["vram_total_mb"] / 1024.0, 2) if (ws_online and isinstance(gpu.get("vram_total_mb"), (int, float))) else None,
        "gpuPower": gpu.get("power_w") if (ws_online and gpu.get("power_supported")) else None,
        "gpuPowerSupported": bool(gpu.get("power_supported")),
        "gpuPcieGenCurrent": gpu.get("pcie_gen_current") if ws_online else None,
        "gpuPcieWidthCurrent": gpu.get("pcie_width_current") if ws_online else None,
        "gpuPcieGenMax": gpu.get("pcie_gen_max") if ws_online else None,
        "gpuPcieWidthMax": gpu.get("pcie_width_max") if ws_online else None,
        "wddmDedicatedMb": gpu.get("wddm_dedicated_mb") if ws_online else None,
        "wddmSharedMb": gpu.get("wddm_shared_mb") if ws_online else None,
        "ramPct": mem.get("used_pct") if ws_online else None,
        "ramUsedGb": mem.get("used_gb") if ws_online else None,
        "ramFreeGb": mem.get("available_gb") if ws_online else None,
        "ramTotalGb": round(mem["total_gb"], 1) if (ws_online and isinstance(mem.get("total_gb"), (int, float))) else None,
        "pagefileTotalMb": mem.get("pagefile_total_mb") if ws_online else None,
        "pagefileUsedMb": mem.get("pagefile_used_mb") if ws_online else None,
        "pagefilePct": mem.get("pagefile_pct") if ws_online else None,
        "committedMb": mem.get("committed_mb") if ws_online else None,
        "commitLimitMb": mem.get("commit_limit_mb") if ws_online else None,
        "handleCount": mem.get("handle_count") if ws_online else None,
        "processCount": mem.get("process_count") if ws_online else None,
        "threadCount": mem.get("thread_count") if ws_online else None,
        "storagePct": stor_pct,
        "storageTotalGb": stor_total_gb,
        "storageUsedGb": stor_used_gb,
        "storageReadMbps": stor.get("read_mbps") if ws_online else None,
        "storageWriteMbps": stor.get("write_mbps") if ws_online else None,
        "storageReadIops": stor.get("read_iops") if ws_online else None,
        "storageWriteIops": stor.get("write_iops") if ws_online else None,
        "storageReadLatMs": stor.get("avg_read_latency_ms") if ws_online else None,
        "storageWriteLatMs": stor.get("avg_write_latency_ms") if ws_online else None,
        "storageLatMs": stor.get("avg_read_latency_ms") if ws_online else None,
        "storageQueueDepth": stor.get("queue_depth") if ws_online else None,
        "perDiskIo": (stor.get("per_disk_io") or {}) if ws_online else {},
        "disks": disks if ws_online else [],
        "volumes": vols if ws_online else [],
        "activeModel": (llama.get("model") or None) if ws_online else None,
        "modelPath": llama.get("model_path") if ws_online else None,
        "contextSize": llama.get("context_size") if ws_online else None,
        "batchSize": llama.get("batch_size") if ws_online else None,
        "kvCacheTokens": llama.get("kv_cache_tokens") if ws_online else None,
        "inferenceState": (llama.get("runtime_state") or llama.get("state") or "STOPPED") if ws_online else "UNSUPPORTED",
        "concurrentReq": llama.get("slots_active") if ws_online else None,
        "slotsTotal": llama.get("slots_total") if ws_online else None,
        "tokensPerSec": llama.get("active_gen_tok_s") if ws_online else None,
        "promptEvalTps": llama.get("active_prompt_tok_s") if ws_online else None,
        "lifetimeGenTps": llama.get("lifetime_gen_tok_s") if ws_online else None,
        "lifetimePromptTps": llama.get("lifetime_prompt_tok_s") if ws_online else None,
        "lastInferenceRequest": llama.get("last_request") if ws_online else None,
        "ollama": ollama if ws_online else {"online": False, "state": "STOPPED", "models": []},
        "netRxMbps": ws_rx if ws_online else None,
        "netTxMbps": ws_tx if ws_online else None,
        "networkInterfaces": (ws.get("network") or {}) if ws_online else {},
        "osInfo": os_info if ws_online else {},
        "tcpSummary": tcp_summary if ws_online else {},
        "firewall": firewall if ws_online else {},
        "dnsProbeMs": ws.get("dns_probe_ms") if ws_online else None,
        "servicesUp": srv_up if (ws_online and srv_vals) else None,
        "servicesTotal": len(srv_vals) if (ws_online and srv_vals) else None,
        "servicesCriticalUp": srv_crit_up if (ws_online and srv_crit_items) else None,
        "servicesCriticalTotal": len(srv_crit_items) if (ws_online and srv_crit_items) else None,
        "servicesOptionalUp": srv_opt_up if (ws_online and srv_opt_items) else None,
        "servicesOptionalTotal": len(srv_opt_items) if (ws_online and srv_opt_items) else None,
        "offlineCriticalServices": offline_critical if ws_online else [],
        "offlineOptionalServices": offline_optional if ws_online else [],
        "services": services if ws_online else {},
        "winServices": (ws.get("win_services") or {}) if ws_online else {},
        "winServicesList": (ws.get("win_services_list") or []) if ws_online else [],
        "containerRuntime": (ws.get("container_runtime") or {"installed": False, "status": "NOT_INSTALLED"}) if ws_online else {"installed": False, "status": "NOT_INSTALLED"},
        "processes": (ws.get("processes") or []) if ws_online else [],
        "scheduledTasks": (ws.get("scheduled_tasks") or []) if ws_online else [],
        "memoryLayers": mem_layers if ws_online else {},
        "agents": agents_data if ws_online else {"configured": False, "status": "NOT_CONFIGURED", "discovered_processes": []},
        "sensors": sensors if ws_online else {},
        "sensorSources": sensor_sources,
        "contract": z440_contract,
    }

    mini_mem = mini.get("memory", {})
    mini_stor = mini.get("storage", {})
    mini_quality = "LIVE" if mini_source_iso else "UNAVAILABLE"
    minipc_patch = {
        "verifiedInventory": True,
        "quality": mini_quality,
        "sourceId": "minipc-local@192.168.137.50",
        "sampledAtIso": mini_source_iso,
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

    cpu_age, cpu_qual = _calc_metric_age_and_quality(cpu, cpu.get("usage_pct"), STALE_AFTER_SEC)
    cpu_temp_age, cpu_temp_qual = _calc_metric_age_and_quality(cpu, cpu.get("temp_c"), STALE_AFTER_SEC)
    gpu_age, gpu_qual = _calc_metric_age_and_quality(gpu, gpu.get("util_pct"), 10.0)
    gpu_temp_age, gpu_temp_qual = _calc_metric_age_and_quality(gpu, gpu.get("temp_c"), 10.0)
    ram_age, ram_qual = _calc_metric_age_and_quality(mem, mem.get("used_pct"), STALE_AFTER_SEC)

    canonical_metrics = {
        "z440.cpu_utilization": _metric_envelope(
            "cpu_utilization", cpu.get("usage_pct"), "percent", "Win32_GetSystemTimes",
            cpu.get("source_timestamp") or ws_source_iso, last_ingest_iso, cpu_age, cpu_qual
        ),
        "z440.cpu_temperature": _metric_envelope(
            "cpu_temperature", (sensors.get("cpu_temp_c") if sensors.get("cpu_temp_c") is not None else cpu.get("temp_c")), "celsius", _sensor_src("cpu_temp_c"),
            _sensor_ts("cpu_temp_c") or cpu.get("source_timestamp") or ws_source_iso, last_ingest_iso, cpu_temp_age, cpu_temp_qual
        ),
        "z440.gpu_utilization": _metric_envelope(
            "gpu_utilization", gpu.get("util_pct"), "percent", "NVML",
            gpu.get("source_timestamp") or ws_source_iso, last_ingest_iso, gpu_age, gpu_qual
        ),
        "z440.gpu_temperature": _metric_envelope(
            "gpu_temperature", gpu.get("temp_c"), "celsius", "NVML",
            gpu.get("source_timestamp") or ws_source_iso, last_ingest_iso, gpu_temp_age, gpu_temp_qual
        ),
        "z440.ram_utilization": _metric_envelope(
            "ram_utilization", mem.get("used_pct"), "percent", "Win32_GlobalMemoryStatusEx",
            mem.get("source_timestamp") or ws_source_iso, last_ingest_iso, ram_age, ram_qual
        ),
        "minipc.cpu_utilization": _metric_envelope(
            "cpu_utilization", mini.get("cpu_pct"), "percent", "proc_stat",
            mini_source_iso, now_iso, 0.0 if mini_source_iso else None, mini_quality if mini.get("cpu_pct") is not None else "UNAVAILABLE"
        ),
    }

    connectivity = {
        "z440Connectivity": "OFFLINE" if not ws_online else ("STALE" if ws_stale else "ONLINE"),
        "minipcConnectivity": "ONLINE" if mini_source_iso else "ERROR",
        "collectorStatus": "OPERATIONAL" if db_ok else "DEGRADED",
        "telemetryFreshness": ws_quality,
        "clockSkewSec": clock_skew_sec,
    }

    incidents = alert_engine.get_ui_incidents()

    return {
        "connected": True,
        "mode": "minipc_push_1hz",
        "pollCadenceSec": 1.0,
        "collectorSeq": seq,
        "workstationOnline": ws_online,
        "workstationStale": ws_stale,
        "workstationAgeSec": age_sec,
        "healthScore": comp_score,
        "healthScores": health_scores,
        "apiMetrics": _get_api_metrics(),
        "connectivity": connectivity,
        "metrics": canonical_metrics,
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
def _rank_values(vals: list[float]) -> list[float]:
    """Average-tie ranking for Spearman correlation."""
    n = len(vals)
    indexed = sorted(enumerate(vals), key=lambda p: p[1])
    ranks = [0.0] * n
    i = 0
    while i < n:
        j = i
        while j + 1 < n and indexed[j + 1][1] == indexed[i][1]:
            j += 1
        avg_rank = 0.5 * (i + j) + 1.0
        for k in range(i, j + 1):
            ranks[indexed[k][0]] = avg_rank
        i = j + 1
    return ranks


def _pearson_r_raw(xs: list[float], ys: list[float]) -> float | None:
    n = len(xs)
    if n < 3:
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    dx = sum((x - mx) ** 2 for x in xs)
    dy = sum((y - my) ** 2 for y in ys)
    den = math.sqrt(dx * dy)
    if den < 1e-12:
        return None
    return max(-1.0, min(1.0, num / den))


def _lag1_autocorr(xs: list[float]) -> float:
    if len(xs) < 6:
        return 0.0
    r = _pearson_r_raw(xs[:-1], xs[1:])
    return 0.0 if r is None else max(-0.99, min(0.99, r))


def _format_p_value(p: float | None) -> str:
    if p is None or not math.isfinite(p):
        return "p=—"
    if p < 0.001:
        return "p<0.001"
    return f"p={p:.3f}"


def _pearson_stats(r: float, n: int) -> tuple[float, float, float]:
    """Return (two_tailed_p_value, ci95_low, ci95_high) using Fisher z & normal/t approx."""
    if n <= 3 or abs(r) >= 1.0 - 1e-12:
        return (1e-12 if abs(r) >= 1.0 - 1e-12 else 1.0), r, r
    z = 0.5 * math.log((1.0 + r) / (1.0 - r))
    se = 1.0 / math.sqrt(n - 3)
    ci_low = round(math.tanh(z - 1.96 * se), 3)
    ci_high = round(math.tanh(z + 1.96 * se), 3)
    t_stat = abs(r) * math.sqrt((n - 2) / max(1e-12, 1.0 - r * r))
    p_raw = min(1.0, max(0.0, math.erfc(t_stat / math.sqrt(2.0))))
    if p_raw == 0.0:
        p_val = 1e-15
    elif p_raw < 1e-4:
        p_val = float(f"{p_raw:.3e}")
    else:
        p_val = round(p_raw, 5)
    return p_val, ci_low, ci_high


def _best_lag_xcorr(xs: list[float], ys: list[float], max_lag: int = 4) -> tuple[int, float]:
    """Return (best_lag_steps, best_r) over [-max_lag, +max_lag]. Positive lag means X leads Y."""
    n = len(xs)
    best_lag = 0
    best_r = _pearson_r_raw(xs, ys) or 0.0
    for lag in range(-max_lag, max_lag + 1):
        if lag == 0:
            continue
        if lag > 0:
            x_seg, y_seg = xs[:-lag], ys[lag:]
        else:
            k = -lag
            x_seg, y_seg = xs[k:], ys[:-k]
        if len(x_seg) < 16 or n - abs(lag) < 16:
            continue
        r = _pearson_r_raw(x_seg, y_seg)
        if r is not None and abs(r) > abs(best_r):
            best_r = r
            best_lag = lag
    return best_lag, round(best_r, 3)


_cached_corr_by_window: dict[str, tuple[float, dict]] = {}


def compute_correlations(window_key: str = "1h", force_refresh: bool = False) -> dict:
    global _cached_corr, _cached_corr_mono
    wk = window_key if window_key in WINDOW_SECONDS_MAP else "1h"
    window_sec = WINDOW_SECONDS_MAP[wk]
    expected_samples = max(1, int(window_sec // SNAPSHOT_INTERVAL_SEC))
    sql_limit = min(4000, max(240, expected_samples))

    now_mono = time.monotonic()
    cached_entry = _cached_corr_by_window.get(wk)
    if not force_refresh and cached_entry is not None and (now_mono - cached_entry[0]) < 15.0:
        return cached_entry[1]

    cols = [
        ("cpu_pct", "CPU Load %"),
        ("ram_pct", "RAM Used %"),
        ("gpu_util_pct", "GPU Load %"),
        ("gpu_temp", "GPU Temp °C"),
        ("io_total_mbs", "Disk I/O MB/s"),
    ]
    pairs = []
    n_rows = 0
    try:
        cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=window_sec)).isoformat()
        with get_db_connection(timeout=3.0) as conn:
            rows = conn.execute(
                "SELECT cpu_pct, ram_pct, gpu_util_pct, gpu_temp, io_total_mbs FROM snapshots "
                "WHERE timestamp >= ? AND (quality IS NULL OR quality = 'LIVE') "
                "ORDER BY id DESC LIMIT ?",
                (cutoff, sql_limit),
            ).fetchall()
        # Reverse to chronological order for autocorrelation and lagged cross-correlation
        rows.reverse()
        n_rows = len(rows)
        if n_rows >= 20:
            for i in range(len(cols)):
                for j in range(i + 1, len(cols)):
                    xs, ys = [], []
                    for r in rows:
                        if isinstance(r[i], (int, float)) and isinstance(r[j], (int, float)):
                            xs.append(float(r[i]))
                            ys.append(float(r[j]))
                    n = len(xs)
                    if n < 20:
                        continue
                    r_raw = _pearson_r_raw(xs, ys)
                    if r_raw is None:
                        continue
                    r_val = round(r_raw, 3)
                    sp_raw = _pearson_r_raw(_rank_values(xs), _rank_values(ys))
                    sp_val = round(sp_raw, 3) if sp_raw is not None else None
                    # Bartlett / Quenouille effective sample size adjustment for AR(1) autocorrelation
                    rx = _lag1_autocorr(xs)
                    ry = _lag1_autocorr(ys)
                    prod = rx * ry
                    n_eff_raw = n * ((1.0 - prod) / max(1e-6, 1.0 + prod))
                    n_eff = max(4, min(n, int(round(n_eff_raw))))
                    p_val, ci_low, ci_high = _pearson_stats(r_raw, n_eff)
                    best_lag_steps, best_lag_r = _best_lag_xcorr(xs, ys, max_lag=4)
                    abs_r = abs(r_val)
                    strength = "STRONG" if abs_r >= 0.7 else ("MODERATE" if abs_r >= 0.4 else "WEAK")
                    direction = "POSITIVE" if r_val >= 0 else "NEGATIVE"
                    pairs.append(
                        {
                            "x_label": cols[i][1],
                            "y_label": cols[j][1],
                            "r": r_val,
                            "spearman_rho": sp_val,
                            "p_value": p_val,
                            "ci_low": ci_low,
                            "ci_high": ci_high,
                            "strength": strength,
                            "direction": direction,
                            "n": n,
                            "n_eff": n_eff,
                            "best_lag_steps": best_lag_steps,
                            "best_lag_sec": int(best_lag_steps * SNAPSHOT_INTERVAL_SEC),
                            "best_lag_r": best_lag_r,
                            "causal_claim": False,
                            "evidence_tier": "L2",
                            "summary": (
                                f"{cols[i][1]} and {cols[j][1]} show {strength.lower()} {direction.lower()} correlation "
                                f"(r={r_val}, rho={sp_val}, n={n}, n_eff={n_eff}, {_format_p_value(p_val)}). Correlation only, not causation."
                            ),
                        }
                    )
        pairs.sort(key=lambda p: abs(p["r"]), reverse=True)
    except Exception as exc:
        logger.warning(f"Correlation compute error: {exc}")

    res = {
        "window": wk,
        "cadence_sec": SNAPSHOT_INTERVAL_SEC,
        "total_rows": n_rows,
        "expected_samples": expected_samples,
        "pairs": pairs[:8],
        "min_samples_required": 20,
        "granger_status": "NOT_COMPUTED",
        "granger_reason": "Pairwise VAR Granger causality requires stationary, evenly spaced series; deferred to avoid spurious causal claims.",
        "autocorrelation_note": "CI and p-values use Bartlett AR(1) effective sample size (n_eff <= n) to adjust for 15s serial autocorrelation.",
    }
    _cached_corr_by_window[wk] = (now_mono, res)
    if wk == "1h":
        _cached_corr = res
        _cached_corr_mono = now_mono
    return res


WINDOW_SECONDS_MAP = {
    "5m": 300,
    "15m": 900,
    "1h": 3600,
    "6h": 21600,
    "24h": 86400,
    "7d": 604800,
}
RANGE_ALIAS_MAP = {
    "1h": "1h",
    "24h": "24h",
    "7d": "7d",
}


def _parse_iso_utc(ts_str: str) -> datetime.datetime | None:
    try:
        dt = datetime.datetime.fromisoformat(ts_str.replace("Z", "+00:00"))
        return dt if dt.tzinfo else dt.replace(tzinfo=datetime.timezone.utc)
    except Exception:
        return None


def _compute_coverage(timestamps_iso: list[str], window_sec: float) -> dict:
    expected_samples = max(1, int(window_sec // SNAPSHOT_INTERVAL_SEC))
    sample_count = len(timestamps_iso)
    if sample_count < 2:
        covered_sec = SNAPSHOT_INTERVAL_SEC if sample_count == 1 else 0.0
        elapsed_sec = 0.0
    else:
        parsed = [dt for dt in (_parse_iso_utc(t) for t in timestamps_iso) if dt is not None]
        if len(parsed) < 2:
            covered_sec = 0.0
            elapsed_sec = 0.0
        else:
            max_gap = SNAPSHOT_INTERVAL_SEC * 3.0
            covered_sec = 0.0
            for i in range(1, len(parsed)):
                gap = (parsed[i] - parsed[i - 1]).total_seconds()
                if 0.0 <= gap <= max_gap:
                    covered_sec += gap
            covered_sec = min(float(window_sec), covered_sec + SNAPSHOT_INTERVAL_SEC)
            elapsed_sec = max(0.0, (parsed[-1] - parsed[0]).total_seconds())
    coverage_pct = round(min(100.0, (covered_sec / window_sec) * 100.0), 1) if window_sec > 0 else 0.0
    return {
        "expected_samples": expected_samples,
        "sample_count": sample_count,
        "actual_covered_sec": round(covered_sec, 1),
        "elapsed_sec": round(elapsed_sec, 1),
        "coverage_pct": coverage_pct,
        "missing_data_pct": round(max(0.0, 100.0 - coverage_pct), 1),
    }


def _calc_numeric_stats(values: list) -> dict:
    valid = sorted(float(v) for v in values if isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v))
    if not valid:
        return {"count": 0, "min": None, "max": None, "avg": None, "p95": None}
    n = len(valid)
    p95_idx = min(n - 1, int(math.ceil(0.95 * n)) - 1)
    return {
        "count": n,
        "min": round(valid[0], 2),
        "max": round(valid[-1], 2),
        "avg": round(sum(valid) / n, 2),
        "p95": round(valid[p95_idx], 2),
    }


def compute_baselines(window_key: str = "7d") -> dict:
    global _cached_baselines, _cached_baselines_mono
    now_mono = time.monotonic()
    if window_key == "7d" and _cached_baselines is not None and (now_mono - _cached_baselines_mono) < 60.0:
        return _cached_baselines

    if window_key not in ("1h", "24h", "7d"):
        window_key = "7d"
    target_sec = float(WINDOW_SECONDS_MAP[window_key])
    target_hours = target_sec / 3600.0

    with state_lock:
        ws = dict(latest_state["workstation"])

    cur_vals = {
        "CPU": ws.get("cpu", {}).get("usage_pct"),
        "RAM": ws.get("memory", {}).get("used_pct"),
        "GPU": ws.get("gpu", {}).get("util_pct"),
        "TEMP": ws.get("gpu", {}).get("temp_c"),
    }

    metrics = []
    cov = {"expected_samples": int(target_sec // SNAPSHOT_INTERVAL_SEC), "sample_count": 0, "actual_covered_sec": 0.0, "elapsed_sec": 0.0, "coverage_pct": 0.0, "missing_data_pct": 100.0}
    try:
        cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=target_sec)).isoformat()
        with get_db_connection(timeout=3.0) as conn:
            rows = conn.execute(
                "SELECT timestamp, cpu_pct, ram_pct, gpu_util_pct, gpu_temp FROM snapshots WHERE timestamp >= ? AND (quality IS NULL OR quality = 'LIVE') ORDER BY timestamp ASC",
                (cutoff,),
            ).fetchall()
        cov = _compute_coverage([r[0] for r in rows], target_sec)

        col_map = [("CPU", 1), ("RAM", 2), ("GPU", 3), ("TEMP", 4)]
        for label, idx in col_map:
            vals = [float(r[idx]) for r in rows if isinstance(r[idx], (int, float))]
            cur = cur_vals.get(label)
            if len(vals) >= 2:
                mean = sum(vals) / len(vals)
                var = sum((v - mean) ** 2 for v in vals) / len(vals)
                std = math.sqrt(var)
                z = round((cur - mean) / std, 2) if (isinstance(cur, (int, float)) and std > 1e-6) else None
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

    min_req_samples = int(cov["expected_samples"] * 0.80)
    min_req_hours = round(target_hours * 0.80, 2)
    elapsed_hours = round(cov["elapsed_sec"] / 3600.0, 2)
    ready = (
        elapsed_hours >= min_req_hours
        and cov["sample_count"] >= min_req_samples
        and cov["coverage_pct"] >= 80.0
    )

    res = {
        "ready": ready,
        "window": window_key,
        "cadence_sec": SNAPSHOT_INTERVAL_SEC,
        "sample_count": cov["sample_count"],
        "expected_samples": cov["expected_samples"],
        "min_required_samples": min_req_samples,
        "coverage_pct": cov["coverage_pct"],
        "min_required_coverage_pct": 80.0,
        "sample_window_hours": elapsed_hours,
        "min_required_hours": min_req_hours,
        "target_window_hours": target_hours,
        "metrics": metrics,
    }
    if window_key == "7d":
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

            if (
                (now_mono - latest_state["last_snapshot_mono"]) >= SNAPSHOT_INTERVAL_SEC
                and latest_state["workstation_online"]
                and not latest_state["workstation_stale"]
            ):
                next_snap = latest_state["last_snapshot_mono"] + SNAPSHOT_INTERVAL_SEC
                latest_state["last_snapshot_mono"] = next_snap if (now_mono - next_snap) < (2 * SNAPSHOT_INTERVAL_SEC) else now_mono
                ws_snap = dict(latest_state["workstation"])
                snap_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
                snapshot_row = _build_snapshot_tuple(
                    ws_snap, snap_iso, latest_state.get("clock_skew_sec"), quality="LIVE"
                )

        if snapshot_row is not None:
            enqueue_db_write("snapshot", snapshot_row)

        if need_broadcast and ws_copy is not None:
            alerts, events = alert_engine.evaluate(ws_copy, new_stale, new_online)
            with state_lock:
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

    def _cors_origin(self) -> str | None:
        origin = (self.headers.get("Origin") or "").strip()
        if origin and origin in ALLOWED_ORIGINS:
            return origin
        return None

    def _check_token(self, expected: str) -> bool:
        if not expected:
            if os.environ.get("TELEMETRY_REQUIRE_AUTH", "").strip().lower() in ("1", "true", "yes"):
                self._drain_request_body()
                self._send_json(503, {"error": "Server authentication token is required but not configured"}, close=True)
                return False
            return True
        auth = (self.headers.get("Authorization") or "").strip()
        tok = auth[7:].strip() if auth.lower().startswith("bearer ") else ""
        if not tok:
            tok = (self.headers.get("X-Telemetry-Token") or self.headers.get("X-Admin-Token") or "").strip()
        if not tok:
            self._drain_request_body()
            self._send_json(401, {"error": "Missing authorization token"}, close=True)
            return False
        if not hmac.compare_digest(tok, expected):
            self._drain_request_body()
            self._send_json(403, {"error": "Invalid authorization token"}, close=True)
            return False
        return True

    def _drain_request_body(self, max_bytes: int = 262144) -> None:
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            self.close_connection = True
            return
        if length <= 0:
            return
        if length > max_bytes:
            self.close_connection = True
            return
        remaining = length
        while remaining > 0:
            chunk = self.rfile.read(min(remaining, 65536))
            if not chunk:
                self.close_connection = True
                break
            remaining -= len(chunk)

    def _send_json(self, code: int, data: dict, close: bool = False):
        if getattr(self, "_req_t0", None) is not None and not getattr(self, "_req_recorded", False):
            route = getattr(self, "_req_route", self.path.split("?")[0].rstrip("/") or "/")
            _record_api_metric(self.command, route, code, (time.perf_counter() - self._req_t0) * 1000.0)
            self._req_recorded = True
        body = json.dumps(data, separators=(",", ":")).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        if close:
            self.send_header("Connection", "close")
            self.close_connection = True
        origin = self._cors_origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        origin = self._cors_origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, PATCH, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization, X-Telemetry-Token, X-Admin-Token")
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_PATCH(self):
        self._req_t0 = time.perf_counter()
        self._req_route = self.path.split("?")[0].rstrip("/") or "/"
        self._req_recorded = False
        if not self._is_ip_allowed():
            self._send_json(403, {"error": "Forbidden"})
            return
        if not self._check_token(ADMIN_TOKEN):
            return
        path_clean = self.path.split("?")[0].rstrip("/")
        if not path_clean.startswith("/api/incidents/"):
            self._send_json(404, {"error": "Not Found"})
            return
        inc_id = path_clean[len("/api/incidents/"):].strip()
        if not inc_id:
            self._send_json(400, {"error": "Missing incident ID"})
            return
        try:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
        except Exception as exc:
            self._send_json(400, {"error": f"Bad JSON: {exc}"})
            return
        code, res = alert_engine.mutate(
            inc_id,
            action=str(body.get("action") or ""),
            value=body.get("value"),
            note_text=str(body.get("noteText") or ""),
            actor=str(body.get("actor") or "operator"),
            silence_minutes=int(body.get("silenceMinutes") or 60),
        )
        if code == 200:
            broadcast_sse(build_ui_payload())
        self._send_json(code, res)

    def do_POST(self):
        self._req_t0 = time.perf_counter()
        self._req_route = self.path.split("?")[0].rstrip("/") or "/"
        self._req_recorded = False
        if not self._is_ip_allowed():
            self._send_json(403, {"error": "Forbidden"})
            return

        path_clean = self.path.split("?")[0].rstrip("/")
        if path_clean == "/api/incidents/silence-all-info":
            if not self._check_token(ADMIN_TOKEN):
                return
            try:
                length = int(self.headers.get("Content-Length", "0"))
                body = json.loads(self.rfile.read(length).decode("utf-8")) if length > 0 else {}
            except Exception as exc:
                self._send_json(400, {"error": f"Bad JSON: {exc}"})
                return
            ids = body.get("ids") if isinstance(body.get("ids"), list) else []
            silenced = 0
            for iid in ids:
                if isinstance(iid, str):
                    c, r = alert_engine.mutate(iid, action="silence", value=True, actor=str(body.get("actor") or "operator"))
                    if c == 200 and r.get("changed"):
                        silenced += 1
            broadcast_sse(build_ui_payload())
            self._send_json(200, {"ok": True, "silencedCount": silenced})
            return

        if path_clean == "/api/forecast":
            self._drain_request_body()
            self._send_json(
                501,
                {
                    "available": False,
                    "error": (
                        "External AI Forecast API is not enabled on the Mini PC collector (:8085). "
                        "Use GET /api/diagnostics for local read-only evidence analysis."
                    ),
                },
                close=True,
            )
            return

        if path_clean != "/api/ingest/workstation":
            self._drain_request_body()
            self._send_json(404, {"error": "Not Found"})
            return
        if not self._check_token(INGEST_TOKEN):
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

        now_mono = time.monotonic()
        now_dt = datetime.datetime.now(datetime.timezone.utc)
        now_iso = now_dt.isoformat()

        # 1. Validate timestamps & staleness BEFORE caching sample_id or updating online status
        clock_skew_sec = None
        src_iso = ws_frame.get("source_timestamp") or ws_frame.get("iso_timestamp")
        if src_iso is not None:
            if not isinstance(src_iso, str) or not src_iso.strip():
                self._send_json(400, {"error": "Invalid source_timestamp"})
                return
            src_dt = _parse_iso_utc(src_iso)
            if src_dt is None:
                self._send_json(400, {"error": "Malformed ISO source_timestamp"})
                return
            clock_skew_sec = round(now_dt.timestamp() - src_dt.timestamp(), 3)

        # Distinguish monotonic transit delay from wall-clock skew
        ws_mono = ws_frame.get("monotonic_ts")
        transit_delay = 0.0
        new_mono_offset = None
        with state_lock:
            base_offset = latest_state.get("ws_mono_offset")
            persisted_skew = latest_state.get("persisted_clock_skew_sec")
        if base_offset is None and persisted_skew is not None and clock_skew_sec is not None:
            first_frame_delay = clock_skew_sec - persisted_skew
            if first_frame_delay > STALE_AFTER_SEC:
                transit_delay = max(transit_delay, first_frame_delay)
        if isinstance(ws_mono, (int, float)) and not isinstance(ws_mono, bool):
            raw_offset = now_mono - float(ws_mono)
            if base_offset is None:
                new_mono_offset = raw_offset
            else:
                transit_delay = max(transit_delay, raw_offset - base_offset)
                if raw_offset - base_offset < -0.5:
                    new_mono_offset = raw_offset
                    transit_delay = 0.0

        frame_age = ws_frame.get("frame_age_sec")
        explicit_stale = bool(
            ws_frame.get("stale") is True
            or ws_frame.get("quality") == "STALE"
            or (isinstance(frame_age, (int, float)) and frame_age > STALE_AFTER_SEC)
            or transit_delay > STALE_AFTER_SEC
        )
        if explicit_stale:
            self._send_json(422, {"error": "Stale/delayed frame rejected", "rejected_stale": True, "transit_delay_sec": round(transit_delay, 2)})
            return

        # 2. Idempotent sample_id deduplication ONLY after frame passes validation
        sample_id = ws_frame.get("sample_id")
        if isinstance(sample_id, str) and sample_id:
            with state_lock:
                if sample_id in _seen_sample_set:
                    self._send_json(200, {"ok": True, "duplicate": True, "seq": ws_frame.get("collector_seq")})
                    return
                if len(_seen_sample_ids) == _seen_sample_ids.maxlen:
                    old = _seen_sample_ids.popleft()
                    _seen_sample_set.discard(old)
                _seen_sample_ids.append(sample_id)
                _seen_sample_set.add(sample_id)

        mini_frame = sample_minipc_local()
        alerts, events = alert_engine.evaluate(ws_frame, ws_stale=False, ws_online=True)

        with state_lock:
            latest_state["workstation"] = ws_frame
            latest_state["minipc"] = mini_frame
            latest_state["alerts"] = alerts
            latest_state["last_ws_ingest_mono"] = now_mono
            latest_state["last_ws_ingest_iso"] = now_iso
            latest_state["last_ws_seq"] = ws_frame.get("collector_seq")
            latest_state["workstation_online"] = True
            latest_state["workstation_stale"] = False
            latest_state["clock_skew_sec"] = clock_skew_sec
            if clock_skew_sec is not None:
                latest_state["persisted_clock_skew_sec"] = clock_skew_sec
            if new_mono_offset is not None:
                latest_state["ws_mono_offset"] = new_mono_offset

        if events:
            for ev_type, summary, details in events:
                enqueue_db_write("event", (now_iso, ev_type, summary, details))
            enqueue_db_write(
                "snapshot",
                _build_snapshot_tuple(ws_frame, now_iso, clock_skew_sec, quality="LIVE"),
            )

        for req_rec in (ws_frame.get("inference_requests") or []):
            if isinstance(req_rec, dict) and req_rec.get("request_id"):
                enqueue_db_write(
                    "inference_request",
                    (
                        req_rec["request_id"],
                        req_rec.get("ts_utc") or now_iso,
                        req_rec.get("engine") or "llama.cpp",
                        req_rec.get("model") or "unknown",
                        req_rec.get("prompt_tokens"),
                        req_rec.get("gen_tokens"),
                        req_rec.get("prompt_tok_s"),
                        req_rec.get("gen_tok_s"),
                        req_rec.get("duration_ms"),
                    ),
                )

        broadcast_sse(build_ui_payload())
        self._send_json(200, {"ok": True, "seq": ws_frame.get("collector_seq")})

    def do_GET(self):
        self._req_t0 = time.perf_counter()
        self._req_route = self.path.split("?")[0].rstrip("/") or "/"
        self._req_recorded = False
        if not self._is_ip_allowed():
            self._send_json(403, {"error": "Forbidden"})
            return

        path_clean = self._req_route
        qs = self.path.split("?")[1] if "?" in self.path else ""

        if path_clean == "/api/telemetry/stream":
            _record_api_metric(self.command, path_clean, 200, (time.perf_counter() - self._req_t0) * 1000.0)
            self._req_recorded = True
            self._handle_sse()
            return

        if path_clean in ("/api/telemetry", "/api/status"):
            self._send_json(200, build_ui_payload())
            return

        if path_clean in ("/api/correlations", "/api/telemetry/correlations"):
            win = "1h"
            force_refresh = False
            for param in qs.split("&"):
                if param.startswith("window="):
                    win = param.split("=", 1)[-1].strip().lower()
                elif param.startswith("refresh=") and param.split("=", 1)[-1].strip() in ("1", "true"):
                    force_refresh = True
            self._send_json(200, compute_correlations(win, force_refresh=force_refresh))
            return

        if path_clean in ("/api/baselines", "/api/telemetry/baselines"):
            win = "7d"
            for param in qs.split("&"):
                if param.startswith("window="):
                    win = param.split("=")[-1].strip().lower()
            self._send_json(200, compute_baselines(win))
            return

        if path_clean == "/api/inference/requests":
            self._handle_inference_requests()
            return

        if path_clean == "/api/memory/layers":
            with state_lock:
                ml = dict((latest_state["workstation"] or {}).get("memory_layers") or {})
            self._send_json(200, ml if ml else {"available": False, "reason": "No memory layer telemetry received"})
            return

        if path_clean in ("/api/diagnostics", "/api/telemetry/diagnostics"):
            try:
                from ai_diagnostics import build_diagnostic_report
            except ImportError:
                from core.ai_diagnostics import build_diagnostic_report
            report = build_diagnostic_report(
                build_ui_payload(),
                baselines=compute_baselines("7d"),
                correlations=compute_correlations("1h"),
            )
            self._send_json(200, report)
            return

        if path_clean == "/api/contracts":
            build_sha = "unknown"
            ver_file = os.path.join(DIST_DIR, "version.json")
            if os.path.isfile(ver_file):
                try:
                    with open(ver_file, "r", encoding="utf-8") as vf:
                        build_sha = json.load(vf).get("gitSha", "unknown")
                except Exception:
                    pass
            self._send_json(200, {
                "build_sha": build_sha,
                "db_status": "OK" if latest_state["db_ok"] else "ERROR",
                "api_metrics": _get_api_metrics(),
            })
            return

        if path_clean in ("/api/alerts", "/api/telemetry/alerts"):
            self._send_json(200, {"alerts": alert_engine.get_ui_incidents()})
            return

        if path_clean in ("/history", "/api/history", "/api/telemetry/history"):
            self._handle_history(qs)
            return

        if path_clean == "/events":
            self._handle_events()
            return

        if path_clean == "/health":
            build_sha = "unknown"
            ver_file = os.path.join(DIST_DIR, "version.json")
            if os.path.isfile(ver_file):
                try:
                    with open(ver_file, "r", encoding="utf-8") as vf:
                        build_sha = json.load(vf).get("gitSha", "unknown")
                except Exception:
                    pass
            self._send_json(
                200,
                {
                    "status": "healthy" if latest_state["db_ok"] else "degraded",
                    "mode": "minipc_push_1hz",
                    "workstation_online": latest_state["workstation_online"],
                    "workstation_stale": latest_state["workstation_stale"],
                    "dist_available": os.path.isdir(DIST_DIR),
                    "build_sha": build_sha,
                    "db_writable": latest_state["db_ok"],
                },
            )
            return

        self._serve_static(path_clean)

    def _handle_sse(self):
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "keep-alive")
        origin = self._cors_origin()
        if origin:
            self.send_header("Access-Control-Allow-Origin", origin)
            self.send_header("Vary", "Origin")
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

    def _handle_inference_requests(self):
        try:
            with get_db_connection(timeout=5.0) as conn:
                rows = conn.execute(
                    """
                    SELECT request_id, ts_utc, engine, model, prompt_tokens, gen_tokens, prompt_tok_s, gen_tok_s, duration_ms
                    FROM inference_requests ORDER BY ts_utc DESC LIMIT 50
                    """
                ).fetchall()
            self._send_json(
                200,
                {
                    "requests": [
                        {
                            "request_id": r[0],
                            "ts_utc": r[1],
                            "engine": r[2],
                            "model": r[3],
                            "prompt_tokens": r[4],
                            "gen_tokens": r[5],
                            "prompt_tok_s": r[6],
                            "gen_tok_s": r[7],
                            "duration_ms": r[8],
                        }
                        for r in rows
                    ]
                },
            )
        except Exception as exc:
            self._send_json(500, {"error": str(exc)})

    def _handle_history(self, qs: str):
        window_param = None
        range_param = None
        limit = MAX_CHART_POINTS
        for param in qs.split("&"):
            if not param:
                continue
            if param.startswith("window="):
                window_param = param.split("=")[-1].strip().lower()
            elif param.startswith("range="):
                range_param = param.split("=")[-1].strip().lower()
            elif param.startswith("limit="):
                try:
                    limit = max(1, min(2000, int(param.split("=")[-1])))
                except ValueError:
                    self._send_json(400, {"error": "Invalid limit parameter"})
                    return

        if window_param is not None:
            if window_param not in WINDOW_SECONDS_MAP:
                self._send_json(400, {"error": f"Invalid window '{window_param}'. Allowed: {sorted(WINDOW_SECONDS_MAP)}"})
                return
            window_key = window_param
        elif range_param is not None:
            if range_param not in RANGE_ALIAS_MAP:
                self._send_json(400, {"error": f"Invalid range '{range_param}'. Allowed: {sorted(RANGE_ALIAS_MAP)}"})
                return
            window_key = RANGE_ALIAS_MAP[range_param]
        else:
            window_key = "1h"

        window_sec = WINDOW_SECONDS_MAP[window_key]
        cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=window_sec)).isoformat()
        try:
            with get_db_connection(timeout=5.0) as conn:
                rows = conn.execute(
                    """
                    SELECT timestamp, cpu_pct, cpu_temp, ram_pct, gpu_util_pct, gpu_vram_mb, ollama_model, eval_speed
                    FROM snapshots
                    WHERE timestamp >= ? AND (quality IS NULL OR quality = 'LIVE')
                    ORDER BY timestamp ASC
                    """,
                    (cutoff,),
                ).fetchall()

            cov = _compute_coverage([r[0] for r in rows], float(window_sec))
            stats = {
                "cpu": _calc_numeric_stats([r[1] for r in rows]),
                "cpu_temp": _calc_numeric_stats([r[2] for r in rows]),
                "ram": _calc_numeric_stats([r[3] for r in rows]),
                "gpu": _calc_numeric_stats([r[4] for r in rows]),
                "eval_speed": _calc_numeric_stats([r[7] for r in rows]),
            }
            # Downsample evenly if rows exceed requested limit while preserving first & last
            if len(rows) > limit and limit >= 2:
                step = (len(rows) - 1) / (limit - 1)
                sampled = [rows[int(round(i * step))] for i in range(limit)]
            else:
                sampled = rows[-limit:]

            self._send_json(
                200,
                {
                    "window": window_key,
                    "requested_window_sec": window_sec,
                    "cadence_sec": SNAPSHOT_INTERVAL_SEC,
                    "expected_samples": cov["expected_samples"],
                    "sample_count": cov["sample_count"],
                    "actual_covered_sec": cov["actual_covered_sec"],
                    "coverage_pct": cov["coverage_pct"],
                    "missing_data_pct": cov["missing_data_pct"],
                    "stats": stats,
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
                        for r in sampled
                    ],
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
    parser = argparse.ArgumentParser(description="Mini PC Consolidated Telemetry Hub")
    parser.add_argument("--migrate-only", action="store_true", help="Run DB schema migrations and exit")
    args, _ = parser.parse_known_args()

    signal.signal(signal.SIGINT, _handle_signal)
    signal.signal(signal.SIGTERM, _handle_signal)

    init_db()
    if args.migrate_only:
        logger.info(f"Schema migrations verified on {DB_PATH}")
        return
    alert_engine.load_from_db()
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
