#!/usr/bin/env python3
"""
Mini PC Unified Telemetry & 3D Hub (:8085)
------------------------------------------
Single consolidated telemetry, storage, health-score, chat-save, and 3D UI
server running on the Debian Mini PC (192.168.137.50).
- Polls HP Z440 stateless exporter at 30s default cadence ("old method")
- Boosts to 5s ONLY when an active 3D UI SSE client is connected
- Collects local Mini PC CPU, temp, RAM, disk, and NIC Mbps directly
- Stores bounded history & chat/token events in SQLite WAL (hub_telemetry.db)
"""

import json
import math
import os
import signal
import sqlite3
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

WORKSTATION_EXPORTER_URL = os.environ.get(
    "WORKSTATION_EXPORTER_URL", "http://192.168.137.1:8110/api/sensors?hwinfo=1"
)
BASE_POLL_SEC = float(os.environ.get("BASE_POLL_SEC", "30.0"))
ACTIVE_UI_POLL_SEC = float(os.environ.get("ACTIVE_UI_POLL_SEC", "5.0"))
RETENTION_DAYS = int(os.environ.get("RETENTION_DAYS", "30"))
API_HOST = os.environ.get("TELEMETRY_API_HOST", "0.0.0.0")
API_PORT = int(os.environ.get("TELEMETRY_API_PORT", "8085"))

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "hub_telemetry.db")
HTML_PATH = os.path.join(BASE_DIR, "dashboard.html")
CONFIG_PATH = os.path.join(BASE_DIR, "hub_config.json")
CHAT_ARCHIVE_DIR = os.environ.get("CHAT_ARCHIVE_DIR", "/home/ghost_mini/gemini_collector/saved_chats")

DEFAULT_THRESHOLDS = {
    "ws_cpu_warn": 90.0,
    "ws_ram_warn": 90.0,
    "ws_commit_warn": 88.0,
    "ws_gpu_temp_crit": 82.0,
    "ws_vram_warn": 90.0,
    "mini_temp_warn": 80.0,
    "ws_cpu_temp_warn": 75.0,
    "ws_cpu_temp_crit": 85.0,
    "ws_cpu_power_warn": 130.0,
    "ws_cpu_power_crit": 140.0,
    "ws_gpu_power_warn": 28.0,
    "ws_fan_min_rpm": 250.0,
    "ws_ram_temp_warn": 70.0,
    "ws_ram_temp_crit": 85.0,
    "hysteresis_sec": 10.0,
}

_STOP = threading.Event()


@contextmanager
def get_db():
    conn = sqlite3.connect(DB_PATH, timeout=5.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    try:
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        conn.execute("PRAGMA busy_timeout=5000;")
        yield conn
    finally:
        conn.close()


def init_db():
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS telemetry_samples (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts REAL NOT NULL,
                ws_online INTEGER NOT NULL,
                ws_cpu_pct REAL,
                ws_ram_pct REAL,
                ws_gpu_temp REAL,
                ws_gpu_util REAL,
                ws_net_down REAL,
                ws_net_up REAL,
                mini_cpu_pct REAL,
                mini_temp_c REAL,
                mini_ram_pct REAL,
                health_score INTEGER,
                raw_json TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_samples_ts ON telemetry_samples(ts);

            CREATE TABLE IF NOT EXISTS saved_chats (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts REAL NOT NULL,
                source TEXT,
                title TEXT,
                file_path TEXT
            );

            CREATE TABLE IF NOT EXISTS alerts_history (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                ts REAL NOT NULL,
                rule_id TEXT NOT NULL,
                severity TEXT NOT NULL,
                state TEXT NOT NULL,
                title TEXT NOT NULL,
                details TEXT
            );
            CREATE INDEX IF NOT EXISTS idx_alerts_ts ON alerts_history(ts);
            """
        )
        conn.commit()


class MiniPCCollector:
    """Reads local Debian Mini PC stats directly from /proc and /sys."""

    def __init__(self):
        self._prev_cpu = None
        self._prev_net = self._read_net()
        self._prev_ts = time.monotonic()
        self._read_cpu_pct()  # prime baseline so first scheduled poll has a real delta

    def _read_cpu_pct(self):
        try:
            with open("/proc/stat", "r") as f:
                parts = [int(x) for x in f.readline().split()[1:8]]
            idle = parts[3] + parts[4]
            total = sum(parts)
            if self._prev_cpu is None:
                self._prev_cpu = (idle, total)
                return None
            d_idle = idle - self._prev_cpu[0]
            d_total = max(1, total - self._prev_cpu[1])
            self._prev_cpu = (idle, total)
            return round(100.0 * (1.0 - d_idle / d_total), 1)
        except Exception:
            return None

    def _read_temp(self):
        for p in (
            "/sys/class/thermal/thermal_zone0/temp",
            "/sys/class/thermal/thermal_zone1/temp",
        ):
            try:
                with open(p, "r") as f:
                    return round(int(f.read().strip()) / 1000.0, 1)
            except Exception:
                continue
        return None

    def _read_mem(self):
        try:
            info = {}
            with open("/proc/meminfo", "r") as f:
                for line in f:
                    k, v = line.split(":", 1)
                    info[k.strip()] = int(v.strip().split()[0])
            total = info.get("MemTotal", 1)
            avail = info.get("MemAvailable", 0)
            used_pct = round(100.0 * (total - avail) / max(1, total), 1)
            return {
                "total_gb": round(total / 1048576.0, 2),
                "used_gb": round((total - avail) / 1048576.0, 2),
                "used_pct": used_pct,
            }
        except Exception:
            return {"used_pct": None}

    def _read_disk(self):
        try:
            st = os.statvfs("/")
            total = st.f_blocks * st.f_frsize
            free = st.f_bavail * st.f_frsize
            used_pct = round(100.0 * (total - free) / max(1, total), 1)
            return {
                "total_gb": round(total / 1_073_741_824, 1),
                "free_gb": round(free / 1_073_741_824, 1),
                "used_pct": used_pct,
            }
        except Exception:
            return {"used_pct": None}

    def _read_net(self):
        stats = {}
        try:
            with open("/proc/net/dev", "r") as f:
                for line in f.readlines()[2:]:
                    if ":" not in line:
                        continue
                    iface, data = line.split(":", 1)
                    iface = iface.strip()
                    vals = [int(x) for x in data.split()]
                    if iface != "lo" and len(vals) >= 9:
                        stats[iface] = (vals[0], vals[8])
        except Exception:
            pass
        return stats

    def sample(self):
        now = time.monotonic()
        dt = max(0.05, now - self._prev_ts)
        cur_net = self._read_net()
        net_out = {}
        for iface, (rx, tx) in cur_net.items():
            if iface in self._prev_net:
                rx_d = max(0, rx - self._prev_net[iface][0])
                tx_d = max(0, tx - self._prev_net[iface][1])
                net_out[iface] = {
                    "down_mbps": round((rx_d * 8) / (dt * 1_000_000), 3),
                    "up_mbps": round((tx_d * 8) / (dt * 1_000_000), 3),
                }
        self._prev_net = cur_net
        self._prev_ts = now
        self_ram_mb = None
        try:
            with open("/proc/self/statm", "r") as f:
                pages = int(f.read().split()[1])
            self_ram_mb = round((pages * os.sysconf("SC_PAGE_SIZE")) / 1_048_576, 1)
        except Exception:
            pass
        return {
            "timestamp": time.time(),
            "cpu_pct": self._read_cpu_pct(),
            "cpu_temp_c": self._read_temp(),
            "memory": self._read_mem(),
            "storage": self._read_disk(),
            "network": net_out,
            "self_metrics": {"pid": os.getpid(), "ram_mb": self_ram_mb},
        }


class AlertIncidentEngine:
    """Stateful alert evaluator with 10s hysteresis recovery gate & incident correlation."""

    def __init__(self):
        self._lock = threading.Lock()
        self._config = self._load_config()
        self._states = {}  # rule_id -> {state, severity, title, first_ts, clear_ts}
        self._pending_counts = {}  # rule_id -> consecutive breach count
        self._rehydrated = False

    def _rehydrate_states(self):
        if self._rehydrated:
            return
        try:
            with get_db() as conn:
                rows = conn.execute(
                    """
                    SELECT rule_id, severity, state, title, ts
                    FROM alerts_history
                    WHERE id IN (SELECT MAX(id) FROM alerts_history GROUP BY rule_id)
                    """
                ).fetchall()
            with self._lock:
                for r in rows:
                    if r["state"] in ("ACTIVE", "RECOVERING"):
                        self._states[r["rule_id"]] = {
                            "rule_id": r["rule_id"],
                            "state": r["state"],
                            "severity": r["severity"],
                            "title": r["title"],
                            "first_ts": r["ts"],
                            "clear_ts": r["ts"] if r["state"] == "RECOVERING" else None,
                        }
                self._rehydrated = True
        except Exception:
            pass

    def _load_config(self):
        cfg = dict(DEFAULT_THRESHOLDS)
        try:
            if os.path.exists(CONFIG_PATH):
                with open(CONFIG_PATH, "r", encoding="utf-8") as f:
                    cfg.update(json.load(f))
        except Exception:
            pass
        return cfg

    def get_config(self):
        with self._lock:
            return dict(self._config)

    def update_config(self, updates: dict):
        with self._lock:
            for k, v in updates.items():
                if k in DEFAULT_THRESHOLDS:
                    self._config[k] = float(v)
            try:
                with open(CONFIG_PATH, "w", encoding="utf-8") as f:
                    json.dump(self._config, f, indent=2)
            except Exception:
                pass
            return dict(self._config)

    def _record_event(self, rule_id: str, severity: str, state: str, title: str, details: str = ""):
        try:
            with get_db() as conn:
                conn.execute(
                    "INSERT INTO alerts_history (ts, rule_id, severity, state, title, details) VALUES (?, ?, ?, ?, ?, ?)",
                    (time.time(), rule_id, severity, state, title, details),
                )
                conn.commit()
        except Exception:
            pass

    def evaluate(self, ws_online: bool, ws: dict, mini: dict):
        self._rehydrate_states()
        now = time.time()
        cfg = self.get_config()
        hyst = cfg.get("hysteresis_sec", 10.0)
        raw = {}

        if not ws_online:
            raw["ws_offline"] = ("warning", "Workstation exporter unreachable")
        elif ws:
            cpu_pct = (ws.get("cpu") or {}).get("usage_pct")
            mem = ws.get("memory") or {}
            ram_pct = mem.get("used_pct")
            commit_pct = mem.get("commit_pct")
            gpu = ws.get("gpu") or {}
            gpu_temp = gpu.get("temp_c")
            vram_pct = (
                (100.0 * gpu["vram_used_mb"] / gpu["vram_total_mb"])
                if (gpu.get("vram_used_mb") is not None and gpu.get("vram_total_mb"))
                else None
            )
            smb = (ws.get("reliability") or {}).get("smb") or {}
            if cpu_pct is not None and cpu_pct > cfg["ws_cpu_warn"]:
                raw["ws_cpu_high"] = ("warning", f"Workstation CPU {cpu_pct}% > {cfg['ws_cpu_warn']}%")
            if ram_pct is not None and ram_pct > cfg["ws_ram_warn"]:
                raw["ws_ram_high"] = ("warning", f"Workstation RAM {ram_pct}% > {cfg['ws_ram_warn']}%")
            if commit_pct is not None and commit_pct > cfg["ws_commit_warn"]:
                raw["ws_commit_high"] = ("warning", f"Windows Commit {commit_pct}% > {cfg['ws_commit_warn']}%")
            if gpu_temp is not None and gpu_temp > cfg["ws_gpu_temp_crit"]:
                raw["ws_gpu_hot"] = ("critical", f"GPU Temp {gpu_temp}°C > {cfg['ws_gpu_temp_crit']}°C")
            if vram_pct is not None and vram_pct > cfg["ws_vram_warn"]:
                raw["ws_vram_high"] = ("warning", f"GPU VRAM {round(vram_pct, 1)}% > {cfg['ws_vram_warn']}%")
            if smb.get("status") == "PORT_UP_UNMOUNTED":
                raw["smb_unmounted"] = ("warning", "SMB :445 responsive, but Z: share unmounted")
            elif smb.get("status") == "OFFLINE":
                raw["smb_offline"] = ("critical", "SMB :445 unreachable from Workstation")

            # Standard-compliance checks: CPU Temp/TjMax, Throttling, Power vs TDP, Fans, RAM
            hw = ws.get("hwinfo") or {}
            ext = hw.get("extracted") or {}
            temps = hw.get("temps") or {}
            fans = hw.get("fans") or {}
            powers = hw.get("powers") or {}
            throttles = hw.get("throttles") or {}
            rel = ws.get("reliability") or {}
            specs = ws.get("specs") or {}

            cpu_temp = ext.get("cpu_core_max_c") or temps.get("Core Max") or ext.get("cpu_ec_temp_c") or temps.get("CPU0 Temperature")
            if cpu_temp is not None:
                if cpu_temp >= cfg["ws_cpu_temp_crit"]:
                    raw["ws_cpu_temp_high"] = ("critical", f"CPU Core Temp {cpu_temp}°C >= {cfg['ws_cpu_temp_crit']}°C (TjMax {specs.get('cpu_tjmax_c', 100)}°C)")
                elif cpu_temp >= cfg["ws_cpu_temp_warn"]:
                    raw["ws_cpu_temp_high"] = ("warning", f"CPU Core Temp {cpu_temp}°C >= {cfg['ws_cpu_temp_warn']}°C")

            active_throttle = ext.get("cpu_thermal_throttling") or any(bool(v) for v in throttles.values())
            throttle_24h = rel.get("thermal_throttle_24h") or 0
            if active_throttle:
                raw["ws_cpu_throttle"] = ("critical", "CPU Thermal / Power Throttling ACTIVE")
            elif throttle_24h > 0:
                raw["ws_cpu_throttle"] = ("warning", f"CPU Throttle Events in last 24h: {throttle_24h}")

            cpu_pkg_w = ext.get("cpu_package_power_w") or next((v for k, v in powers.items() if "package" in k.lower()), None)
            if cpu_pkg_w is not None:
                if cpu_pkg_w > cfg["ws_cpu_power_crit"]:
                    raw["ws_cpu_power_high"] = ("critical", f"CPU Package Power {cpu_pkg_w}W > {cfg['ws_cpu_power_crit']}W TDP")
                elif cpu_pkg_w >= cfg["ws_cpu_power_warn"]:
                    raw["ws_cpu_power_high"] = ("warning", f"CPU Package Power {cpu_pkg_w}W >= {cfg['ws_cpu_power_warn']}W")

            gpu_w = gpu.get("power_w")
            if gpu_w is not None and gpu_w >= cfg["ws_gpu_power_warn"]:
                sev = "critical" if gpu_w > specs.get("gpu_tdp_w", 30.0) else "warning"
                raw["ws_gpu_power_high"] = (sev, f"GPU Power {gpu_w}W vs {specs.get('gpu_tdp_w', 30.0)}W TDP")

            low_fans = [(k, v) for k, v in fans.items() if isinstance(v, (int, float)) and v < cfg["ws_fan_min_rpm"]]
            if low_fans:
                fan_desc = ", ".join(f"{k}={int(v)} RPM" for k, v in low_fans)
                raw["ws_fan_fault"] = ("critical", f"Fan Speed Below Standard (<{int(cfg['ws_fan_min_rpm'])} RPM): {fan_desc}")

            ram_temps = {k: v for k, v in temps.items() if any(t in k.lower() for t in ("dimm", "dram", "mem")) and "gpu" not in k.lower()}
            if ram_temps:
                max_ram_t = max(ram_temps.values())
                if max_ram_t >= cfg["ws_ram_temp_crit"]:
                    raw["ws_ram_temp_high"] = ("critical", f"RAM Temp {max_ram_t}°C >= {cfg['ws_ram_temp_crit']}°C")
                elif max_ram_t >= cfg["ws_ram_temp_warn"]:
                    raw["ws_ram_temp_high"] = ("warning", f"RAM Temp {max_ram_t}°C >= {cfg['ws_ram_temp_warn']}°C")

            if specs.get("ram_configured_mts") and specs.get("ram_rated_mts") and specs["ram_configured_mts"] < specs["ram_rated_mts"]:
                raw["ws_ram_speed_degraded"] = ("warning", f"RAM Speed {specs['ram_configured_mts']} MT/s < {specs['ram_rated_mts']} MT/s rated")

        mini_temp = mini.get("cpu_temp_c")
        if mini_temp is not None and mini_temp > cfg["mini_temp_warn"]:
            raw["mini_temp_high"] = ("warning", f"Mini PC Temp {mini_temp}°C > {cfg['mini_temp_warn']}°C")

        active_alerts = []
        with self._lock:
            for rule_id in list(self._pending_counts.keys()):
                if rule_id not in raw:
                    self._pending_counts.pop(rule_id, None)

            for rule_id, (sev, title) in raw.items():
                cur = self._states.get(rule_id)
                if not cur or cur["state"] == "RESOLVED":
                    # 2-sample entry gate for transient ws_offline to avoid single-poll flap
                    if rule_id == "ws_offline":
                        cnt = self._pending_counts.get(rule_id, 0) + 1
                        self._pending_counts[rule_id] = cnt
                        if cnt < 2:
                            continue
                    self._pending_counts.pop(rule_id, None)
                    self._states[rule_id] = {"rule_id": rule_id, "state": "ACTIVE", "severity": sev, "title": title, "first_ts": now, "clear_ts": None}
                    self._record_event(rule_id, sev, "ACTIVE", title)
                else:
                    cur["state"] = "ACTIVE"
                    cur["severity"] = sev
                    cur["title"] = title
                    cur["clear_ts"] = None
                active_alerts.append({"id": rule_id, "severity": sev, "state": "ACTIVE", "title": title})

            for rule_id, cur in list(self._states.items()):
                if rule_id not in raw and cur["state"] in ("ACTIVE", "RECOVERING"):
                    if cur["state"] == "ACTIVE":
                        cur["state"] = "RECOVERING"
                        cur["clear_ts"] = now
                    elif (now - (cur["clear_ts"] or now)) >= hyst:
                        cur["state"] = "RESOLVED"
                        self._record_event(rule_id, cur["severity"], "RESOLVED", cur["title"], f"Recovered after {hyst}s stability gate")
                    if cur["state"] == "RECOVERING":
                        active_alerts.append({"id": rule_id, "severity": cur["severity"], "state": "RECOVERING", "title": cur["title"]})

        incidents = []
        active_ids = {a["id"] for a in active_alerts}
        if active_ids & {"smb_unmounted", "smb_offline", "ws_offline"}:
            incidents.append({
                "id": "INC-NET-MINIPC-01",
                "title": "Workstation <-> Mini PC Communication / SMB Incident",
                "severity": "warning",
                "root_cause": next((a["title"] for a in active_alerts if a["id"] in {"smb_unmounted", "smb_offline", "ws_offline"}), ""),
                "action": "Verify net use Z: \\\\192.168.137.50\\MediaStaging and exporter :8110",
            })
        if active_ids & {"ws_ram_high", "ws_commit_high"}:
            incidents.append({
                "id": "INC-MEM-PRESSURE-01",
                "title": "Workstation Memory / Commit Pressure",
                "severity": "warning",
                "root_cause": next((a["title"] for a in active_alerts if a["id"] in {"ws_commit_high", "ws_ram_high"}), ""),
                "action": "Inspect top processes or llama.cpp --cache-ram allocation",
            })
        if active_ids & {"ws_gpu_hot", "ws_vram_high"}:
            incidents.append({
                "id": "INC-GPU-HEALTH-01",
                "title": "Quadro P400 Thermal / VRAM Saturation",
                "severity": "critical" if "ws_gpu_hot" in active_ids else "warning",
                "root_cause": next((a["title"] for a in active_alerts if a["id"] in {"ws_gpu_hot", "ws_vram_high"}), ""),
                "action": "Check per-process VRAM attribution (DWM / Whisper / nomic-embed)",
            })

        return active_alerts, incidents

    def get_history(self, limit: int = 30):
        with get_db() as conn:
            rows = conn.execute(
                "SELECT id, ts, rule_id, severity, state, title, details FROM alerts_history ORDER BY ts DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return [dict(r) for r in rows]


class HubEngine:
    def __init__(self):
        self._lock = threading.Lock()
        self._mini = MiniPCCollector()
        self._alert_engine = AlertIncidentEngine()
        self._sse_clients = 0
        self._last_ws = None
        self._last_ws_ts = 0.0
        self._latest_status = None
        self._last_prune = 0.0

    def register_sse(self, delta: int):
        with self._lock:
            self._sse_clients = max(0, self._sse_clients + delta)
            return self._sse_clients

    def _fetch_workstation(self):
        try:
            req = urllib.request.Request(WORKSTATION_EXPORTER_URL)
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                self._last_ws = data
                self._last_ws_ts = time.time()
                return True, data
        except Exception:
            return False, None

    def _recent_reliability_penalty(self, window_sec: float = 3600.0) -> int:
        """Compute rolling-window monitoring penalty from recent ws_offline samples and alerts."""
        cutoff = time.time() - window_sec
        try:
            with get_db() as conn:
                row = conn.execute(
                    "SELECT COUNT(*) AS total, SUM(CASE WHEN ws_online = 0 THEN 1 ELSE 0 END) AS offline "
                    "FROM telemetry_samples WHERE ts >= ?",
                    (cutoff,),
                ).fetchone()
                total = (row["total"] or 0) if row else 0
                offline = (row["offline"] or 0) if row else 0
                ev_row = conn.execute(
                    "SELECT COUNT(*) AS cnt FROM alerts_history "
                    "WHERE ts >= ? AND rule_id = 'ws_offline' AND state = 'ACTIVE'",
                    (cutoff,),
                ).fetchone()
                offline_events = (ev_row["cnt"] or 0) if ev_row else 0
        except Exception:
            return 0
        offline_ratio = (offline / total) if total > 0 else 0.0
        return min(30, round(offline_ratio * 40) + offline_events * 5)

    def _compute_health(self, ws_online: bool, ws: dict, mini: dict, age: float = None):
        alerts, incidents = self._alert_engine.evaluate(ws_online, ws, mini)
        hw_rules = {
            "ws_cpu_high", "ws_ram_high", "ws_commit_high", "ws_gpu_hot", "ws_vram_high", "mini_temp_high",
            "ws_cpu_temp_high", "ws_cpu_throttle", "ws_cpu_power_high", "ws_gpu_power_high",
            "ws_fan_fault", "ws_ram_temp_high", "ws_ram_speed_degraded",
        }
        mon_rules = {"ws_offline", "smb_unmounted", "smb_offline"}
        score = 100
        hw_score = 100
        mon_score = 100
        for a in alerts:
            if a["state"] == "ACTIVE":
                pen = 20 if a["severity"] == "critical" else 10
            elif a["state"] == "RECOVERING":
                pen = 5
            else:
                pen = 0
            score -= pen
            if a["id"] in hw_rules:
                hw_score -= pen
            if a["id"] in mon_rules:
                mon_score -= pen
        if not ws_online:
            mon_score = min(mon_score, 70)
        elif age is not None and age > 60.0:
            score -= 10
            mon_score -= 15
        rolling_pen = self._recent_reliability_penalty()
        if rolling_pen > 0:
            mon_score -= rolling_pen
            score -= round(rolling_pen * 0.5)
        return max(0, score), max(0, hw_score), max(0, mon_score), alerts, incidents

    def poll_once(self):
        t0 = time.monotonic()
        ws_online, ws_fresh = self._fetch_workstation()
        poll_ms = round((time.monotonic() - t0) * 1000, 1)
        mini = self._mini.sample()
        age = round(time.time() - self._last_ws_ts, 1) if self._last_ws_ts else None
        score, hw_score, mon_score, alerts, incidents = self._compute_health(ws_online, ws_fresh, mini, age)

        payload = {
            "timestamp": time.time(),
            "mode": "minipc_consolidated",
            "poll_cadence_sec": ACTIVE_UI_POLL_SEC if self._sse_clients > 0 else BASE_POLL_SEC,
            "poll_latency_ms": poll_ms,
            "active_viewers": self._sse_clients,
            "workstation_online": ws_online,
            "workstation_stale": (not ws_online) and (self._last_ws is not None),
            "workstation_age_sec": age,
            "health_score": score,
            "hardware_health": hw_score,
            "monitoring_health": mon_score,
            "alerts": alerts,
            "incidents": incidents,
            "workstation": ws_fresh if ws_online else self._last_ws,
            "minipc": mini,
        }

        with self._lock:
            self._latest_status = payload

        self._store_sample(payload)
        return payload

    def _store_sample(self, p: dict):
        ws_online = bool(p.get("workstation_online"))
        ws = (p.get("workstation") or {}) if ws_online else {}
        mini = p.get("minipc") or {}
        if ws_online:
            net_ws = ws.get("network") or {}
            wifi = net_ws.get("Wi-Fi 6") or {}
            eth = net_ws.get("Ethernet") or {}
            down = round((wifi.get("down_mbps") or 0.0) + (eth.get("down_mbps") or 0.0), 3)
            up = round((wifi.get("up_mbps") or 0.0) + (eth.get("up_mbps") or 0.0), 3)
        else:
            down = None
            up = None

        with get_db() as conn:
            conn.execute(
                """
                INSERT INTO telemetry_samples (
                    ts, ws_online, ws_cpu_pct, ws_ram_pct, ws_gpu_temp, ws_gpu_util,
                    ws_net_down, ws_net_up, mini_cpu_pct, mini_temp_c, mini_ram_pct,
                    health_score, raw_json
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    p["timestamp"],
                    1 if ws_online else 0,
                    (ws.get("cpu") or {}).get("usage_pct") if ws_online else None,
                    (ws.get("memory") or {}).get("used_pct") if ws_online else None,
                    (ws.get("gpu") or {}).get("temp_c") if ws_online else None,
                    (ws.get("gpu") or {}).get("util_pct") if ws_online else None,
                    down,
                    up,
                    mini.get("cpu_pct"),
                    mini.get("cpu_temp_c"),
                    (mini.get("memory") or {}).get("used_pct"),
                    p["health_score"],
                    None,
                ),
            )
            now = time.time()
            if now - self._last_prune > 3600:
                cutoff = now - (RETENTION_DAYS * 86400)
                conn.execute("DELETE FROM telemetry_samples WHERE ts < ?", (cutoff,))
                self._last_prune = now
            conn.commit()

    def get_status(self):
        with self._lock:
            if self._latest_status is not None:
                return self._latest_status
        return self.poll_once()

    def get_history(self, minutes: int = 60, limit: int = 1500):
        cutoff = time.time() - (minutes * 60)
        with get_db() as conn:
            rows = conn.execute(
                """
                SELECT ts, ws_online, ws_cpu_pct, ws_ram_pct, ws_gpu_temp, ws_gpu_util,
                       ws_net_down, ws_net_up, mini_cpu_pct, mini_temp_c, mini_ram_pct, health_score
                FROM telemetry_samples
                WHERE ts >= ?
                ORDER BY ts DESC
                LIMIT ?
                """,
                (cutoff, max(10, min(limit, 1500))),
            ).fetchall()
        return [dict(r) for r in reversed(rows)]

    def get_saved_chats(self, limit: int = 10):
        with get_db() as conn:
            total = conn.execute("SELECT COUNT(*) FROM saved_chats").fetchone()[0]
            rows = conn.execute(
                "SELECT id, ts, source, title, file_path FROM saved_chats ORDER BY ts DESC LIMIT ?",
                (limit,),
            ).fetchall()
        return {"total": total, "recent": [dict(r) for r in rows]}

    def run_loop(self):
        while not _STOP.is_set():
            try:
                self.poll_once()
            except Exception:
                pass
            wait_s = ACTIVE_UI_POLL_SEC if self._sse_clients > 0 else BASE_POLL_SEC
            _STOP.wait(wait_s)


CORR_METRICS = [
    ("ws_cpu_pct", "WS CPU %"),
    ("ws_ram_pct", "WS RAM %"),
    ("ws_gpu_temp", "WS GPU °C"),
    ("ws_gpu_util", "WS GPU %"),
    ("ws_net_down", "WS Net Down"),
    ("ws_net_up", "WS Net Up"),
    ("mini_cpu_pct", "Mini CPU %"),
    ("mini_temp_c", "Mini Temp °C"),
    ("mini_ram_pct", "Mini RAM %"),
]


def _lag1_autocorr(seq):
    """Compute sample lag-1 autocorrelation clamped to (-0.999, 0.999)."""
    n = len(seq)
    if n < 3:
        return 0.0
    m = sum(seq) / n
    den = sum((v - m) ** 2 for v in seq)
    if den <= 1e-12:
        return 0.0
    num = sum((seq[i] - m) * (seq[i - 1] - m) for i in range(1, n))
    return max(-0.999, min(0.999, num / den))


def _betacf(a: float, b: float, x: float) -> float:
    """Continued fraction for regularized incomplete beta function I_x(a, b)."""
    max_iter = 200
    eps = 3e-7
    fpmin = 1e-30
    qab = a + b
    qap = a + 1.0
    qam = a - 1.0
    c = 1.0
    d = 1.0 - qab * x / qap
    if abs(d) < fpmin:
        d = fpmin
    d = 1.0 / d
    h = d
    for m in range(1, max_iter + 1):
        m2 = 2 * m
        aa = m * (b - m) * x / ((qam + m2) * (a + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        h *= d * c
        aa = -(a + m) * (qab + m) * x / ((a + m2) * (qap + m2))
        d = 1.0 + aa * d
        if abs(d) < fpmin:
            d = fpmin
        c = 1.0 + aa / c
        if abs(c) < fpmin:
            c = fpmin
        d = 1.0 / d
        delta = d * c
        h *= delta
        if abs(delta - 1.0) < eps:
            break
    return h


def _two_tailed_p(r: float, n_eff: float) -> float:
    """Compute two-tailed p-value for Pearson r under effective sample size n_eff."""
    if n_eff <= 2.0:
        return 1.0
    if abs(r) >= 1.0 - 1e-12:
        return 0.0
    df = n_eff - 2.0
    x = df / (df + (r * r * df) / (1.0 - r * r))
    a, b = df / 2.0, 0.5
    bt = math.exp(
        math.lgamma(a + b) - math.lgamma(a) - math.lgamma(b)
        + a * math.log(max(1e-30, x)) + b * math.log(max(1e-30, 1.0 - x))
    )
    if x < (a + 1.0) / (a + b + 2.0):
        return max(0.0, min(1.0, bt * _betacf(a, b, x) / a))
    return max(0.0, min(1.0, 1.0 - bt * _betacf(b, a, 1.0 - x) / b))


def _pearson(xs, ys):
    """Compute Pearson r, R^2, OLS slope/intercept, Bartlett N_eff, and p-value."""
    n = len(xs)
    if n < 15:
        return None
    mx = sum(xs) / n
    my = sum(ys) / n
    sxx = sum((x - mx) ** 2 for x in xs)
    syy = sum((y - my) ** 2 for y in ys)
    sxy = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
    if sxx <= 1e-12 or syy <= 1e-12:
        return None
    r = max(-1.0, min(1.0, sxy / math.sqrt(sxx * syy)))
    slope = sxy / sxx
    intercept = my - slope * mx
    r1x = _lag1_autocorr(xs)
    r1y = _lag1_autocorr(ys)
    prod = r1x * r1y
    n_eff = n * (1.0 - prod) / (1.0 + prod) if prod > -0.99 else float(n)
    n_eff = max(2.0, min(float(n), n_eff))
    p_val = _two_tailed_p(r, n_eff)
    return {
        "r": round(r, 3),
        "r2": round(r * r, 3),
        "slope": round(slope, 4),
        "intercept": round(intercept, 4),
        "n": n,
        "n_eff": round(n_eff, 1),
        "p_value": round(p_val, 4),
    }


def compute_analytics(samples, window_min: int = 60):
    """Compute summary stats, full correlation matrix, and notable cross-metric pairs."""
    summary = {}
    for key, label in CORR_METRICS:
        is_ws = key.startswith("ws_")
        vals = [
            float(s[key])
            for s in samples
            if s.get(key) is not None and (not is_ws or s.get("ws_online") == 1)
        ]
        if vals:
            summary[key] = {
                "label": label,
                "min": round(min(vals), 2),
                "avg": round(sum(vals) / len(vals), 2),
                "max": round(max(vals), 2),
                "last": round(vals[-1], 2),
                "n": len(vals),
            }
        else:
            summary[key] = {"label": label, "min": None, "avg": None, "max": None, "last": None, "n": 0}

    matrix = {}
    pairs = []
    keys = [k for k, _ in CORR_METRICS]
    labels = dict(CORR_METRICS)
    for i, kx in enumerate(keys):
        matrix[kx] = {}
        for j, ky in enumerate(keys):
            if i == j:
                matrix[kx][ky] = 1.0
                continue
            need_ws = kx.startswith("ws_") or ky.startswith("ws_")
            paired = [
                (float(s[kx]), float(s[ky]))
                for s in samples
                if s.get(kx) is not None
                and s.get(ky) is not None
                and (not need_ws or s.get("ws_online") == 1)
            ]
            res = _pearson([p[0] for p in paired], [p[1] for p in paired])
            matrix[kx][ky] = res["r"] if res else None
            if j > i and res is not None:
                ar = abs(res["r"])
                if res["n_eff"] < 15 or res["p_value"] >= 0.05:
                    strength = "Low-Sig (autocorr)" if ar >= 0.4 else "Negligible"
                else:
                    strength = (
                        "Strong" if ar >= 0.7 else
                        "Moderate" if ar >= 0.4 else
                        "Weak" if ar >= 0.2 else
                        "Negligible"
                    )
                direction = "positive" if res["r"] >= 0 else "negative"
                cross_host = (kx.startswith("ws_") and ky.startswith("mini_")) or (
                    kx.startswith("mini_") and ky.startswith("ws_")
                )
                pairs.append({
                    "x": kx,
                    "y": ky,
                    "x_label": labels[kx],
                    "y_label": labels[ky],
                    "cross_host": cross_host,
                    "strength": strength,
                    "direction": direction,
                    **res,
                })

    pairs.sort(key=lambda p: abs(p["r"]), reverse=True)
    ws_online_count = sum(1 for s in samples if s.get("ws_online") == 1)
    expected_samples = int(round((window_min * 60.0) / max(1.0, ACTIVE_UI_POLL_SEC)))
    expected_base_samples = int(round((window_min * 60.0) / max(1.0, BASE_POLL_SEC)))
    coverage_pct = round(min(100.0, (100.0 * len(samples)) / max(1, expected_samples)), 1)
    effective_sample_rate = round(len(samples) / max(1, window_min), 2)
    return {
        "sample_count": len(samples),
        "window_min": window_min,
        "data_quality": {
            "total_samples": len(samples),
            "ws_online_samples": ws_online_count,
            "expected_samples": expected_samples,
            "expected_base_samples": expected_base_samples,
            "coverage_pct": coverage_pct,
            "effective_sample_rate": effective_sample_rate,
            "min_corr_n": 15,
        },
        "metrics": [{"key": k, "label": l} for k, l in CORR_METRICS],
        "summary": summary,
        "matrix": matrix,
        "pairs": pairs,
    }


ENGINE = HubEngine()


class HubHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def _send_json(self, code: int, obj):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.end_headers()
        self.wfile.write(body)

    def _send_html(self, code: int, html: str):
        body = html.encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        path = parsed.path

        if path in ("/", "/dashboard"):
            if os.path.exists(HTML_PATH):
                with open(HTML_PATH, "r", encoding="utf-8") as f:
                    self._send_html(200, f.read())
            else:
                self._send_html(200, "<h1>Mini PC Unified Telemetry Hub</h1><p>dashboard.html pending</p>")
            return

        if path == "/health":
            st = ENGINE.get_status()
            self._send_json(200, {"status": "ok", "health_score": st["health_score"], "ws_online": st["workstation_online"]})
            return

        if path == "/api/status":
            self._send_json(200, ENGINE.get_status())
            return

        if path == "/history" or path == "/api/history":
            mins = int(qs.get("minutes", ["60"])[0])
            samples = ENGINE.get_history(minutes=mins)
            self._send_json(200, {"samples": samples, "analytics": compute_analytics(samples, window_min=mins)})
            return

        if path == "/api/correlations":
            mins = int(qs.get("minutes", ["60"])[0])
            samples = ENGINE.get_history(minutes=mins)
            self._send_json(200, compute_analytics(samples, window_min=mins))
            return

        if path == "/api/chats":
            self._send_json(200, ENGINE.get_saved_chats())
            return

        if path == "/api/alerts":
            st = ENGINE.get_status()
            self._send_json(200, {
                "active": st.get("alerts", []),
                "history": ENGINE._alert_engine.get_history(30),
            })
            return

        if path == "/api/operations":
            st = ENGINE.get_status()
            self._send_json(200, {
                "incidents": st.get("incidents", []),
                "alerts": st.get("alerts", []),
                "recovery_ledger": ENGINE._alert_engine.get_history(20),
            })
            return

        if path == "/api/config":
            self._send_json(200, ENGINE._alert_engine.get_config())
            return

        if path == "/api/stream":
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.send_header("Access-Control-Allow-Origin", "*")
            self.end_headers()
            ENGINE.register_sse(+1)
            try:
                while not _STOP.is_set():
                    payload = json.dumps(ENGINE.get_status())
                    self.wfile.write(f"data: {payload}\n\n".encode("utf-8"))
                    self.wfile.flush()
                    _STOP.wait(ACTIVE_UI_POLL_SEC)
            except Exception:
                pass
            finally:
                ENGINE.register_sse(-1)
            return

        self._send_json(404, {"error": "not_found"})

    def do_POST(self):
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/config":
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
                updated = ENGINE._alert_engine.update_config(data)
                self._send_json(200, {"status": "updated", "config": updated})
            except Exception as exc:
                self._send_json(400, {"error": str(exc)})
            return
        if parsed.path in ("/api/save_chat", "/save_chat"):
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            try:
                data = json.loads(raw.decode("utf-8"))
            except Exception:
                self._send_json(400, {"error": "invalid_json"})
                return
            os.makedirs(CHAT_ARCHIVE_DIR, exist_ok=True)
            title = str(data.get("title", "chat")).replace("/", "_")[:80]
            fname = f"{int(time.time())}_{title}.json"
            fpath = os.path.join(CHAT_ARCHIVE_DIR, fname)
            with open(fpath, "w", encoding="utf-8") as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            with get_db() as conn:
                conn.execute(
                    "INSERT INTO saved_chats (ts, source, title, file_path) VALUES (?, ?, ?, ?)",
                    (time.time(), data.get("source", "collector"), title, fpath),
                )
                conn.commit()
            self._send_json(200, {"status": "saved", "file": fpath})
            return

        self._send_json(404, {"error": "not_found"})


def main():
    init_db()
    signal.signal(signal.SIGTERM, lambda *_: _STOP.set())
    signal.signal(signal.SIGINT, lambda *_: _STOP.set())
    threading.Thread(target=ENGINE.run_loop, daemon=True).start()
    srv = ThreadingHTTPServer((API_HOST, API_PORT), HubHandler)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        _STOP.set()
        srv.server_close()


if __name__ == "__main__":
    main()
