#!/usr/bin/env python3
"""
Mini PC Telemetry Capture Daemon (Optimised)
--------------------------------------------
Polls HP Z440 Master Telemetry Hub (http://192.168.137.1:8080/api/stats) over direct LAN.
Provides:
  1. Accurate interval scheduling with monotonic time and zero cumulative drift.
  2. Bounded, high-performance historical queries (/history, /events, /health) on port 8085.
  3. Strict validation: distinguishes missing sensor readings (stored as NULL) from 0.0.
  4. Robust Ollama model tracking, distinguishing model unloaded vs unavailable.
  5. Resilient SQLite operations with WAL mode, NORMAL synchronicity, and busy timeouts.
  6. Non-blocking multi-threaded API server via ThreadingHTTPServer.
  7. Graceful shutdown on SIGTERM / SIGINT and self-healing API thread recovery.
"""

import os
import sys
import time
import json
import math
import sqlite3
import datetime
import logging
import signal
import ipaddress
import urllib.request
import urllib.error
import threading
from contextlib import contextmanager
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

# ==========================================
# CONFIGURATION
# ==========================================
WORKSTATION_URL = os.environ.get("WORKSTATION_URL", "http://192.168.137.1:8080/api/stats")
POLL_INTERVAL_SEC = 30.0
RETENTION_DAYS = 30
API_HOST = os.environ.get("TELEMETRY_API_HOST", "0.0.0.0")
API_PORT = int(os.environ.get("TELEMETRY_API_PORT", "8085"))
TARGET_CHART_POINTS = 300
MAX_CHART_POINTS = 300
HTTP_TIMEOUT_SEC = 5.0
BUSY_TIMEOUT_MS = 5000

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "hub_telemetry.db")

# Allowed networks for API access (Localhost, Workstation LAN, Wi-Fi LAN, Private ranges)
ALLOWED_NETWORKS = [
    ipaddress.ip_network("127.0.0.0/8"),
    ipaddress.ip_network("192.168.137.0/24"),
    ipaddress.ip_network("192.168.10.0/24"),
    ipaddress.ip_network("10.0.0.0/8"),
    ipaddress.ip_network("172.16.0.0/12"),
    ipaddress.ip_network("192.168.0.0/16"),
]

# ==========================================
# LOGGING SETUP
# ==========================================
logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] [telemetry_collector] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S"
)
logger = logging.getLogger("telemetry_collector")

# ==========================================
# GLOBAL RUNTIME STATE
# ==========================================
shutdown_event = threading.Event()
collector_lock = threading.Lock()

runtime_health = {
    "collector_running": True,
    "last_success_monotonic": None,
    "last_success_iso": None,
    "last_duration_ms": None,
    "last_error": None,
    "total_cycles": 0,
    "successful_cycles": 0,
    "failed_cycles": 0,
}

last_model_seen = None
last_burn_alert = False
is_initial_cycle = True

# ==========================================
# DATABASE UTILITIES
# ==========================================
@contextmanager
def get_db_connection(timeout=10.0):
    conn = sqlite3.connect(DB_PATH, timeout=timeout)
    try:
        conn.execute(f"PRAGMA busy_timeout={BUSY_TIMEOUT_MS};")
        conn.execute("PRAGMA synchronous=NORMAL;")
        yield conn
    finally:
        conn.close()

def get_storage_stats():
    """Calculates total database storage footprint including WAL and SHM files."""
    total_bytes = 0
    file_sizes = {}
    for ext in ["", "-wal", "-shm"]:
        p = DB_PATH + ext
        if os.path.exists(p):
            try:
                sz = os.path.getsize(p)
                total_bytes += sz
                file_sizes[ext or ".db"] = sz
            except OSError:
                pass
    return {
        "total_bytes": total_bytes,
        "total_mb": round(total_bytes / (1024 * 1024), 2),
        "files": file_sizes
    }

def init_db():
    """Initialises SQLite schema and applies idempotent optimizations."""
    with get_db_connection() as conn:
        cur = conn.cursor()
        cur.execute("PRAGMA journal_mode=WAL;")
        cur.execute("PRAGMA synchronous=NORMAL;")
        
        cur.execute("""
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
        """)
        cur.execute("CREATE INDEX IF NOT EXISTS idx_snapshots_ts ON snapshots(timestamp);")
        
        cur.execute("""
        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            timestamp TEXT NOT NULL,
            event_type TEXT NOT NULL,
            summary TEXT NOT NULL,
            details TEXT
        );
        """)
        cur.execute("CREATE INDEX IF NOT EXISTS idx_events_ts ON events(timestamp);")
        conn.commit()

def recover_last_model():
    """Recovers the last known model identity from previous snapshots on daemon startup."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT ollama_loaded, ollama_model
                FROM snapshots
                WHERE ollama_model IS NOT NULL
                  AND ollama_model != ''
                  AND ollama_model != 'None'
                ORDER BY id DESC LIMIT 1
            """)
            row = cur.fetchone()
            if row and row[0] == 1 and row[1]:
                logger.info(f"Recovered last known model identity from database: {row[1]}")
                return str(row[1]).strip()
    except Exception as e:
        logger.warning(f"Could not recover last model from database: {e}")
    return None

def log_event(event_type, summary, details=""):
    """Logs an operational event with deduplication against recent identical entries."""
    try:
        with get_db_connection() as conn:
            cur = conn.cursor()
            cur.execute("""
                SELECT summary FROM events
                WHERE event_type = ?
                ORDER BY id DESC LIMIT 1
            """, (event_type,))
            last = cur.fetchone()
            if last and last[0] == summary:
                # Deduplicate identical consecutive event
                return
            ts = datetime.datetime.now(datetime.timezone.utc).isoformat()
            cur.execute(
                "INSERT INTO events (timestamp, event_type, summary, details) VALUES (?, ?, ?, ?)",
                (ts, event_type, summary, details)
            )
            conn.commit()
            logger.info(f"[EVENT] [{event_type}] {summary}")
    except Exception as e:
        logger.error(f"Error logging event {event_type}: {e}")

def purge_old_data():
    """Applies 30-day retention policy and manages WAL checkpointing safely."""
    try:
        with get_db_connection(timeout=20.0) as conn:
            cur = conn.cursor()
            cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(days=RETENTION_DAYS)).isoformat()
            
            cur.execute("DELETE FROM snapshots WHERE timestamp < ?", (cutoff,))
            deleted_snapshots = cur.rowcount
            cur.execute("DELETE FROM events WHERE timestamp < ?", (cutoff,))
            deleted_events = cur.rowcount
            conn.commit()
            
            # Checkpoint WAL to flush pages back to main database
            cur.execute("PRAGMA wal_checkpoint(PASSIVE);")
            
            # Check free pages before considering vacuum
            cur.execute("PRAGMA freelist_count;")
            free_pages = cur.fetchone()[0]
            cur.execute("PRAGMA page_size;")
            page_size = cur.fetchone()[0]
            reclaimable_mb = (free_pages * page_size) / (1024 * 1024)
            
            # Only VACUUM if substantial deleted space (>15 MB) can be reclaimed
            if reclaimable_mb > 15.0:
                logger.info(f"[Retention] Reclaiming {reclaimable_mb:.1f} MB via VACUUM...")
                cur.execute("VACUUM;")
                conn.commit()
                
            storage = get_storage_stats()
            if deleted_snapshots > 0 or deleted_events > 0:
                logger.info(f"[Retention] Purged {deleted_snapshots} snapshots, {deleted_events} events. Storage: {storage['total_mb']} MB")
    except Exception as e:
        logger.error(f"[Retention Error]: {e}")

# ==========================================
# DATA PARSING & VALIDATION HELPERS
# ==========================================
def parse_float(val):
    """Parses float values, returning None (SQL NULL) for missing, invalid, or non-finite numbers."""
    if val is None or val == "":
        return None
    try:
        f = float(val)
        if math.isnan(f) or math.isinf(f):
            return None
        return f
    except (ValueError, TypeError):
        return None

def parse_int(val):
    """Parses integer values, returning None (SQL NULL) for missing or invalid data."""
    if val is None or val == "":
        return None
    try:
        return int(val)
    except (ValueError, TypeError):
        return None

def parse_source_timestamp(raw_data):
    """Extracts valid ISO 8601 timestamp from source if available, or generates UTC timestamp."""
    now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
    raw_ts = raw_data.get("timestamp")
    if not raw_ts or not isinstance(raw_ts, str):
        return now_iso
    # If source already supplies full ISO format with date
    if "T" in raw_ts and len(raw_ts) >= 19:
        try:
            # Validate format parses as datetime
            datetime.datetime.fromisoformat(raw_ts)
            return raw_ts
        except Exception:
            pass
    # If source supplies HH:MM:SS, prefix today's UTC date to maintain chronological sorting
    if len(raw_ts) == 8 and raw_ts.count(":") == 2:
        try:
            today_utc = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d")
            combined = f"{today_utc}T{raw_ts}+00:00"
            datetime.datetime.fromisoformat(combined)
            return combined
        except Exception:
            pass
    return now_iso

# ==========================================
# TELEMETRY COLLECTION CYCLE
# ==========================================
def capture_cycle():
    global last_model_seen, last_burn_alert, is_initial_cycle
    start_mono = time.monotonic()
    
    with collector_lock:
        try:
            req = urllib.request.Request(
                WORKSTATION_URL,
                headers={"User-Agent": "MiniPC-Capture/1.1", "Accept": "application/json"}
            )
            with urllib.request.urlopen(req, timeout=HTTP_TIMEOUT_SEC) as resp:
                status_code = resp.getcode()
                if status_code != 200:
                    raise urllib.error.HTTPError(WORKSTATION_URL, status_code, f"HTTP {status_code}", resp.headers, None)
                raw_bytes = resp.read()
                data = json.loads(raw_bytes.decode("utf-8"))
            
            if not isinstance(data, dict):
                raise ValueError(f"Workstation response payload must be a JSON object, got {type(data).__name__}")
            
            ts = parse_source_timestamp(data)
            
            # Safe section extraction
            cpu = data.get("cpu") if isinstance(data.get("cpu"), dict) else {}
            ram = data.get("ram") if isinstance(data.get("ram"), dict) else {}
            gpu = data.get("gpu") if isinstance(data.get("gpu"), dict) else {}
            io = data.get("system_io") if isinstance(data.get("system_io"), dict) else {}
            ollama = data.get("ollama") if isinstance(data.get("ollama"), dict) else {}
            runtime = ollama.get("runtime") if isinstance(ollama.get("runtime"), dict) else {}
            tokens = data.get("llm_tokens") if isinstance(data.get("llm_tokens"), dict) else {}
            
            # Determine Ollama availability and model status
            ollama_available = bool(ollama and "loaded" in ollama)
            ollama_is_loaded = bool(ollama.get("loaded", False)) if ollama_available else False
            
            active_model_info = ollama.get("active_model")
            if isinstance(active_model_info, dict):
                active_model_name = active_model_info.get("name")
            elif isinstance(active_model_info, str) and active_model_info.strip() and active_model_info.strip().lower() != "none":
                active_model_name = active_model_info.strip()
            else:
                active_model_name = None
            
            # Normalize active model name
            if active_model_name:
                active_model_name = active_model_name.strip()
                if active_model_name.lower() in ("none", "null", ""):
                    active_model_name = None

            # Ollama loaded flag (1 only if genuinely loaded and named)
            ollama_loaded_val = 1 if (ollama_is_loaded and active_model_name is not None) else 0

            # Model event tracking
            if ollama_available:
                if is_initial_cycle:
                    # Daemon start: align state without false event
                    last_model_seen = active_model_name
                    is_initial_cycle = False
                else:
                    if active_model_name != last_model_seen:
                        if active_model_name is not None and last_model_seen is not None:
                            # Genuine model switch
                            details_str = json.dumps(active_model_info) if isinstance(active_model_info, dict) else ""
                            log_event("MODEL_SWITCH", f"Ollama model changed from {last_model_seen} to {active_model_name}", details_str)
                        elif active_model_name is not None and last_model_seen is None:
                            # Model loaded from idle
                            details_str = json.dumps(active_model_info) if isinstance(active_model_info, dict) else ""
                            log_event("MODEL_LOAD", f"Ollama model loaded: {active_model_name}", details_str)
                        elif active_model_name is None and last_model_seen is not None:
                            # Model unloaded to idle
                            log_event("MODEL_UNLOAD", f"Ollama model unloaded: {last_model_seen}", "Ollama idle/standby")
                        last_model_seen = active_model_name
            else:
                # Ollama is unavailable on workstation
                pass

            # Burn rate event tracking
            current_burn = parse_float(tokens.get("burn_rate_tokens_per_min"))
            burn_alert = bool(tokens.get("burn_alert", False))
            if burn_alert and not last_burn_alert:
                spend_val = tokens.get("spend_usd", 0)
                burn_val = round(current_burn, 1) if current_burn is not None else 0.0
                log_event("BURN_SPIKE", f"Token burn rate spike: {burn_val} tok/min", f"Spend: ${spend_val}")
            last_burn_alert = burn_alert

            # Insert validated snapshot
            with get_db_connection() as conn:
                cur = conn.cursor()
                cur.execute("""
                INSERT INTO snapshots (
                    timestamp, cpu_pct, cpu_temp, cpu_clock_mhz,
                    ram_pct, ram_used_gb, ddr4_bw_pct,
                    gpu_util_pct, gpu_vram_mb, gpu_temp,
                    io_total_mbs, io_queue_weight,
                    ollama_loaded, ollama_model, prompt_eval_speed, eval_speed, throughput,
                    spend_usd, total_tokens, fresh_tokens, cache_hit_pct, burn_rate
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, (
                    ts,
                    parse_float(cpu.get("total_pct")),
                    parse_float(cpu.get("temp_c")),
                    parse_int(cpu.get("clock_mhz")),
                    parse_float(ram.get("pct")),
                    parse_float(ram.get("used_gb")),
                    parse_float(ram.get("bw_pct") if "bw_pct" in ram else cpu.get("ddr4_bw_pct")),
                    parse_float(gpu.get("core_util_pct")),
                    parse_float(gpu.get("vram_used_mb")),
                    parse_float(gpu.get("temp_c")),
                    parse_float(io.get("total_mbs")),
                    parse_float(io.get("queue_weight")),
                    ollama_loaded_val,
                    active_model_name,
                    parse_float(runtime.get("prompt_eval_tok_per_sec")),
                    parse_float(runtime.get("eval_tok_per_sec")),
                    parse_float(runtime.get("throughput_tok_per_sec")),
                    parse_float(tokens.get("spend_usd")),
                    parse_int(tokens.get("total_tokens")),
                    parse_int(tokens.get("fresh_tokens")),
                    parse_float(tokens.get("cache_hit_pct")),
                    current_burn
                ))
                conn.commit()

            duration_ms = (time.monotonic() - start_mono) * 1000.0
            runtime_health["last_success_monotonic"] = time.monotonic()
            runtime_health["last_success_iso"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
            runtime_health["last_duration_ms"] = duration_ms
            runtime_health["last_error"] = None
            runtime_health["total_cycles"] += 1
            runtime_health["successful_cycles"] += 1

        except urllib.error.URLError as e:
            err_msg = f"Workstation network error: {e.reason if hasattr(e, 'reason') else e}"
            _record_cycle_error(err_msg, start_mono)
        except json.JSONDecodeError as e:
            err_msg = f"Malformed JSON from workstation: {e}"
            _record_cycle_error(err_msg, start_mono)
        except Exception as e:
            err_msg = f"Capture cycle error: {type(e).__name__}: {e}"
            _record_cycle_error(err_msg, start_mono)

def _record_cycle_error(err_msg, start_mono):
    duration_ms = (time.monotonic() - start_mono) * 1000.0
    runtime_health["last_duration_ms"] = duration_ms
    runtime_health["last_error"] = err_msg
    runtime_health["total_cycles"] += 1
    runtime_health["failed_cycles"] += 1
    logger.warning(f"[Collector Warning] {err_msg} ({duration_ms:.1f} ms)")

# ==========================================
# HISTORICAL API HANDLER
# ==========================================
class HistoryAPIHandler(BaseHTTPRequestHandler):
    
    def _is_ip_allowed(self):
        """Verifies client IP belongs to trusted private LAN / localhost."""
        client_ip = self.client_address[0]
        try:
            ip_obj = ipaddress.ip_address(client_ip)
            for net in ALLOWED_NETWORKS:
                if ip_obj in net:
                    return True
            return False
        except ValueError:
            return True

    def _send_json(self, status_code, data_dict):
        body = json.dumps(data_dict).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self):
        if not self._is_ip_allowed():
            self._send_json(403, {"error": "Forbidden: Client IP not allowed"})
            return

        path_clean = self.path.split("?")[0].rstrip("/")
        query_string = self.path.split("?")[1] if "?" in self.path else ""

        # ----------------------------------------------------
        # ENDPOINT 1: /history
        # ----------------------------------------------------
        if path_clean == "/history":
            range_arg = "24h"
            limit_arg = MAX_CHART_POINTS
            
            if query_string:
                for param in query_string.split("&"):
                    if param.startswith("range="):
                        val = param.split("=")[-1].strip().lower()
                        if val in ("1h", "24h", "7d", "30d"):
                            range_arg = val
                        else:
                            self._send_json(400, {"error": f"Invalid range parameter: '{val}'. Supported: 1h, 24h, 7d, 30d"})
                            return
                    elif param.startswith("limit="):
                        try:
                            limit_arg = max(10, min(1000, int(param.split("=")[-1])))
                        except ValueError:
                            pass

            hours = 24
            if range_arg == "1h": hours = 1
            elif range_arg == "24h": hours = 24
            elif range_arg == "7d": hours = 24 * 7
            elif range_arg == "30d": hours = 24 * 30

            cutoff = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(hours=hours)).isoformat()

            try:
                with get_db_connection(timeout=5.0) as conn:
                    cur = conn.cursor()
                    cur.execute("SELECT min(id), max(id), count(1) FROM snapshots WHERE timestamp >= ?", (cutoff,))
                    min_id, max_id, count_val = cur.fetchone()

                    if count_val is None or count_val == 0:
                        records = []
                    elif count_val <= limit_arg:
                        # Bounded query: return exact records
                        cur.execute("""
                            SELECT timestamp, cpu_pct, cpu_temp, ram_pct, gpu_util_pct, gpu_vram_mb,
                                   ollama_model, throughput, spend_usd, fresh_tokens, burn_rate
                            FROM snapshots
                            WHERE timestamp >= ?
                            ORDER BY timestamp ASC
                            LIMIT ?
                        """, (cutoff, limit_arg))
                        rows = cur.fetchall()
                        records = [
                            {
                                "ts": r[0], "cpu": r[1], "cpu_temp": r[2], "ram": r[3],
                                "gpu": r[4], "vram": r[5], "model": r[6], "throughput": r[7],
                                "spend": r[8], "fresh_tok": r[9], "burn_rate": r[10]
                            } for r in rows
                        ]
                    else:
                        # Efficient downsampling: index stride with strict limit
                        id_span = max_id - min_id
                        id_step = max(1, round(id_span / limit_arg))
                        cur.execute("""
                            SELECT timestamp, cpu_pct, cpu_temp, ram_pct, gpu_util_pct, gpu_vram_mb,
                                   ollama_model, throughput, spend_usd, fresh_tokens, burn_rate
                            FROM snapshots
                            WHERE timestamp >= ? AND (id - ?) % ? = 0
                            ORDER BY timestamp ASC
                            LIMIT ?
                        """, (cutoff, min_id, id_step, limit_arg))
                        rows = cur.fetchall()

                        # Fallback for large deletion gaps if stride returned too few points
                        if len(rows) < (limit_arg // 2) and count_val > limit_arg:
                            stride = max(1, count_val // limit_arg)
                            cur.execute("""
                                SELECT timestamp, cpu_pct, cpu_temp, ram_pct, gpu_util_pct, gpu_vram_mb,
                                       ollama_model, throughput, spend_usd, fresh_tokens, burn_rate
                                FROM (
                                    SELECT timestamp, cpu_pct, cpu_temp, ram_pct, gpu_util_pct, gpu_vram_mb,
                                           ollama_model, throughput, spend_usd, fresh_tokens, burn_rate,
                                           ROW_NUMBER() OVER (ORDER BY timestamp ASC) as rn
                                    FROM snapshots WHERE timestamp >= ?
                                ) WHERE (rn - 1) % ? = 0 ORDER BY timestamp ASC LIMIT ?
                            """, (cutoff, stride, limit_arg))
                            rows = cur.fetchall()

                        records = [
                            {
                                "ts": r[0], "cpu": r[1], "cpu_temp": r[2], "ram": r[3],
                                "gpu": r[4], "vram": r[5], "model": r[6], "throughput": r[7],
                                "spend": r[8], "fresh_tok": r[9], "burn_rate": r[10]
                            } for r in rows
                        ]

                self._send_json(200, {
                    "range": range_arg,
                    "count": len(records),
                    "data": records
                })
            except Exception as e:
                logger.error(f"API /history error: {e}")
                self._send_json(500, {"error": f"Internal database error: {e}"})
            return

        # ----------------------------------------------------
        # ENDPOINT 2: /events
        # ----------------------------------------------------
        elif path_clean == "/events":
            limit = 50
            if query_string:
                for param in query_string.split("&"):
                    if param.startswith("limit="):
                        try:
                            limit = max(1, min(200, int(param.split("=")[-1])))
                        except ValueError:
                            pass
            try:
                with get_db_connection(timeout=5.0) as conn:
                    cur = conn.cursor()
                    cur.execute(
                        "SELECT timestamp, event_type, summary, details FROM events ORDER BY id DESC LIMIT ?",
                        (limit,)
                    )
                    rows = cur.fetchall()
                events = [{"ts": r[0], "type": r[1], "summary": r[2], "details": r[3]} for r in rows]
                self._send_json(200, {"count": len(events), "events": events})
            except Exception as e:
                logger.error(f"API /events error: {e}")
                self._send_json(500, {"error": f"Internal database error: {e}"})
            return

        # ----------------------------------------------------
        # ENDPOINT 3: /health
        # ----------------------------------------------------
        elif path_clean == "/health":
            db_ok = False
            storage = get_storage_stats()
            try:
                with get_db_connection(timeout=3.0) as conn:
                    conn.execute("SELECT 1;").fetchone()
                    db_ok = True
            except Exception as e:
                logger.error(f"DB Connectivity check failed: {e}")

            # Health classification
            last_mono = runtime_health["last_success_monotonic"]
            sec_since_last = round(time.monotonic() - last_mono, 1) if last_mono is not None else None
            last_err = runtime_health["last_error"]
            
            # Determine overall status
            if not db_ok:
                overall_status = "error"
                collector_status = "error"
            elif not runtime_health["collector_running"]:
                overall_status = "stopped"
                collector_status = "stopped"
            elif sec_since_last is None:
                overall_status = "starting"
                collector_status = "starting"
            elif sec_since_last > (POLL_INTERVAL_SEC * 3.0):  # Stale after 3 missed intervals (90s)
                overall_status = "stale"
                collector_status = "stale"
            elif last_err is not None:
                overall_status = "degraded"
                collector_status = "degraded"
            else:
                overall_status = "healthy"
                collector_status = "running"

            health_payload = {
                # Backward-compatible fields
                "status": overall_status,
                "db_size_mb": storage["total_mb"],
                "retention_days": RETENTION_DAYS,
                # Enhanced diagnostics
                "collector_status": collector_status,
                "api_status": "healthy",
                "db_connectivity": db_ok,
                "db_file_bytes": storage["total_bytes"],
                "last_success_timestamp": runtime_health["last_success_iso"],
                "last_collection_duration_ms": round(runtime_health["last_duration_ms"], 2) if runtime_health["last_duration_ms"] is not None else None,
                "seconds_since_last_success": sec_since_last,
                "last_error": last_err,
                "total_cycles": runtime_health["total_cycles"],
                "successful_cycles": runtime_health["successful_cycles"],
                "failed_cycles": runtime_health["failed_cycles"]
            }
            self._send_json(200, health_payload)
            return

        # 404 for unknown endpoints
        self._send_json(404, {"error": "Not Found", "endpoints": ["/history", "/events", "/health"]})

    def log_message(self, format, *args):
        # Suppress routine request logging to prevent log pollution
        return

# ==========================================
# SERVER LIFECYCLE
# ==========================================
class ThreadedHistoricalServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

def run_api_server(server):
    try:
        logger.info(f"Historical Query API listening on http://{API_HOST}:{API_PORT}")
        server.serve_forever(poll_interval=0.5)
    except Exception as e:
        if not shutdown_event.is_set():
            logger.error(f"API Server encountered fatal error: {e}")

# ==========================================
# MAIN DAEMON ENTRYPOINT
# ==========================================
def handle_signal(sig, frame):
    sig_name = signal.Signals(sig).name
    logger.info(f"Received signal {sig_name}. Initiating graceful shutdown...")
    runtime_health["collector_running"] = False
    shutdown_event.set()

def main():
    global last_model_seen
    logger.info("Starting Mini PC Telemetry Capture Daemon (Optimised v1.1)...")
    
    # Register termination signals
    signal.signal(signal.SIGINT, handle_signal)
    signal.signal(signal.SIGTERM, handle_signal)

    # Initialise Database
    init_db()
    last_model_seen = recover_last_model()
    log_event("DAEMON_START", "Mini PC Telemetry Capture service initialized")
    purge_old_data()

    # Start Multi-Threaded Historical API Server
    try:
        api_server = ThreadedHistoricalServer((API_HOST, API_PORT), HistoryAPIHandler)
    except Exception as e:
        logger.error(f"Failed to bind API server to {API_HOST}:{API_PORT}: {e}")
        sys.exit(1)

    api_thread = threading.Thread(target=run_api_server, args=(api_server,), daemon=True, name="API-Server")
    api_thread.start()

    last_purge_mono = time.monotonic()
    next_poll_mono = time.monotonic()

    # Main collection loop with monotonic interval scheduling
    try:
        while not shutdown_event.is_set():
            # Check API thread health
            if not api_thread.is_alive() and not shutdown_event.is_set():
                logger.error("API server thread died unexpectedly! Re-spawning...")
                try:
                    api_server = ThreadedHistoricalServer((API_HOST, API_PORT), HistoryAPIHandler)
                    api_thread = threading.Thread(target=run_api_server, args=(api_server,), daemon=True, name="API-Server")
                    api_thread.start()
                except Exception as e:
                    logger.error(f"Failed to re-spawn API server: {e}")

            # Execute capture cycle
            capture_cycle()

            # Schedule next cycle using monotonic time to prevent cumulative drift
            next_poll_mono += POLL_INTERVAL_SEC
            now_mono = time.monotonic()
            
            # If a cycle severely overran the window, reset target to avoid burst polling
            if next_poll_mono < now_mono:
                next_poll_mono = now_mono + POLL_INTERVAL_SEC

            sleep_time = max(0.0, next_poll_mono - now_mono)
            
            # Daily retention purge check
            if (time.monotonic() - last_purge_mono) >= 86400:
                purge_old_data()
                last_purge_mono = time.monotonic()

            # Responsive wait interrupted immediately by shutdown signal
            shutdown_event.wait(timeout=sleep_time)

    except KeyboardInterrupt:
        logger.info("KeyboardInterrupt received in main loop.")
    finally:
        logger.info("Stopping Mini PC Telemetry Capture Daemon...")
        runtime_health["collector_running"] = False
        shutdown_event.set()
        try:
            api_server.shutdown()
            api_server.server_close()
            logger.info("API server shut down successfully.")
        except Exception as e:
            logger.warning(f"Error closing API server: {e}")
        logger.info("Daemon exited cleanly.")

if __name__ == "__main__":
    main()
