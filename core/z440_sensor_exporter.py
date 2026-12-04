#!/usr/bin/env python3
"""
HP Z440 Stateless Pull-Only Sensor Exporter
------------------------------------------
Ultra-lightweight HTTP exporter for the Mini PC Unified Telemetry Hub.
- Zero 1 Hz background loops
- Zero local telemetry SQLite writes
- Cached deep diagnostics (PCIe/BAR1, PDH VRAM, Win32 Commit, WHEA/Throttling,
  llama.cpp /props+/slots+/metrics, Whisper, SMB Z:, Token Ledger, HWiNFO)
"""

import concurrent.futures
import ctypes
import json
import os
import re
import socket
import sqlite3
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import psutil

HWINFO_DIR = r"C:\Users\user\AppData\Local\Z440_Monitor"
TOKEN_DB_PATH = r"C:\Users\user\AppData\Local\MiniPC_Gateway\token_consumption.db"
MODEL_PEAKS_PATH = r"c:\Users\user\Documents\My Workspace\Telemmetry Hub Upgrades\config\model_peaks.json"
if os.path.isdir(HWINFO_DIR) and HWINFO_DIR not in sys.path:
    sys.path.insert(0, HWINFO_DIR)

try:
    from hwinfo_reader import HWiNFOReader
except Exception:
    HWiNFOReader = None

HOST = os.environ.get("EXPORTER_HOST", "0.0.0.0")
PORT = int(os.environ.get("EXPORTER_PORT", "8110"))
ALLOWED_CLIENTS = {
    ip.strip()
    for ip in os.environ.get("EXPORTER_ALLOWED_IPS", "127.0.0.1,::1,192.168.137.1,192.168.137.50").split(",")
    if ip.strip()
}
CORS_ORIGIN = os.environ.get("EXPORTER_CORS_ORIGIN", "http://192.168.137.50:8085")
NVIDIA_CACHE_TTL = 30.0
VRAM_PROC_CACHE_TTL = 60.0
TOKEN_CACHE_TTL = 60.0
RELIABILITY_CACHE_TTL = 300.0
TOP_PROC_CACHE_TTL = 5.0

AI_PORT_SPECS = [
    ("llama_chat", "127.0.0.1", 8089),
    ("llama_embed", "127.0.0.1", 8087),
    ("whisper_stt", "127.0.0.1", 8095),
    ("inference_api", "127.0.0.1", 8099),
    ("ollama", "127.0.0.1", 11434),
    ("memory_mcp", "127.0.0.1", 8001),
    ("system_mcp", "127.0.0.1", 8002),
    ("media_harvester", "127.0.0.1", 8120),
    ("comfyui", "127.0.0.1", 8188),
]


class PERFORMANCE_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("cb", ctypes.c_ulong),
        ("CommitTotal", ctypes.c_size_t),
        ("CommitLimit", ctypes.c_size_t),
        ("CommitPeak", ctypes.c_size_t),
        ("PhysicalTotal", ctypes.c_size_t),
        ("PhysicalAvailable", ctypes.c_size_t),
        ("SystemCache", ctypes.c_size_t),
        ("KernelTotal", ctypes.c_size_t),
        ("KernelPaged", ctypes.c_size_t),
        ("KernelNonpaged", ctypes.c_size_t),
        ("PageSize", ctypes.c_size_t),
        ("HandleCount", ctypes.c_ulong),
        ("ProcessCount", ctypes.c_ulong),
        ("ThreadCount", ctypes.c_ulong),
    ]


def _read_win32_commit():
    try:
        pi = PERFORMANCE_INFORMATION()
        pi.cb = ctypes.sizeof(pi)
        if ctypes.windll.psapi.GetPerformanceInfo(ctypes.byref(pi), pi.cb):
            ps = pi.PageSize
            commit_total_gb = round((pi.CommitTotal * ps) / 1_073_741_824, 2)
            commit_limit_gb = round((pi.CommitLimit * ps) / 1_073_741_824, 2)
            commit_pct = round(100.0 * pi.CommitTotal / max(1, pi.CommitLimit), 1)
            return {
                "commit_total_gb": commit_total_gb,
                "commit_limit_gb": commit_limit_gb,
                "commit_peak_gb": round((pi.CommitPeak * ps) / 1_073_741_824, 2),
                "commit_pct": commit_pct,
                "system_cache_gb": round((pi.SystemCache * ps) / 1_073_741_824, 2),
                "kernel_gb": round((pi.KernelTotal * ps) / 1_073_741_824, 2),
                "handle_count": pi.HandleCount,
                "process_count": pi.ProcessCount,
                "thread_count": pi.ThreadCount,
            }
    except Exception:
        pass
    return {}


def _http_get_json(url: str, timeout: float = 0.5):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            if r.status == 200:
                return json.loads(r.read().decode("utf-8", errors="ignore"))
    except Exception:
        pass
    return None


def _http_get_text(url: str, timeout: float = 0.5):
    try:
        with urllib.request.urlopen(url, timeout=timeout) as r:
            if r.status == 200:
                return r.read().decode("utf-8", errors="ignore")
    except Exception:
        pass
    return None


def _infer_quant(name: str):
    if not name:
        return None
    m = re.search(r"(Q\d+_[A-Z0-9_]+|IQ\d+_[A-Z0-9_]+|F16|F32|BF16)", name, re.I)
    return m.group(1).upper() if m else None


class SensorCollector:
    """Stateless on-demand collector with delta tracking and non-blocking background caches."""

    def __init__(self, start_bg: bool = True):
        self._lock = threading.Lock()
        self._cpu_lock = threading.Lock()
        self._proc = psutil.Process(os.getpid())
        self._proc.cpu_percent(interval=None)
        psutil.cpu_percent(interval=None, percpu=True)
        self._cpu_per_core = []
        self._cpu_total = None
        self._cpu_ts = 0.0

        self._prev_net = psutil.net_io_counters(pernic=True)
        self._prev_disk = psutil.disk_io_counters()
        self._prev_ts = time.monotonic()

        self._gpu_cache = {"available": False}
        self._gpu_cache_ts = 0.0
        self._vram_proc_cache = []
        self._vram_proc_ts = 0.0
        self._token_cache = {}
        self._token_ts = 0.0
        self._reliability_cache = {}
        self._reliability_ts = 0.0
        self._top_procs_cache = []
        self._top_procs_ts = 0.0
        self._collector_stats = {}
        self._peaks_cache = self._load_model_peaks()
        self._hwinfo = HWiNFOReader() if HWiNFOReader else None
        self._hw_specs_cache = self._read_hw_specs()

        if start_bg:
            threading.Thread(target=self._cpu_sampler_loop, daemon=True).start()
            threading.Thread(target=self._bg_refresh_loop, daemon=True).start()

    def _record_stat(self, name: str, dt_ms: float, ok: bool):
        st = self._collector_stats.get(name, {"errors": 0})
        st["last_duration_ms"] = round(dt_ms, 2)
        if ok:
            st["last_success_ts"] = time.time()
        else:
            st["errors"] = st.get("errors", 0) + 1
        self._collector_stats[name] = st

    def _cpu_sampler_loop(self):
        while True:
            try:
                per_core = psutil.cpu_percent(interval=1.0, percpu=True)
                total = round(sum(per_core) / max(1, len(per_core)), 1)
                with self._cpu_lock:
                    self._cpu_per_core = per_core
                    self._cpu_total = total
                    self._cpu_ts = time.time()
                self._record_stat("cpu_1s", 1000.0, True)
            except Exception:
                self._record_stat("cpu_1s", 0.0, False)
                time.sleep(1.0)

    def _bg_refresh_loop(self):
        while True:
            now = time.monotonic()
            for name, ts_attr, ttl, fn in (
                ("gpu", "_gpu_cache_ts", NVIDIA_CACHE_TTL, self._read_gpu),
                ("vram_procs", "_vram_proc_ts", VRAM_PROC_CACHE_TTL, self._read_vram_per_process),
                ("top_processes", "_top_procs_ts", TOP_PROC_CACHE_TTL, self._read_top_processes),
                ("tokens", "_token_ts", TOKEN_CACHE_TTL, self._read_token_ledger),
                ("reliability", "_reliability_ts", RELIABILITY_CACHE_TTL, self._read_reliability),
            ):
                last_ts = getattr(self, ts_attr)
                if last_ts == 0.0 or (now - last_ts) >= ttl:
                    t0 = time.perf_counter()
                    ok = True
                    try:
                        fn()
                    except Exception:
                        ok = False
                    self._record_stat(name, (time.perf_counter() - t0) * 1000.0, ok)
            time.sleep(1.0)

    def _load_model_peaks(self):
        try:
            if os.path.exists(MODEL_PEAKS_PATH):
                with open(MODEL_PEAKS_PATH, "r", encoding="utf-8") as f:
                    return json.load(f)
        except Exception:
            pass
        return {}

    def _read_hw_specs(self):
        """Query static WMI hardware geometry and combine with manufacturer standards."""
        specs = {
            "cpu_model": "Intel Xeon E5-1650 v4",
            "cpu_tdp_w": 140.0,
            "cpu_base_mhz": 3600.0,
            "cpu_turbo_mhz": 4000.0,
            "cpu_tjmax_c": 100.0,
            "cpu_tcase_max_c": 80.0,
            "cpu_vcore_min_v": 0.65,
            "cpu_vcore_max_v": 1.35,
            "gpu_tdp_w": 30.0,
            "gpu_max_temp_c": 83.0,
            "ram_rated_mts": 2133,
            "ram_configured_mts": 2133,
            "ram_channels": 4,
            "ram_dimm_count": 4,
            "ram_peak_gbps": 68.27,
            "ram_std_voltage_v": 1.20,
            "ram_est_tdp_w": 12.0,
            "ram_max_temp_c": 85.0,
            "psu_rated_w": 700.0,
            "system_nominal_max_w": 215.0,
        }
        ps_cmd = (
            "$p=Get-CimInstance Win32_Processor -ErrorAction SilentlyContinue | Select-Object -First 1 Name,MaxClockSpeed; "
            "$m=@(Get-CimInstance Win32_PhysicalMemory -ErrorAction SilentlyContinue | Select-Object Speed,ConfiguredClockSpeed,Capacity,Manufacturer,PartNumber); "
            "[PSCustomObject]@{cpu=$p;dimms=$m} | ConvertTo-Json -Compress"
        )
        try:
            res = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                capture_output=True,
                text=True,
                timeout=5.0,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if res.returncode == 0 and res.stdout.strip():
                d = json.loads(res.stdout.strip())
                cpu = d.get("cpu") or {}
                if cpu.get("Name"):
                    specs["cpu_model"] = str(cpu["Name"]).strip()
                if cpu.get("MaxClockSpeed"):
                    specs["cpu_base_mhz"] = float(cpu["MaxClockSpeed"])
                dimms = d.get("dimms") or []
                if isinstance(dimms, dict):
                    dimms = [dimms]
                if dimms:
                    specs["ram_dimm_count"] = len(dimms)
                    speeds = [int(x["Speed"]) for x in dimms if x.get("Speed")]
                    cfg_speeds = [int(x["ConfiguredClockSpeed"]) for x in dimms if x.get("ConfiguredClockSpeed")]
                    if speeds:
                        specs["ram_rated_mts"] = min(speeds)
                    if cfg_speeds:
                        specs["ram_configured_mts"] = min(cfg_speeds)
                    # Theoretical quad-channel peak: MT/s * 8 bytes/channel * channels / 1000
                    channels = min(4, len(dimms)) if len(dimms) >= 4 else len(dimms)
                    specs["ram_channels"] = channels
                    specs["ram_peak_gbps"] = round((specs["ram_configured_mts"] * 8 * channels) / 1000.0, 2)
                    specs["ram_est_tdp_w"] = round(len(dimms) * 3.0, 1)
        except Exception:
            pass
        return specs

    def _read_gpu(self):
        now = time.monotonic()
        if (now - self._gpu_cache_ts) < NVIDIA_CACHE_TTL and self._gpu_cache_ts > 0:
            return self._gpu_cache
        cmd = [
            "nvidia-smi",
            "--query-gpu=name,temperature.gpu,utilization.gpu,memory.used,memory.total,power.draw,fan.speed,pcie.link.gen.current,pcie.link.gen.max,pcie.link.width.current,pcie.link.width.max,pstate,clocks.current.graphics,clocks.current.memory",
            "--format=csv,noheader,nounits",
        ]
        try:
            res = subprocess.run(
                cmd,
                capture_output=True,
                text=True,
                timeout=3.0,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if res.returncode == 0 and res.stdout.strip():
                parts = [p.strip() for p in res.stdout.strip().splitlines()[0].split(",")]
                def _f(idx):
                    try:
                        return float(parts[idx]) if idx < len(parts) and parts[idx] not in ("", "N/A", "[N/A]") else None
                    except Exception:
                        return None
                def _s(idx):
                    return parts[idx] if idx < len(parts) and parts[idx] not in ("", "N/A", "[N/A]") else None

                gen_cur = _f(7)
                gen_max = _f(8)
                aspm = "Active Load" if (gen_cur and gen_max and gen_cur >= gen_max) else "Idle ASPM"

                bar1_used, bar1_total = None, None
                try:
                    qres = subprocess.run(
                        ["nvidia-smi", "-q", "-d", "MEMORY"],
                        capture_output=True,
                        text=True,
                        timeout=2.5,
                        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
                    )
                    if qres.returncode == 0:
                        in_bar1 = False
                        for line in qres.stdout.splitlines():
                            if "BAR1 Memory Usage" in line:
                                in_bar1 = True
                            elif in_bar1 and "Total" in line:
                                m = re.search(r"(\d+)\s*MiB", line)
                                if m: bar1_total = float(m.group(1))
                            elif in_bar1 and "Used" in line:
                                m = re.search(r"(\d+)\s*MiB", line)
                                if m: bar1_used = float(m.group(1))
                            elif in_bar1 and "Free" in line:
                                in_bar1 = False
                except Exception:
                    pass

                self._gpu_cache = {
                    "available": True,
                    "name": parts[0],
                    "temp_c": _f(1),
                    "util_pct": _f(2),
                    "vram_used_mb": _f(3),
                    "vram_total_mb": _f(4),
                    "power_w": _f(5),
                    "fan_pct": _f(6),
                    "pcie_gen": gen_cur,
                    "pcie_gen_max": gen_max,
                    "pcie_width": _f(9),
                    "pcie_width_max": _f(10),
                    "pstate": _s(11),
                    "clock_gfx_mhz": _f(12),
                    "clock_mem_mhz": _f(13),
                    "pcie_aspm": aspm,
                    "bar1_used_mb": bar1_used,
                    "bar1_total_mb": bar1_total,
                }
            else:
                self._gpu_cache = {"available": False}
        except Exception as exc:
            self._gpu_cache = {"available": False, "error": str(exc)}
        self._gpu_cache_ts = now
        return self._gpu_cache

    def _read_vram_per_process(self):
        now = time.monotonic()
        if (now - self._vram_proc_ts) < VRAM_PROC_CACHE_TTL and self._vram_proc_ts > 0:
            return self._vram_proc_cache
        ps_cmd = (
            "Get-Counter '\\GPU Process Memory(*)\\Dedicated Usage' -ErrorAction SilentlyContinue | "
            "Select-Object -ExpandProperty CounterSamples | "
            "Where-Object {$_.CookedValue -gt 1048576} | "
            "ForEach-Object { $m=[regex]::Match($_.InstanceName,'pid_(\\d+)'); "
            "if($m.Success){ [PSCustomObject]@{pid=[int]$m.Groups[1].Value; mb=[math]::Round($_.CookedValue/1048576,1)} } } | "
            "Group-Object pid | ForEach-Object { [PSCustomObject]@{pid=[int]$_.Name; mb=[math]::Round(($_.Group|Measure-Object mb -Sum).Sum,1)} } | "
            "Sort-Object mb -Descending | Select-Object -First 8 | ConvertTo-Json -Compress"
        )
        out = []
        try:
            res = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                capture_output=True,
                text=True,
                timeout=4.0,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if res.returncode == 0 and res.stdout.strip():
                raw = json.loads(res.stdout.strip())
                if isinstance(raw, dict):
                    raw = [raw]
                for item in raw:
                    pid = item.get("pid")
                    name = f"pid:{pid}"
                    try:
                        name = psutil.Process(pid).name()
                    except Exception:
                        pass
                    out.append({"pid": pid, "name": name, "vram_mb": item.get("mb", 0)})
        except Exception:
            pass
        self._vram_proc_cache = out
        self._vram_proc_ts = now
        return self._vram_proc_cache

    def _read_reliability(self):
        now = time.monotonic()
        if (now - self._reliability_ts) < RELIABILITY_CACHE_TTL and self._reliability_ts > 0:
            return self._reliability_cache

        smb_port_up = False
        smb_latency_ms = None
        t0 = time.monotonic()
        try:
            with socket.create_connection(("192.168.137.50", 445), timeout=0.4):
                smb_port_up = True
                smb_latency_ms = round((time.monotonic() - t0) * 1000, 2)
        except Exception:
            pass
        smb_mounted = os.path.exists("Z:\\")

        whea_24h, whea_uncorr, throttle_24h, mem_compress_mb, hard_faults = None, None, None, None, None
        ps_cmd = (
            "$w24=(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-WHEA-Logger';StartTime=(Get-Date).AddHours(-24)} -ErrorAction SilentlyContinue | Measure-Object).Count; "
            "$wu=(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-WHEA-Logger';Id=2;StartTime=(Get-Date).AddDays(-7)} -ErrorAction SilentlyContinue | Measure-Object).Count; "
            "$th=(Get-WinEvent -FilterHashtable @{LogName='System';ProviderName='Microsoft-Windows-Kernel-Processor-Power';Id=37;StartTime=(Get-Date).AddHours(-24)} -ErrorAction SilentlyContinue | Measure-Object).Count; "
            "$mc=(Get-Counter '\\Memory\\System Code Total Bytes','\\Memory\\Pages/sec' -ErrorAction SilentlyContinue); "
            "$pg=0; if($mc){ $s=$mc.CounterSamples | Where-Object {$_.Path -like '*Pages/sec*'}; if($s){$pg=[math]::Round($s.CookedValue,1)} }; "
            "$comp=(Get-Process -Name 'Memory Compression' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty WorkingSet64); "
            "[PSCustomObject]@{whea_24h=$w24;whea_uncorr=$wu;throttle_24h=$th;pages_sec=$pg;comp_mb=[math]::Round(($comp/1MB),1)} | ConvertTo-Json -Compress"
        )
        try:
            res = subprocess.run(
                ["powershell", "-NoProfile", "-Command", ps_cmd],
                capture_output=True,
                text=True,
                timeout=6.0,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if res.returncode == 0 and res.stdout.strip():
                d = json.loads(res.stdout.strip())
                whea_24h = d.get("whea_24h")
                whea_uncorr = d.get("whea_uncorr")
                throttle_24h = d.get("throttle_24h")
                hard_faults = d.get("pages_sec")
                mem_compress_mb = d.get("comp_mb")
        except Exception:
            pass

        self._reliability_cache = {
            "smb": {
                "drive": "Z:",
                "unc": r"\\192.168.137.50\MediaStaging",
                "port_445_up": smb_port_up,
                "port_445_ms": smb_latency_ms,
                "share_mounted": smb_mounted,
                "status": "HEALTHY" if (smb_port_up and smb_mounted) else ("PORT_UP_UNMOUNTED" if smb_port_up else "OFFLINE"),
            },
            "ecc_dimms": "4x 8GB Hynix DDR4-2133 Registered ECC (Quad-Channel)",
            "whea_corrected_24h": whea_24h,
            "whea_uncorrected_7d": whea_uncorr,
            "thermal_throttle_24h": throttle_24h,
            "pages_per_sec": hard_faults,
            "mem_compression_mb": mem_compress_mb,
            "tjmax_c": 100.0,
        }
        self._reliability_ts = now
        return self._reliability_cache

    def _read_token_ledger(self):
        now = time.monotonic()
        if (now - self._token_ts) < TOKEN_CACHE_TTL and self._token_ts > 0:
            return self._token_cache
        summary = {"available": False}
        if os.path.exists(TOKEN_DB_PATH):
            try:
                conn = sqlite3.connect(f"file:{TOKEN_DB_PATH}?mode=ro", uri=True, timeout=2.0)
                conn.row_factory = sqlite3.Row
                cols = [r[1] for r in conn.execute("PRAGMA table_info(turns)").fetchall()]
                row = conn.execute("SELECT COUNT(*) AS n FROM turns").fetchone()
                total_turns = row["n"] if row else 0
                in_tok, out_tok, cache_tok, cost_usd = 0, 0, 0, 0.0
                if "input_tokens" in cols and "output_tokens" in cols:
                    agg = conn.execute(
                        f"SELECT COALESCE(SUM(input_tokens),0) AS inp, COALESCE(SUM(output_tokens),0) AS outp"
                        f"{', COALESCE(SUM(cache_read_tokens),0) AS cr' if 'cache_read_tokens' in cols else ', 0 AS cr'}"
                        f"{', COALESCE(SUM(cost_usd),0) AS cu' if 'cost_usd' in cols else ', 0.0 AS cu'}"
                        " FROM turns"
                    ).fetchone()
                    in_tok = int(agg["inp"] or 0)
                    out_tok = int(agg["outp"] or 0)
                    cache_tok = int(agg["cr"] or 0)
                    cost_usd = round(float(agg["cu"] or 0.0), 2)
                top_models = []
                if "model" in cols:
                    for mr in conn.execute(
                        "SELECT model, COUNT(*) AS cnt, COALESCE(SUM(input_tokens+output_tokens),0) AS tok FROM turns GROUP BY model ORDER BY tok DESC LIMIT 5"
                    ).fetchall():
                        top_models.append({"model": mr["model"] or "unknown", "turns": mr["cnt"], "tokens": int(mr["tok"] or 0)})
                files_row = conn.execute("SELECT COUNT(*) AS n FROM file_offsets").fetchone()
                conn.close()
                total_all = in_tok + out_tok + cache_tok
                cache_pct = round(100.0 * cache_tok / max(1, in_tok + cache_tok), 1)
                summary = {
                    "available": True,
                    "turns": total_turns,
                    "tracked_files": files_row["n"] if files_row else 0,
                    "input_tokens": in_tok,
                    "output_tokens": out_tok,
                    "cache_read_tokens": cache_tok,
                    "total_tokens": total_all,
                    "cache_hit_pct": cache_pct,
                    "cost_usd": cost_usd,
                    "top_models": top_models,
                    "benchmark_peaks_count": len(self._peaks_cache) if isinstance(self._peaks_cache, dict) else 0,
                }
            except Exception as exc:
                summary = {"available": False, "error": str(exc)}
        self._token_cache = summary
        self._token_ts = now
        return self._token_cache

    def _probe_ports(self):
        def _check(spec):
            name, host, port = spec
            up = False
            t0 = time.monotonic()
            lat = None
            try:
                with socket.create_connection((host, port), timeout=0.2):
                    up = True
                    lat = round((time.monotonic() - t0) * 1000, 1)
            except Exception:
                up = False
            return name, {"host": host, "port": port, "up": up, "latency_ms": lat}

        with concurrent.futures.ThreadPoolExecutor(max_workers=len(AI_PORT_SPECS)) as pool:
            return dict(pool.map(_check, AI_PORT_SPECS))

    def _probe_llama_metrics(self, is_up: bool, embed_up: bool):
        if not is_up:
            return {"online": False, "embed_online": embed_up}
        out = {"online": True, "embed_online": embed_up}
        props = _http_get_json("http://127.0.0.1:8089/props", timeout=0.4)
        if props:
            dgs = props.get("default_generation_settings") or {}
            params = dgs.get("params") or {}
            model_path = props.get("model_path") or dgs.get("model") or ""
            model_name = os.path.basename(model_path) if model_path else None
            out["model"] = model_name
            out["quantization"] = _infer_quant(model_name)
            out["n_ctx"] = dgs.get("n_ctx")
            out["sampling"] = {
                "temperature": params.get("temperature"),
                "top_p": params.get("top_p"),
                "top_k": params.get("top_k"),
                "min_p": params.get("min_p"),
                "repeat_penalty": params.get("repeat_penalty"),
            }
        slots = _http_get_json("http://127.0.0.1:8089/slots", timeout=0.4)
        if isinstance(slots, list):
            out["slots_total"] = len(slots)
            out["slots_active"] = sum(1 for s in slots if s.get("is_processing") or s.get("state") == 1)
            out["is_sleeping"] = all(not s.get("is_processing") for s in slots)
        metrics_txt = _http_get_text("http://127.0.0.1:8089/metrics", timeout=0.4)
        if metrics_txt:
            pm = {}
            for line in metrics_txt.splitlines():
                if not line or line.startswith("#"):
                    continue
                parts = line.split()
                if len(parts) == 2:
                    try:
                        pm[parts[0].split("{")[0]] = float(parts[1])
                    except Exception:
                        pass
            pt = pm.get("llamacpp:prompt_tokens_total", 0)
            ps = pm.get("llamacpp:prompt_seconds_total", 0)
            gt = pm.get("llamacpp:tokens_predicted_total", 0)
            gs = pm.get("llamacpp:tokens_predicted_seconds_total", 0)
            out["prompt_tok_s"] = round(pt / ps, 1) if ps > 0 else None
            out["gen_tok_s"] = round(gt / gs, 1) if gs > 0 else None
            sleeping = bool(out.get("is_sleeping", True))
            out["throughput_basis"] = "idle_lifetime_avg" if sleeping else "active_lifetime_avg"
            out["live_prompt_tok_s"] = 0.0 if sleeping else out["prompt_tok_s"]
            out["live_gen_tok_s"] = 0.0 if sleeping else out["gen_tok_s"]
            out["kv_cache_ratio"] = round(pm.get("llamacpp:kv_cache_usage_ratio", 0) * 100, 1)
            out["requests_processing"] = int(pm.get("llamacpp:requests_processing", 0))
            out["requests_deferred"] = int(pm.get("llamacpp:requests_deferred", 0))
            out["prompt_tokens_total"] = int(pt)
            out["predicted_tokens_total"] = int(gt)
        return out

    def _read_top_processes(self):
        procs = []
        try:
            for p in psutil.process_iter(["pid", "name", "memory_info", "cpu_percent"]):
                try:
                    mi = p.info.get("memory_info")
                    rss_mb = round(mi.rss / 1_048_576, 1) if mi else 0.0
                    procs.append({"pid": p.info["pid"], "name": p.info.get("name") or "?", "ram_mb": rss_mb, "cpu_pct": round(p.info.get("cpu_percent") or 0.0, 1)})
                except Exception:
                    pass
            procs.sort(key=lambda x: x["ram_mb"], reverse=True)
        except Exception:
            pass
        self._top_procs_cache = procs[:10]
        self._top_procs_ts = time.monotonic()
        return self._top_procs_cache

    def _top_processes(self):
        return list(self._top_procs_cache)

    def collect(self, include_hwinfo: bool = False):
        with self._lock:
            now = time.monotonic()
            dt = max(0.05, now - self._prev_ts)

            with self._cpu_lock:
                per_core = list(self._cpu_per_core)
                cpu_total = self._cpu_total
            if cpu_total is None:
                per_core = psutil.cpu_percent(interval=None, percpu=True)
                cpu_total = round(sum(per_core) / max(1, len(per_core)), 1)
            freq = psutil.cpu_freq()
            vm = psutil.virtual_memory()
            sm = psutil.swap_memory()
            disk_c = psutil.disk_usage("C:\\")
            volumes = []
            for part in psutil.disk_partitions(all=False):
                if "fixed" in (part.opts or "").lower() or part.device.startswith(("C:", "G:", "T:")):
                    try:
                        du = psutil.disk_usage(part.mountpoint)
                        volumes.append({
                            "mount": part.mountpoint,
                            "fstype": part.fstype,
                            "used_pct": du.percent,
                            "free_gb": round(du.free / 1_073_741_824, 2),
                            "total_gb": round(du.total / 1_073_741_824, 2),
                        })
                    except Exception:
                        pass
            win_commit = _read_win32_commit()

            cur_net = psutil.net_io_counters(pernic=True)
            if_stats = psutil.net_if_stats()
            net_out = {}
            for nic_name in ("Wi-Fi 6", "Ethernet", "Tailscale"):
                if nic_name in cur_net and nic_name in self._prev_net:
                    rx_d = max(0, cur_net[nic_name].bytes_recv - self._prev_net[nic_name].bytes_recv)
                    tx_d = max(0, cur_net[nic_name].bytes_sent - self._prev_net[nic_name].bytes_sent)
                    raw_spd = if_stats[nic_name].speed if nic_name in if_stats else 0
                    spd = None if (raw_spd is None or raw_spd <= 0 or raw_spd >= 4294) else raw_spd
                    net_out[nic_name] = {
                        "up": bool(if_stats.get(nic_name).isup) if nic_name in if_stats else True,
                        "speed_mbps": spd,
                        "down_mbps": round((rx_d * 8) / (dt * 1_000_000), 3),
                        "up_mbps": round((tx_d * 8) / (dt * 1_000_000), 3),
                        "bytes_recv": cur_net[nic_name].bytes_recv,
                        "bytes_sent": cur_net[nic_name].bytes_sent,
                    }

            cur_disk = psutil.disk_io_counters()
            disk_read_mbps = 0.0
            disk_write_mbps = 0.0
            if cur_disk and self._prev_disk:
                disk_read_mbps = round(max(0, cur_disk.read_bytes - self._prev_disk.read_bytes) / (dt * 1_048_576), 2)
                disk_write_mbps = round(max(0, cur_disk.write_bytes - self._prev_disk.write_bytes) / (dt * 1_048_576), 2)

            self._prev_net = cur_net
            self._prev_disk = cur_disk
            self._prev_ts = now

            gpu = dict(self._gpu_cache)
            vram_procs = list(self._vram_proc_cache)
            services = self._probe_ports()
            llama = self._probe_llama_metrics(services["llama_chat"]["up"], services["llama_embed"]["up"])
            reliability = dict(self._reliability_cache)
            tokens = dict(self._token_cache)
            top_procs = self._top_processes()

            hwinfo_data = None
            if include_hwinfo and self._hwinfo is not None:
                try:
                    raw_hw = self._hwinfo.read()
                    if raw_hw.get("available"):
                        temps = {}
                        core_temps = {}
                        fans = {}
                        powers = {}
                        voltages = {}
                        clocks = {}
                        throttles = {}
                        ram_sensors = {}
                        readings = []
                        for r in raw_hw.get("readings", []):
                            sensor_name = (r.get("sensor") or "").lower()
                            label = r.get("label") or ""
                            lbl = label.lower()
                            unit = (r.get("unit") or "").strip()
                            ul = unit.lower()
                            val = r.get("value")
                            if val is None:
                                continue
                            readings.append({"sensor": r.get("sensor"), "label": label, "value": val, "unit": unit})
                            if "°c" in ul or ul == "c":
                                if "core #" in lbl or ("core" in lbl and "dts" in sensor_name):
                                    core_temps[label] = val
                                if any(k in lbl for k in ("cpu", "package", "core", "gpu", "pch", "ambient", "nvme", "drive", "dimm", "dram", "mem")):
                                    temps[label] = val
                                if any(k in lbl for k in ("dimm", "dram", "memory")) and "gpu" not in lbl:
                                    ram_sensors[label] = val
                            elif "rpm" in ul:
                                fans[label] = val
                            elif ul == "w" or "power" in lbl:
                                powers[label] = val
                                if any(k in lbl for k in ("dram", "dimm", "memory")) and "gpu" not in lbl:
                                    ram_sensors[label] = val
                            elif ul == "v" or any(k in lbl for k in ("vcore", "vid", "vddq", "dram voltage", "+12v", "+5v", "+3.3v")):
                                voltages[label] = val
                            elif "mhz" in ul or "clock" in lbl or "mt/s" in ul:
                                clocks[label] = val
                                if "memory clock" in lbl:
                                    ram_sensors[label] = val
                            elif "throttl" in lbl or "prochot" in lbl or "limit exceeded" in lbl:
                                throttles[label] = bool(val)
                        hwinfo_data = {
                            "available": True,
                            "source": raw_hw.get("source"),
                            "reading_count": raw_hw.get("reading_count", 0),
                            "temps": temps,
                            "core_temps": core_temps,
                            "fans": fans,
                            "powers": powers,
                            "voltages": voltages,
                            "clocks": clocks,
                            "throttles": throttles,
                            "ram_sensors": ram_sensors,
                            "extracted": raw_hw.get("extracted") or {},
                            "readings": readings[:80],
                        }
                    else:
                        hwinfo_data = {"available": False, "source": raw_hw.get("source")}
                except Exception as exc:
                    hwinfo_data = {"available": False, "error": str(exc)}

            bottleneck = "Balanced"
            if gpu.get("vram_used_mb") and gpu.get("vram_total_mb") and (gpu["vram_used_mb"] / gpu["vram_total_mb"]) > 0.88:
                bottleneck = "VRAM Pressure"
            elif cpu_total > 85:
                bottleneck = "CPU Compute Bound"
            elif win_commit.get("commit_pct", 0) > 85:
                bottleneck = "Memory Commit Pressure"
            elif gpu.get("pcie_aspm") == "Idle ASPM" and (gpu.get("util_pct") or 0) > 40:
                bottleneck = "PCIe Gen1 Link Cap"

            log_cores = psutil.cpu_count(logical=True) or 1
            self_cpu_pct = round(self._proc.cpu_percent(interval=None) / log_cores, 2)
            self_ram_mb = round(self._proc.memory_info().rss / 1_048_576, 2)

            return {
                "timestamp": time.time(),
                "host": socket.gethostname(),
                "uptime_sec": int(time.time() - psutil.boot_time()),
                "cpu": {
                    "usage_pct": cpu_total,
                    "per_core_pct": per_core,
                    "freq_mhz": round(freq.current, 1) if freq else None,
                    "logical_cores": log_cores,
                },
                "memory": {
                    "used_pct": vm.percent,
                    "used_gb": round(vm.used / 1_073_741_824, 2),
                    "total_gb": round(vm.total / 1_073_741_824, 2),
                    "available_gb": round(vm.available / 1_073_741_824, 2),
                    "swap_pct": sm.percent,
                    **win_commit,
                },
                "storage": {
                    "c_used_pct": disk_c.percent,
                    "c_free_gb": round(disk_c.free / 1_073_741_824, 2),
                    "c_total_gb": round(disk_c.total / 1_073_741_824, 2),
                    "read_mbps": disk_read_mbps,
                    "write_mbps": disk_write_mbps,
                    "volumes": volumes,
                },
                "network": net_out,
                "gpu": {**gpu, "vram_processes": vram_procs, "vram_proc_basis": "wddm_dedicated_budget"},
                "services": services,
                "llama": llama,
                "bottleneck": bottleneck,
                "reliability": reliability,
                "tokens": tokens,
                "top_processes": top_procs,
                "hwinfo": hwinfo_data,
                "specs": dict(self._hw_specs_cache),
                "collector_stats": dict(self._collector_stats),
                "data_provenance": {
                    "cpu_ram_net": "psutil + Win32 GetPerformanceInfo (pull-only)",
                    "gpu_bar1": f"nvidia-smi ({int(NVIDIA_CACHE_TTL)}s cache)",
                    "vram_procs": f"Windows PDH ({int(VRAM_PROC_CACHE_TTL)}s cache)",
                    "whea_smb": f"Windows EventLog + TCP 445 ({int(RELIABILITY_CACHE_TTL)}s cache)",
                    "tokens": f"SQLite RO token_consumption.db ({int(TOKEN_CACHE_TTL)}s cache)",
                    "hwinfo": "HWiNFO64 Registry/SHM (on-demand)",
                },
                "self_metrics": {
                    "pid": os.getpid(),
                    "cpu_pct": self_cpu_pct,
                    "ram_mb": self_ram_mb,
                },
            }


COLLECTOR = SensorCollector()


class ExporterHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        return

    def _send_json(self, code: int, payload: dict):
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", CORS_ORIGIN)
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        client_ip = self.client_address[0] if self.client_address else ""
        if ALLOWED_CLIENTS and client_ip not in ALLOWED_CLIENTS:
            self._send_json(403, {"error": "forbidden", "client": client_ip})
            return
        parsed = urllib.parse.urlparse(self.path)
        qs = urllib.parse.parse_qs(parsed.query)
        if parsed.path == "/health":
            self._send_json(200, {"status": "ok", "pid": os.getpid(), "mode": "pull_only"})
            return
        if parsed.path == "/api/sensors":
            include_hwinfo = qs.get("hwinfo", ["0"])[0] in ("1", "true", "yes")
            self._send_json(200, COLLECTOR.collect(include_hwinfo=include_hwinfo))
            return
        self._send_json(404, {"error": "not_found"})


def main():
    server = ThreadingHTTPServer((HOST, PORT), ExporterHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
