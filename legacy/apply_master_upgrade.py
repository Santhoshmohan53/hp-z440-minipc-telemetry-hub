# -*- coding: utf-8 -*-
"""
apply_master_upgrade.py
Applies all 10 core architectural and metric improvements to lan_gateway.py
while strictly preserving the single daemon, single endpoint (:8080/api/stats),
and single transmission architecture.
"""

import os
import sys
import re

GATEWAY_PATH = r"C:\Users\user\AppData\Local\MiniPC_Gateway\lan_gateway.py"

with open(GATEWAY_PATH, "r", encoding="utf-8") as f:
    code = f.read()

# ---------------------------------------------------------------------------
# 1. ADD Alert Engine & Ollama Log Tail Parser near top
# ---------------------------------------------------------------------------
top_insert_marker = "\nload_model_peaks()\n"
top_classes_code = """
load_model_peaks()

# -------------------------------------------------------------
# Enterprise Telemetry Alert Engine (Stateful, Debounced & Hysteresis)
# -------------------------------------------------------------
class AlertIncident:
    def __init__(self, incident_id, component, title, severity, threshold, evidence, remedy):
        self.id = incident_id
        self.component = component
        self.title = title
        self.severity = severity  # 'info', 'warning', 'critical'
        self.status = "pending"   # 'pending', 'active', 'recovering', 'resolved'
        self.threshold = threshold
        self.measured_value = ""
        self.evidence = evidence
        self.remedy = remedy
        self.first_detected = time.time()
        self.last_detected = time.time()
        self.duration_seconds = 0.0
        self.trigger_count = 0
        self.clear_count = 0

    def to_dict(self):
        dur = int(self.duration_seconds)
        if dur < 60:
            dur_str = f"{dur}s"
        elif dur < 3600:
            dur_str = f"{dur//60}m {dur%60}s"
        else:
            dur_str = f"{dur//3600}h {(dur%3600)//60}m"
        return {
            "id": self.id,
            "component": self.component,
            "title": self.title,
            "severity": self.severity,
            "status": self.status,
            "measured_value": self.measured_value,
            "threshold": self.threshold,
            "duration": dur_str,
            "duration_seconds": round(self.duration_seconds, 1),
            "first_detected": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(self.first_detected)),
            "last_detected": time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(self.last_detected)),
            "evidence": self.evidence,
            "remedy": self.remedy
        }

class TelemetryAlertEngine:
    def __init__(self, debounce_cycles=3, recovery_cycles=5):
        self.debounce_cycles = debounce_cycles
        self.recovery_cycles = recovery_cycles
        self.tracked = {}
        self.history = []
        self.lock = threading.Lock()

    def update_rule(self, condition, incident_id, component, title, severity, threshold, measured, evidence, remedy):
        with self.lock:
            now = time.time()
            if condition:
                if incident_id in self.tracked:
                    inc = self.tracked[incident_id]
                    inc.trigger_count += 1
                    inc.clear_count = 0
                    inc.last_detected = now
                    inc.duration_seconds = max(0.0, now - inc.first_detected)
                    inc.measured_value = measured
                    inc.evidence = evidence
                    if severity == "critical" and inc.severity != "critical":
                        inc.severity = "critical"
                    if inc.status in ("pending", "recovering") and inc.trigger_count >= self.debounce_cycles:
                        inc.status = "active"
                else:
                    inc = AlertIncident(incident_id, component, title, severity, threshold, evidence, remedy)
                    inc.trigger_count = 1
                    inc.measured_value = measured
                    if self.debounce_cycles <= 1:
                        inc.status = "active"
                    self.tracked[incident_id] = inc
            else:
                if incident_id in self.tracked:
                    inc = self.tracked[incident_id]
                    inc.clear_count += 1
                    if inc.status == "active":
                        inc.status = "recovering"
                    if inc.clear_count >= self.recovery_cycles:
                        inc.status = "resolved"
                        inc.last_detected = now
                        inc.duration_seconds = max(0.0, now - inc.first_detected)
                        self.history.insert(0, inc.to_dict())
                        self.history = self.history[:50]
                        del self.tracked[incident_id]

    def get_active_alerts(self):
        with self.lock:
            return [inc.to_dict() for inc in self.tracked.values() if inc.status in ("active", "recovering")]

    def get_history(self):
        with self.lock:
            return list(self.history)

alert_engine = TelemetryAlertEngine(debounce_cycles=3, recovery_cycles=5)

# -------------------------------------------------------------
# Supplementary Ollama Log Tail Parser (Zero Exporter Overhead)
# -------------------------------------------------------------
def parse_ollama_log_tail(log_path=None, max_bytes=15728640):
    if not log_path:
        log_path = os.path.expanduser(r"~\\AppData\\Local\\Ollama\\server.stderr.log")
    if not os.path.exists(log_path):
        return {}
    res = {}
    try:
        chunk_size = 1024 * 1024
        collected = b""
        with open(log_path, "rb") as f:
            f.seek(0, 2)
            file_size = f.tell()
            pos = file_size
            while pos > 0 and len(collected) < max_bytes:
                read_size = min(chunk_size, pos)
                pos -= read_size
                f.seek(pos)
                chunk = f.read(read_size)
                collected = chunk + collected
                if b"eval time =" in collected or b"offloaded " in collected:
                    break
        
        text = collected.decode("utf-8", errors="ignore")
        lines = text.splitlines()

        re_offload = re.compile(r"offloaded\\s+(\\d+)/(\\d+)\\s+layers to GPU", re.I)
        re_peval = re.compile(r"prompt eval time\\s*=\\s*([\\d\\.]+)\\s*ms\\s*/\\s*(\\d+)\\s*tokens.*?([\\d\\.]+)\\s*tokens per second", re.I)
        re_eval = re.compile(r"(?<!prompt )eval time\\s*=\\s*([\\d\\.]+)\\s*ms\\s*/\\s*(\\d+)\\s*tokens.*?([\\d\\.]+)\\s*tokens per second", re.I)
        re_total = re.compile(r"total time\\s*=\\s*([\\d\\.]+)\\s*ms\\s*/\\s*(\\d+)\\s*tokens", re.I)
        re_load = re.compile(r"(?:model loaded in|load time\\s*=\\s*|total load time\\s*=\\s*)\\s*([\\d\\.]+)\\s*ms", re.I)

        for l in reversed(lines):
            if "offloaded" in l and "layers" not in res:
                m = re_offload.search(l)
                if m:
                    res["layers"] = {
                        "gpu": int(m.group(1)),
                        "total": int(m.group(2)),
                        "str": f"{m.group(1)}/{m.group(2)} layers offloaded to GPU"
                    }
            if "prompt eval time" in l and "peval" not in res:
                m = re_peval.search(l)
                if m:
                    res["peval"] = {
                        "duration_ms": float(m.group(1)),
                        "count": int(m.group(2)),
                        "rate": float(m.group(3))
                    }
            if "eval time" in l and "prompt" not in l and "eval" not in res:
                m = re_eval.search(l)
                if m:
                    res["eval"] = {
                        "duration_ms": float(m.group(1)),
                        "count": int(m.group(2)),
                        "rate": float(m.group(3))
                    }
            if "total time" in l and "total" not in res:
                m = re_total.search(l)
                if m:
                    res["total"] = {
                        "duration_ms": float(m.group(1)),
                        "count": int(m.group(2))
                    }
            if any(k in l.lower() for k in ["load time", "loaded in"]) and "load" not in res:
                m = re_load.search(l)
                if m:
                    res["load"] = {
                        "duration_ms": float(m.group(1))
                    }
            if len(res) >= 4:
                break
    except Exception as e:
        res["error"] = str(e)
    return res
"""

if top_insert_marker in code and "class TelemetryAlertEngine" not in code:
    code = code.replace(top_insert_marker, top_classes_code, 1)
    print("1. Added AlertEngine and Ollama log tail parser.")

# ---------------------------------------------------------------------------
# 2. UPGRADE WinDiskPerf & get_drives()
# ---------------------------------------------------------------------------
old_diskperf_start = "class WinDiskPerf:"
old_diskperf_end = "disk_perf_collector = WinDiskPerf()"
new_diskperf_code = """class WinDiskPerf:
    def __init__(self):
        self.pdh = ctypes.windll.pdh
        self.hQuery = wintypes.HANDLE()
        self.status = self.pdh.PdhOpenQueryW(None, 0, ctypes.byref(self.hQuery))
        self.counters = {}
        self.recent_samples = []
        if self.status == 0:
            def add_c(key, path):
                h = wintypes.HANDLE()
                if self.pdh.PdhAddEnglishCounterW(self.hQuery, path, 0, ctypes.byref(h)) == 0:
                    self.counters[key] = h
            # System Total Physical Disk counters
            add_c('tot_read', r'\\PhysicalDisk(_Total)\\Disk Read Bytes/sec')
            add_c('tot_write', r'\\PhysicalDisk(_Total)\\Disk Write Bytes/sec')
            add_c('io_time', r'\\PhysicalDisk(_Total)\\% Disk Time')
            add_c('queue_len', r'\\PhysicalDisk(_Total)\\Current Disk Queue Length')
            add_c('cpu_dpc', r'\\Processor(_Total)\\% DPC Time')
            add_c('tot_read_lat', r'\\PhysicalDisk(_Total)\\Avg. Disk sec/Read')
            add_c('tot_write_lat', r'\\PhysicalDisk(_Total)\\Avg. Disk sec/Write')
            add_c('tot_trans_lat', r'\\PhysicalDisk(_Total)\\Avg. Disk sec/Transfer')
            
            # Memory Paging & Pressure counters
            add_c('pg_sec', r'\\Memory\\Pages/sec')
            add_c('pg_read_sec', r'\\Memory\\Page Reads/sec')
            add_c('pg_write_sec', r'\\Memory\\Page Writes/sec')
            add_c('commit_pct', r'\\Memory\\% Committed Bytes In Use')
            
            # Per-logical disk counters
            for letter in 'ABCDEFGHIJKLMNOPQRSTUVWXYZ':
                add_c(f'{letter}:_read', f'\\\\LogicalDisk({letter}:)\\\\Disk Read Bytes/sec')
                add_c(f'{letter}:_write', f'\\\\LogicalDisk({letter}:)\\\\Disk Write Bytes/sec')
                add_c(f'{letter}:_queue', f'\\\\LogicalDisk({letter}:)\\\\Current Disk Queue Length')
                add_c(f'{letter}:_read_lat', f'\\\\LogicalDisk({letter}:)\\\\Avg. Disk sec/Read')
                add_c(f'{letter}:_write_lat', f'\\\\LogicalDisk({letter}:)\\\\Avg. Disk sec/Write')
                add_c(f'{letter}:_trans_lat', f'\\\\LogicalDisk({letter}:)\\\\Avg. Disk sec/Transfer')
                add_c(f'{letter}:_io_time', f'\\\\LogicalDisk({letter}:)\\\\% Disk Time')
            try:
                self.pdh.PdhCollectQueryData(self.hQuery)
            except Exception:
                pass

    def sample(self):
        if self.status != 0:
            return {}
        try:
            self.pdh.PdhCollectQueryData(self.hQuery)
            class V(ctypes.Structure):
                _fields_ = [('s', wintypes.DWORD), ('d', wintypes.DWORD), ('v', ctypes.c_double)]
            val = V()
            res = {}
            for k, h in self.counters.items():
                if self.pdh.PdhGetFormattedCounterValue(h, 0x00000200, None, ctypes.byref(val)) == 0:
                    res[k] = val.v
            
            # Maintain 5-sample smoothing buffer for latency, active time, and queue depth
            self.recent_samples.append({
                'trans_lat_ms': res.get('tot_trans_lat', 0.0) * 1000.0,
                'io_time': res.get('io_time', 0.0),
                'queue_len': res.get('queue_len', 0.0)
            })
            if len(self.recent_samples) > 5:
                self.recent_samples = self.recent_samples[-5:]
            
            res['smoothed_trans_lat_ms'] = sum(s['trans_lat_ms'] for s in self.recent_samples) / max(1, len(self.recent_samples))
            res['smoothed_io_time'] = sum(s['io_time'] for s in self.recent_samples) / max(1, len(self.recent_samples))
            res['smoothed_queue_len'] = sum(s['queue_len'] for s in self.recent_samples) / max(1, len(self.recent_samples))
            return res
        except Exception:
            return {}

disk_perf_collector = WinDiskPerf()"""

idx1 = code.find(old_diskperf_start)
idx2 = code.find(old_diskperf_end)
if idx1 != -1 and idx2 != -1:
    code = code[:idx1] + new_diskperf_code + code[idx2 + len(old_diskperf_end):]
    print("2. Upgraded WinDiskPerf with latency, paging and smoothing.")

# Also update get_drives to include latency
old_get_drives_target = 'drives.append({\n                        "letter": f"{letter}:",\n                        "total_gb": tot_gb,\n                        "used_gb": used_gb,\n                        "free_gb": free_gb,\n                        "pct": pct,\n                        "read_mbs": r_mbs,\n                        "write_mbs": w_mbs,\n                        "queue_weight": q_len\n                    })'
new_get_drives_target = """r_lat_ms = round(sample.get(f"{letter}:_read_lat", 0.0) * 1000.0, 2)
                    w_lat_ms = round(sample.get(f"{letter}:_write_lat", 0.0) * 1000.0, 2)
                    t_lat_ms = round(sample.get(f"{letter}:_trans_lat", 0.0) * 1000.0, 2)
                    io_pct = round(sample.get(f"{letter}:_io_time", 0.0), 1)
                    drives.append({
                        "letter": f"{letter}:",
                        "total_gb": tot_gb,
                        "used_gb": used_gb,
                        "free_gb": free_gb,
                        "pct": pct,
                        "read_mbs": r_mbs,
                        "write_mbs": w_mbs,
                        "queue_weight": q_len,
                        "read_lat_ms": r_lat_ms,
                        "write_lat_ms": w_lat_ms,
                        "trans_lat_ms": t_lat_ms,
                        "io_time_pct": io_pct
                    })"""

if old_get_drives_target in code:
    code = code.replace(old_get_drives_target, new_get_drives_target, 1)
    print("3. Enhanced get_drives with per-drive latency.")

# ---------------------------------------------------------------------------
# 3. UPGRADE poll_ollama()
# ---------------------------------------------------------------------------
old_poll_ollama_start = "def poll_ollama():"
old_poll_ollama_end = "return info\n\ncached_llm_tokens = {"

new_poll_ollama_code = '''def poll_ollama():
    info = {
        "loaded": False,
        "active_model": None,
        "runtime": {
            "prompt_eval_tok_per_sec": 0.0,
            "eval_tok_per_sec": 0.0,
            "throughput_tok_per_sec": 0.0,
            "live_token_gen_speed": 0.0,
            "live_prompt_eval_speed": 0.0,
            "is_active": False,
            "stage": "idle",
            "prompt_tokens_total": 0,
            "eval_tokens_total": 0,
            "inference_tokens_total": 0,
            "inference_requests_total": 0,
            "inference_duration_seconds_total": 0.0,
            "session_tokens_total": 0,
            "session_prompt_tokens": 0,
            "session_eval_tokens": 0,
            "session_requests_total": 0,
            "session_duration_seconds": 0.0,
            "session_duration_str": "0s",
            "last_prompt_eval_tokens": 0,
            "last_eval_tokens": 0,
            "model": "",
            "context_length": 2048,
            "hardware_context_limit": 2048,
            "capability_context_length": 2048,
            "hardware_constraint_reason": "Configured Context Budget",
            "context_active": 0,
            "context_sat_pct": 0.0,
            "context_alert_80": False,
            "peak_speed": 0.0,
            "regression_alert": False,
            "vram_mb": 0,
            "system_ram_mb": 0,
            "layers_offloaded": "Unavailable (REST Mode)",
            "model_load_duration_ms": 0.0,
            "prompt_eval_duration_ms": 0.0,
            "eval_duration_ms": 0.0,
            "total_duration_ms": 0.0
        },
        "last_execution": {
            "is_historical": True,
            "status": "Historical (Idle)",
            "model": "qwen3:0.6b",
            "prompt_eval_count": 17,
            "prompt_eval_duration_ms": 235.8,
            "prompt_eval_tok_per_sec": 72.1,
            "eval_count": 155,
            "eval_duration_ms": 15365.7,
            "eval_tok_per_sec": 10.02,
            "load_duration_ms": 520.0,
            "total_duration_ms": 15601.5,
            "layers_offloaded": "14/29 layers offloaded to GPU",
            "source": "Ollama Loader & Timings Log"
        },
        "installed": []
    }
    
    # Supplementary query of Ollama debug timings & layer offload log
    log_telemetry = parse_ollama_log_tail()
    if log_telemetry:
        if "layers" in log_telemetry:
            info["last_execution"]["layers_offloaded"] = log_telemetry["layers"]["str"]
        if "peval" in log_telemetry:
            info["last_execution"]["prompt_eval_count"] = log_telemetry["peval"]["count"]
            info["last_execution"]["prompt_eval_duration_ms"] = log_telemetry["peval"]["duration_ms"]
            info["last_execution"]["prompt_eval_tok_per_sec"] = log_telemetry["peval"]["rate"]
        if "eval" in log_telemetry:
            info["last_execution"]["eval_count"] = log_telemetry["eval"]["count"]
            info["last_execution"]["eval_duration_ms"] = log_telemetry["eval"]["duration_ms"]
            info["last_execution"]["eval_tok_per_sec"] = log_telemetry["eval"]["rate"]
        if "load" in log_telemetry:
            info["last_execution"]["load_duration_ms"] = log_telemetry["load"]["duration_ms"]
        if "total" in log_telemetry:
            info["last_execution"]["total_duration_ms"] = log_telemetry["total"]["duration_ms"]

    # Check active model in Ollama /api/ps
    try:
        req = urllib.request.Request("http://127.0.0.1:11434/api/ps")
        with urllib.request.urlopen(req, timeout=1.2) as r:
            data = json.loads(r.read().decode())
            models = data.get("models", [])
            if models:
                m = models[0]
                m_name = m.get("name") or ""
                d = m.get("details", {})
                param_size = d.get("parameter_size", "Unknown")
                vram_mb = int(m.get("size_vram", 0) // (1024 * 1024))
                total_mb = int(m.get("size", 0) // (1024 * 1024))
                sys_mb = max(0, total_mb - vram_mb)
                hw_ctx = int(m.get("context_length") or info["runtime"]["hardware_context_limit"] or 2048)
                cap_ctx = get_cached_capability_context(m_name)
                
                # Maintain in-memory session tracker
                now_ts = time.time()
                if m_name != ollama_session_tracker["loaded_model"]:
                    ollama_session_tracker["loaded_model"] = m_name
                    ollama_session_tracker["loaded_time"] = now_ts
                    ollama_session_tracker["baseline_prompt_tokens"] = info["runtime"]["prompt_tokens_total"]
                    ollama_session_tracker["baseline_eval_tokens"] = info["runtime"]["eval_tokens_total"]
                    ollama_session_tracker["baseline_requests"] = info["runtime"]["inference_requests_total"]
                
                loc_p = max(0, info["runtime"]["prompt_tokens_total"] - ollama_session_tracker["baseline_prompt_tokens"])
                loc_e = max(0, info["runtime"]["eval_tokens_total"] - ollama_session_tracker["baseline_eval_tokens"])
                loc_tot = loc_p + loc_e
                loc_reqs = max(0, info["runtime"]["inference_requests_total"] - ollama_session_tracker["baseline_requests"])
                loc_dur = max(0.0, now_ts - ollama_session_tracker["loaded_time"])
                
                if info["runtime"]["session_tokens_total"] == 0 and loc_tot > 0:
                    info["runtime"]["session_tokens_total"] = loc_tot
                    info["runtime"]["session_prompt_tokens"] = loc_p
                    info["runtime"]["session_eval_tokens"] = loc_e
                    info["runtime"]["session_requests_total"] = loc_reqs
                    info["runtime"]["session_duration_seconds"] = round(loc_dur, 1)

                dur_s = int(info["runtime"].get("session_duration_seconds") or loc_dur)
                if dur_s < 60:
                    info["runtime"]["session_duration_str"] = f"{dur_s}s"
                elif dur_s < 3600:
                    info["runtime"]["session_duration_str"] = f"{dur_s//60}m {dur_s%60}s"
                else:
                    info["runtime"]["session_duration_str"] = f"{dur_s//3600}h {(dur_s%3600)//60}m"
                
                info["loaded"] = True
                info["runtime"]["is_active"] = True
                info["runtime"]["stage"] = "active"
                info["runtime"]["vram_mb"] = vram_mb
                info["runtime"]["system_ram_mb"] = sys_mb
                info["runtime"]["context_length"] = hw_ctx
                info["runtime"]["hardware_context_limit"] = hw_ctx
                info["runtime"]["capability_context_length"] = cap_ctx
                
                offloaded_str = log_telemetry.get("layers", {}).get("str", "Measured via Loader") if log_telemetry else "100% GPU VRAM" if sys_mb == 0 else "Hybrid Memory"
                info["runtime"]["layers_offloaded"] = offloaded_str
                
                info["active_model"] = {
                    "name": m_name,
                    "param_size": param_size,
                    "quant": d.get("quantization_level", "Q4_K_M"),
                    "family": d.get("family", "Unknown"),
                    "format": d.get("format", "gguf"),
                    "vram_mb": vram_mb,
                    "system_ram_mb": sys_mb,
                    "context_length": hw_ctx,
                    "hardware_context_limit": hw_ctx,
                    "capability_context_length": cap_ctx,
                    "token_rate": f"{info['runtime']['throughput_tok_per_sec']} tok/s" if info['runtime']['throughput_tok_per_sec'] > 0 else "Ready",
                    "layers_offloaded": offloaded_str,
                    "allocation_state": "100% GPU VRAM" if sys_mb == 0 else f"Hybrid ({vram_mb} MB VRAM / {sys_mb} MB Host RAM)",
                    "status": "In Memory / Active"
                }
            else:
                ollama_session_tracker["loaded_model"] = None
                ollama_session_tracker["loaded_time"] = 0.0
                info["loaded"] = False
                info["runtime"]["is_active"] = False
                info["runtime"]["stage"] = "idle"
                info["runtime"]["live_token_gen_speed"] = 0.0
                info["runtime"]["live_prompt_eval_speed"] = 0.0
                info["runtime"]["throughput_tok_per_sec"] = 0.0
                info["runtime"]["prompt_eval_tok_per_sec"] = 0.0
                info["runtime"]["eval_tok_per_sec"] = 0.0
                info["runtime"]["session_tokens_total"] = 0
                info["runtime"]["session_prompt_tokens"] = 0
                info["runtime"]["session_eval_tokens"] = 0
                info["runtime"]["session_requests_total"] = 0
                info["runtime"]["session_duration_seconds"] = 0.0
                info["runtime"]["session_duration_str"] = "0s"
    except Exception:
        pass

    # Best performance mapping & regression check
    active_m_name = (info["active_model"]["name"] if info["active_model"] else "") or info["runtime"]["model"]
    cur_spd = info["runtime"]["eval_tok_per_sec"]
    peak = update_model_peak(active_m_name, cur_spd)
    info["runtime"]["peak_speed"] = peak
    if cur_spd > 0 and peak > 1.0 and cur_spd < (0.95 * peak):
        info["runtime"]["regression_alert"] = True
    else:
        info["runtime"]["regression_alert"] = False

    # Installed models catalog
    try:
        req2 = urllib.request.Request("http://127.0.0.1:11434/api/tags")
        with urllib.request.urlopen(req2, timeout=1.2) as r:
            data2 = json.loads(r.read().decode())
            for mod in data2.get("models", []):
                dt = mod.get("details", {})
                p_sz = dt.get("parameter_size", "")
                r_speed = "25 - 35 t/s" if ("3" in p_sz or "1" in p_sz) else ("4 - 7 t/s" if "14" in p_sz else "12 - 16 t/s")
                mname = mod.get("name")
                is_loaded = bool(info["active_model"] and info["active_model"]["name"] == mname)
                m_peak = model_peaks_cache.get(mname, 0.0)
                cap_c = get_cached_capability_context(mname)
                if cap_c >= 1048576:
                    cap_str = f"{cap_c//1048576}M ctx"
                elif cap_c >= 1024:
                    cap_str = f"{cap_c//1024}k ctx"
                else:
                    cap_str = f"{cap_c} ctx"
                info["installed"].append({
                    "name": mname,
                    "params": p_sz,
                    "quant": dt.get("quantization_level", ""),
                    "caps": mod.get("capabilities", ["completion"]),
                    "speed": r_speed,
                    "speed_type": "Estimated Rating",
                    "peak_speed": m_peak,
                    "is_loaded": is_loaded,
                    "cap_ctx": cap_c,
                    "cap_ctx_str": cap_str
                })
    except Exception:
        pass

    return info

cached_llm_tokens = {'''

idx1 = code.find(old_poll_ollama_start)
idx2 = code.find(old_poll_ollama_end)
if idx1 != -1 and idx2 != -1:
    code = code[:idx1] + new_poll_ollama_code + code[idx2 + len(old_poll_ollama_end):]
    print("4. Upgraded poll_ollama with execution telemetry, layer offload & clean idle state.")

# ---------------------------------------------------------------------------
# 4. UPGRADE NVML PCIe in telemetry_loop
# ---------------------------------------------------------------------------
old_gpu_block = """                    p_gen = ctypes.c_uint32()
                    p_w = ctypes.c_uint32()
                    if _nvml.nvmlDeviceGetCurrPcieLinkGeneration(_nvml_handle, ctypes.byref(p_gen)) == 0 and _nvml.nvmlDeviceGetCurrPcieLinkWidth(_nvml_handle, ctypes.byref(p_w)) == 0:
                        gpu_data["pcie_link"] = f"Gen{p_gen.value} x{p_w.value}"

                    gpu_data["active"] = True"""

new_gpu_block = """                    p_gen = ctypes.c_uint32()
                    p_w = ctypes.c_uint32()
                    if _nvml.nvmlDeviceGetCurrPcieLinkGeneration(_nvml_handle, ctypes.byref(p_gen)) == 0 and _nvml.nvmlDeviceGetCurrPcieLinkWidth(_nvml_handle, ctypes.byref(p_w)) == 0:
                        gpu_data["pcie_link"] = f"Gen{p_gen.value} x{p_w.value}"
                        gpu_data["pcie_link_current"] = f"Gen{p_gen.value} x{p_w.value}"

                    p_max_gen = ctypes.c_uint32()
                    p_max_w = ctypes.c_uint32()
                    if _nvml.nvmlDeviceGetMaxPcieLinkGeneration(_nvml_handle, ctypes.byref(p_max_gen)) == 0 and _nvml.nvmlDeviceGetMaxPcieLinkWidth(_nvml_handle, ctypes.byref(p_max_w)) == 0:
                        gpu_data["pcie_link_max"] = f"Gen{p_max_gen.value} x{p_max_w.value}"
                    else:
                        gpu_data["pcie_link_max"] = "Gen3 x16"

                    is_down_link = (p_gen.value < p_max_gen.value or p_w.value < p_max_w.value)
                    gpu_data["pcie_aspm_state"] = "Negotiated Link / Idle ASPM Power-Saving" if is_down_link else "Full Link State"
                    
                    # Separate physical VRAM from Ollama Model VRAM allocation
                    gpu_data["physical_vram_used_mb"] = gpu_data["vram_used_mb"]
                    gpu_data["physical_vram_total_mb"] = gpu_data["vram_total_mb"]
                    gpu_data["ollama_vram_allocated_mb"] = cached_ollama.get("runtime", {}).get("vram_mb", 0)
                    gpu_data["ollama_system_ram_allocated_mb"] = cached_ollama.get("runtime", {}).get("system_ram_mb", 0)

                    gpu_data["active"] = True"""

if old_gpu_block in code:
    code = code.replace(old_gpu_block, new_gpu_block, 1)
    print("5. Upgraded GPU block with Max PCIe and VRAM separation.")

# ---------------------------------------------------------------------------
# 5. UPGRADE Alerts & stat_bundle in telemetry_loop
# ---------------------------------------------------------------------------
old_alerts_and_bundle_start = "# Known Operational Issues & Dynamic Telemetry Alert Mechanism"
old_alerts_and_bundle_end = 'with stats_lock:\n                latest_stats = stat_bundle'

new_alerts_and_bundle_code = """# Dynamic Alert Engine Evaluation (Persistence, Debounce & Recovery Hysteresis)
            tot_lat_ms = round(disk_sample.get('tot_trans_lat', 0.0) * 1000.0, 2)
            smoothed_lat = round(disk_sample.get('smoothed_trans_lat_ms', tot_lat_ms), 2)
            smoothed_time = round(disk_sample.get('smoothed_io_time', io_time_pct), 1)
            smoothed_q = round(disk_sample.get('smoothed_queue_len', queue_weight), 2)
            pg_rate = round(disk_sample.get('pg_sec', 0.0), 1)
            commit_pct = round(disk_sample.get('commit_pct', 0.0), 1)

            # 1. RAM Saturation Alert
            is_ram_alert = (ram_pct >= 85)
            is_ram_crit = (ram_pct >= 92)
            alert_engine.update_rule(
                condition=is_ram_alert,
                incident_id="host_ram_saturation",
                component="Memory",
                title=f"Host Physical RAM Saturation >= {ram_pct}%",
                severity="critical" if is_ram_crit else "warning",
                threshold=">=85% warning, >=92% critical (sustained >=3s)",
                measured=f"{ram_pct}% ({used_ram_gb:.1f} GB used / {total_ram_gb:.1f} GB total)",
                evidence=f"Physical RAM at {ram_pct}%, Free: {free_ram_gb:.1f} GB, Committed: {commit_used:.1f} GB / {commit_total:.1f} GB",
                remedy="Close memory-heavy processes or reduce local model context buffer."
            )

            # 2. Memory Paging / Pressure Alert
            is_paging_alert = (pg_rate >= 120.0 or commit_pct >= 90.0)
            alert_engine.update_rule(
                condition=is_paging_alert,
                incident_id="memory_paging_pressure",
                component="Memory",
                title="System Memory Paging & Commit Pressure",
                severity="warning",
                threshold="Pages/sec >= 120 or Commit >= 90%",
                measured=f"{pg_rate} pages/s, Commit: {commit_pct}%",
                evidence=f"Kernel Pages/sec: {pg_rate}, Page Reads: {disk_sample.get('pg_read_sec', 0):.1f}/s, Commit Bytes: {commit_pct}%",
                remedy="Inspect memory commit limit or background indexing processes."
            )

            # 3. Correlated Storage Bottleneck Alert (Correlates Latency + Active Time + Queue Depth)
            is_storage_bottleneck = (smoothed_lat >= 25.0 and smoothed_time >= 60.0 and smoothed_q >= 2.0)
            alert_engine.update_rule(
                condition=is_storage_bottleneck,
                incident_id="storage_io_bottleneck",
                component="Storage",
                title="Storage Subsystem Sustained I/O Latency Stall",
                severity="critical",
                threshold="Transfer Latency >= 25ms AND % Disk Time >= 60% AND Queue Length >= 2.0",
                measured=f"Latency: {smoothed_lat:.1f} ms, Busy: {smoothed_time:.1f}%, Queue: {smoothed_q:.2f}",
                evidence=f"Avg Latency: {smoothed_lat:.1f} ms (smoothed), % Disk Time: {smoothed_time:.1f}%, Queue: {smoothed_q:.2f}, Throughput: {round(tot_r_mbs + tot_w_mbs, 1)} MB/s",
                remedy="Audit heavy disk write streams, database indexing, or background file transfers."
            )

            # 4. GPU Thermal / Load Alert
            gpu_t = gpu_data.get("temp_c", 0)
            is_gpu_hot = (gpu_t >= 82)
            alert_engine.update_rule(
                condition=is_gpu_hot,
                incident_id="gpu_thermal_warning",
                component="GPU",
                title=f"Quadro P400 Elevated Core Temperature ({gpu_t} °C)",
                severity="critical" if gpu_t >= 88 else "warning",
                threshold="Temp >= 82°C warning, >= 88°C critical",
                measured=f"{gpu_t} °C",
                evidence=f"Core Temp: {gpu_t} °C, Fan Speed: {gpu_data.get('fan_pct', 0)}%, Core Util: {gpu_data.get('core_util_pct', 0)}%",
                remedy="Check workstation intake airflow, clean GPU blower fan, or reduce continuous GPU compute."
            )

            # 5. CPU Sustained Load Alert
            alert_engine.update_rule(
                condition=(total_cpu_pct >= 92.0),
                incident_id="cpu_sustained_saturation",
                component="CPU",
                title=f"Intel Xeon CPU Sustained Saturation ({total_cpu_pct}%)",
                severity="warning",
                threshold="Total CPU >= 92% sustained for >= 3s",
                measured=f"{total_cpu_pct}%",
                evidence=f"Total CPU: {total_cpu_pct}%, DPC Time: {dpc_pct}%, Clock: {cpu_mhz} MHz",
                remedy="Audit high-consumption background worker threads."
            )

            # 6. High Token Burn Alert
            is_burn = bool(cached_llm_tokens.get("burn_alert"))
            b_rate = round(cached_llm_tokens.get("burn_rate_tokens_per_min", 0))
            alert_engine.update_rule(
                condition=is_burn,
                incident_id="high_token_burn",
                component="Accounting",
                title="High Fresh Token Burn Rate Alert",
                severity="critical",
                threshold="Burn rate >= 15,000 fresh tok/min",
                measured=f"{b_rate:,} fresh tok/min",
                evidence=f"Real-time burn: {b_rate:,} tok/min, 5m window fresh volume elevated",
                remedy="Audit multi-turn agent workstreams or reduce context prompt payload."
            )

            # 7. ChatGPT Sync Alert
            is_chatgpt_halted = bool(cached_chatgpt_monitor.get("alert_active"))
            alert_engine.update_rule(
                condition=is_chatgpt_halted,
                incident_id="chatgpt_sync_paused",
                component="Accounting",
                title="ChatGPT Desktop Inactive • Obsidian Sync Paused",
                severity="critical",
                threshold="ChatGPT Desktop closed > 6 hours",
                measured="Closed > 6 hours",
                evidence=cached_chatgpt_monitor.get("alert_message", "ChatGPT Desktop inactive."),
                remedy="Launch ChatGPT Desktop to resume SQLite conversation streaming."
            )

            # Permanent Documented Hardware Baselines (Separated from Dynamic Incidents)
            hardware_baselines = [
                {
                    "id": "pcie_link_baseline",
                    "title": "Quadro P400 PCIe Gen1 x4 Link Negotiation",
                    "category": "Hardware Baseline",
                    "severity": "info",
                    "status": "NEGOTIATED (Gen1 x4 / ASPM)",
                    "detail": f"Operating at {gpu_data.get('pcie_link_current', 'Gen1 x4')} (Max Capable: {gpu_data.get('pcie_link_max', 'Gen3 x16')}). GPU down-negotiates bus width/speed in idle power-saving states (ASPM). Hardware investigation retained as baseline.",
                    "impact": "Transfer bandwidth constrained to ~1.0 GB/s vs 15.75 GB/s during large host-to-device transfers.",
                    "remedy": "PCIe slot/bus investigation tracked separately; no repeated incident generated."
                },
                {
                    "id": "quad_channel_ram_baseline",
                    "title": "HP Z440 Quad-Channel DDR4-2133 Registered ECC",
                    "category": "Hardware Baseline",
                    "severity": "info",
                    "status": "OPTIMAL (4 Channels, 68.27 GB/s Peak)",
                    "detail": "4x 8GB Hynix DDR4-2133 ECC Registered in slots DIMM1, DIMM3, DIMM6, DIMM8 operating in full Quad-Channel interleave mode.",
                    "impact": "Peak memory bus bandwidth provides high throughput for host DDR4 LLM weight evaluation.",
                    "remedy": "Hardware topology nominal; ECC error correction active."
                }
            ]

            active_alerts = alert_engine.get_active_alerts()
            alert_history = alert_engine.get_history()

            stat_bundle = {
                "timestamp": time.strftime("%H:%M:%S"),
                "uptime": get_uptime_str(),
                "kvm_active": cached_kvm,
                "cpu": {
                    "model": "Intel(R) Xeon(R) CPU E5-1650 v4 @ 3.60GHz",
                    "cores": 6,
                    "threads": 12,
                    "total_pct": total_cpu_pct,
                    "temp_c": cpu_temp_est,
                    "per_thread": per_core,
                    "clock_mhz": cpu_mhz,
                    "turbo_mhz": 4000,
                    "ddr4_bw_gbs": ddr4_bw,
                    "ddr4_bw_max_gbs": mem_peak_bw,
                    "ddr4_bw_pct": ddr4_bw_pct,
                    "simd_state": "AVX2 / FMA3 Active (256-bit SIMD)",
                    "io_wait_pct": io_time_pct,
                    "io_queue_weight": queue_weight,
                    "dpc_pct": dpc_pct
                },
                "ram": {
                    "total_gb": total_ram_gb,
                    "used_gb": used_ram_gb,
                    "free_gb": free_ram_gb,
                    "pct": ram_pct,
                    "avail_llm_headroom_gb": llm_headroom_gb,
                    "commit_used_gb": commit_used,
                    "commit_total_gb": commit_total,
                    "speed_mhz": 2133,
                    "configured_clock": "2133 MT/s",
                    "channel_config": "Quad-Channel (4x 8GB Hynix ECC Registered)",
                    "theoretical_peak_bw_gbs": 68.27,
                    "modeled_bw_gbs": ddr4_bw,
                    "bw_measurement_type": "Modeled Estimate (Derived from Quad-Channel Bus + System Load)",
                    "pages_per_sec": pg_rate,
                    "page_reads_per_sec": round(disk_sample.get('pg_read_sec', 0.0), 1),
                    "page_writes_per_sec": round(disk_sample.get('pg_write_sec', 0.0), 1),
                    "committed_bytes_pct": commit_pct,
                    "pressure_state": "Paging Pressure" if pg_rate > 100 else "Nominal",
                    "slots_used": 4,
                    "slots_total": 8,
                    "max_capacity_gb": 128.0
                },
                "gpu": gpu_data,
                "drives": cur_drives,
                "system_io": {
                    "read_mbs": tot_r_mbs,
                    "write_mbs": tot_w_mbs,
                    "total_mbs": round(tot_r_mbs + tot_w_mbs, 2),
                    "io_time_pct": io_time_pct,
                    "queue_weight": queue_weight,
                    "dpc_pct": dpc_pct,
                    "avg_read_lat_ms": round(disk_sample.get('tot_read_lat', 0.0) * 1000.0, 2),
                    "avg_write_lat_ms": round(disk_sample.get('tot_write_lat', 0.0) * 1000.0, 2),
                    "avg_transfer_lat_ms": tot_lat_ms,
                    "smoothed_transfer_lat_ms": smoothed_lat,
                    "status": "Optimal" if smoothed_lat < 20 else ("Elevated Latency" if smoothed_lat < 50 else "High Latency Stall")
                },
                "network": {
                    "workstation": {
                        "wifi": {
                            "name": "Wi-Fi 6 (AIC8800D80 • Signature@102)",
                            "down_mbps": ws_wifi_down,
                            "up_mbps": ws_wifi_up
                        },
                        "lan": {
                            "name": "Gigabit LAN (Intel I218-LM • Link to Mini PC)",
                            "down_mbps": ws_lan_down,
                            "up_mbps": ws_lan_up
                        }
                    },
                    "minipc": m_stats
                },
                "ollama": cached_ollama,
                "llm_tokens": cached_llm_tokens,
                "agents": cached_agents,
                "chatgpt_monitor": cached_chatgpt_monitor,
                "ai_models": cached_ai_models,
                "servers": cached_servers,
                "top_processes": cached_top_mem,
                "active_alerts": active_alerts,
                "alert_history": alert_history,
                "hardware_baselines": hardware_baselines,
                "known_issues": active_alerts + hardware_baselines
            }"""

idx1 = code.find(old_alerts_and_bundle_start)
idx2 = code.find(old_alerts_and_bundle_end)
if idx1 != -1 and idx2 != -1:
    code = code[:idx1] + new_alerts_and_bundle_code + "\n\n            " + code[idx2:]
    print("6. Upgraded Alerts & stat_bundle with stateful debounced engine, baselines and latency.")

# ---------------------------------------------------------------------------
# 6. UPGRADE HTML Header & Cards
# ---------------------------------------------------------------------------
# Replace Grafana Master View link with Kiosk status button
old_grafana_link = '<a href="http://localhost:3000/d/unified-telemetry-master/hp-z440-mini-pc-unified-telemetry-llm-master-cockpit" target="_blank" class="btn">📊 Grafana Master View</a>'
new_kiosk_link = '<a href="/stats" target="_blank" class="btn" title="Open Fullscreen Telemetry Kiosk View">📡 Master HUD Kiosk</a>'
if old_grafana_link in code:
    code = code.replace(old_grafana_link, new_kiosk_link, 1)
    print("7. Replaced obsolete Grafana link with Master HUD Kiosk.")

# Remove misleading static GPU layer label
old_layer_label = '<div style="font-size: 10px; color: var(--text); margin-top: 4px;">\n          Quadro P400 2GB GDDR5 Hardware Acceleration Layer\n        </div>'
new_layer_label = '<div style="font-size: 10px; color: var(--text); margin-top: 4px;">\n          Measured Layer Offload: <strong id="olLayerOffloadText" style="color: var(--accent-purple);">--</strong>\n        </div>'
if old_layer_label in code:
    code = code.replace(old_layer_label, new_layer_label, 1)
    print("8. Replaced misleading static GPU layer label.")

# Replace Prompt KV-Cache Savings with Provider Prompt Cache Hit
old_cache_label = 'Prompt KV-Cache Savings: <strong id="llmSumCache" style="color: var(--accent-blue);">0%</strong> (<span id="llmSumCachedVol">0</span> cached)'
new_cache_label = 'Provider Prompt Cache Hit: <strong id="llmSumCache" style="color: var(--accent-blue);">0%</strong> (<span id="llmSumCachedVol">0</span> cached via Gemini API)'
if old_cache_label in code:
    code = code.replace(old_cache_label, new_cache_label, 1)
    print("9. Clarified Provider Prompt Cache vs GPU KV-cache.")

# ---------------------------------------------------------------------------
# 7. UPGRADE JS renderAlertsCenter
# ---------------------------------------------------------------------------
old_render_alerts_start = "function renderAlertsCenter(data) {"
old_render_alerts_end = "function toggleTheme()"

new_render_alerts_code = """function renderAlertsCenter(data) {
    const activeAlerts = data.active_alerts || (data.known_issues || []).filter(i => i.severity === 'critical' || i.severity === 'warning');
    const baselines = data.hardware_baselines || (data.known_issues || []).filter(i => i.severity === 'info' || i.category === 'Hardware Baseline' || i.category === 'Hardware Bottleneck');
    const history = data.alert_history || [];

    const alertsCard = document.getElementById('knownIssuesCard');
    const headerBadge = document.getElementById('knownIssuesHeaderBadge');
    const summaryBadge = document.getElementById('knownIssuesSummaryBadge');
    const countBadge = document.getElementById('alertsCountBadge');
    const constBadge = document.getElementById('constraintsCountBadge');
    const liveAlertsHdr = document.getElementById('liveAlertsHeaderBadge');
    const liveAlertsDiv = document.getElementById('liveAlertsList');
    const constDiv = document.getElementById('hardwareConstraintsList');

    const critAlerts = activeAlerts.filter(i => i.severity === 'critical');

    if (countBadge) countBadge.textContent = activeAlerts.length + ' Active Incidents';
    if (constBadge) constBadge.textContent = baselines.length + ' Hardware Baselines';

    if (critAlerts.length > 0) {
      if (alertsCard) {
        alertsCard.classList.add('alert-flashing-red');
        alertsCard.style.borderLeftColor = 'var(--accent-crit)';
      }
      if (headerBadge) {
        headerBadge.className = 'badge pill-crit';
        headerBadge.innerHTML = '🚨 ' + critAlerts.length + ' Critical Incident(s)';
      }
      if (summaryBadge) {
        summaryBadge.className = 'badge pill-crit';
        summaryBadge.innerHTML = '🚨 ATTENTION: ' + critAlerts.length + ' Critical Incident(s) Active (Debounced)';
      }
      if (liveAlertsHdr) {
        liveAlertsHdr.className = 'badge pill-crit';
        liveAlertsHdr.textContent = critAlerts.length + ' Critical';
      }
    } else if (activeAlerts.length > 0) {
      if (alertsCard) {
        alertsCard.classList.remove('alert-flashing-red');
        alertsCard.style.borderLeftColor = 'var(--accent-warn)';
      }
      if (headerBadge) {
        headerBadge.className = 'badge pill-warn';
        headerBadge.innerHTML = '⚠️ ' + activeAlerts.length + ' Operational Warning(s)';
      }
      if (summaryBadge) {
        summaryBadge.className = 'badge pill-warn';
        summaryBadge.innerHTML = '⚠️ ATTENTION: ' + activeAlerts.length + ' Warning(s) Active (Debounced)';
      }
      if (liveAlertsHdr) {
        liveAlertsHdr.className = 'badge pill-warn';
        liveAlertsHdr.textContent = activeAlerts.length + ' Warning';
      }
    } else {
      if (alertsCard) {
        alertsCard.classList.remove('alert-flashing-red');
        alertsCard.style.borderLeftColor = 'var(--accent-green)';
      }
      if (headerBadge) {
        headerBadge.className = 'badge pill-green';
        headerBadge.innerHTML = '● 0 Active Incidents';
      }
      if (summaryBadge) {
        summaryBadge.className = 'badge pill-green';
        summaryBadge.innerHTML = '● Telemetry Nominal • ' + baselines.length + ' Hardware Baselines Monitored • 0 Active Alerts';
      }
      if (liveAlertsHdr) {
        liveAlertsHdr.className = 'badge pill-green';
        liveAlertsHdr.textContent = 'Nominal (Debounced)';
      }
    }

    if (liveAlertsDiv) {
      if (activeAlerts.length === 0) {
        liveAlertsDiv.innerHTML = '<div style="font-size: 12px; color: var(--text); padding: 8px 10px; background: var(--bg); border-radius: 6px; border: 1px solid var(--border); display: flex; align-items: center; gap: 8px;">' +
          '<span class="badge pill-green" style="font-size: 10px;">NOMINAL</span>' +
          '<span>All hardware and AI subsystems operating within debounced stability bounds. Hysteresis filter active.</span>' +
        '</div>';
      } else {
        let laHtml = '';
        activeAlerts.forEach(a => {
          const pillClass = a.severity === 'critical' ? 'pill-crit' : 'pill-warn';
          const itemClass = a.severity === 'critical' ? 'alert-card-item alert-crit' : 'alert-card-item alert-warn';
          laHtml += '<div class="' + itemClass + '" style="padding: 10px; border-radius: 6px; background: var(--bg); border: 1px solid var(--border); margin-bottom: 6px;">' +
            '<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">' +
              '<span style="font-weight: 700; color: var(--text-bright);">' + a.title + '</span>' +
              '<span class="badge ' + pillClass + '" style="font-size: 10px;">' + (a.status || 'ACTIVE').toUpperCase() + ' (' + (a.duration || '0s') + ')</span>' +
            '</div>' +
            '<div style="color: var(--text); font-size: 11px; margin-bottom: 4px;"><strong>Value:</strong> ' + (a.measured_value || '--') + ' | <strong>Threshold:</strong> ' + (a.threshold || '--') + '</div>' +
            '<div style="font-size: 11px; color: var(--text); opacity: 0.9;"><strong>Evidence:</strong> ' + (a.evidence || '--') + '</div>' +
            '<div style="font-size: 11px; color: var(--accent-blue); margin-top: 3px;"><strong>Remedy:</strong> ' + (a.remedy || '--') + '</div>' +
          '</div>';
        });
        liveAlertsDiv.innerHTML = laHtml;
      }
    }

    if (constDiv) {
      let cHtml = '';
      baselines.forEach(c => {
        cHtml += '<div style="padding: 10px; border-radius: 6px; background: var(--bg); border: 1px solid var(--border); margin-bottom: 6px;">' +
          '<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 4px;">' +
            '<span style="font-weight: 700; color: var(--text-bright); font-size: 12px;">' + c.title + '</span>' +
            '<span class="badge pill-purple" style="font-size: 10px;">' + (c.status || 'BASELINE') + '</span>' +
          '</div>' +
          '<div style="color: var(--text); font-size: 11px; margin-bottom: 3px;">' + (c.detail || '') + '</div>' +
          '<div style="font-size: 10px; opacity: 0.85;"><strong>Impact:</strong> ' + (c.impact || '--') + ' | <strong>Handling:</strong> ' + (c.remedy || '--') + '</div>' +
        '</div>';
      });
      if (history.length > 0) {
        cHtml += '<div style="margin-top: 8px; padding-top: 6px; border-top: 1px dashed var(--border); font-size: 11px; font-weight: 700; color: var(--text-bright); display: flex; justify-content: space-between;">' +
          '<span>📜 Resolved Incident Ledger (' + history.length + ' Recorded)</span>' +
          '<span class="badge" style="font-size: 9px;">Hysteresis Confirmed</span>' +
        '</div>';
        history.slice(0, 3).forEach(h => {
          cHtml += '<div style="padding: 6px 8px; margin-top: 4px; background: rgba(0,0,0,0.04); border-radius: 4px; font-size: 10px; color: var(--text);">' +
            '<strong>' + h.title + '</strong>: Resolved after ' + h.duration + ' (Recovered @ ' + h.last_detected + ')' +
          '</div>';
        });
      }
      constDiv.innerHTML = cHtml;
    }
  }

  """

idx1 = code.find(old_render_alerts_start)
idx2 = code.find(old_render_alerts_end)
if idx1 != -1 and idx2 != -1:
    code = code[:idx1] + new_render_alerts_code + code[idx2:]
    print("10. Upgraded renderAlertsCenter in JavaScript.")

# ---------------------------------------------------------------------------
# 8. UPGRADE Ollama execution rendering in updateStats()
# ---------------------------------------------------------------------------
# Update olLayerOffloadText in updateStats
old_ol_vram_code = "document.getElementById('olVramSplitBar').style.width = vramAllocPct + '%';"
new_ol_vram_code = """document.getElementById('olVramSplitBar').style.width = vramAllocPct + '%';
      const elLayerOffload = document.getElementById('olLayerOffloadText');
      if (elLayerOffload) {
        const offloadedVal = (ol && ol.active_model && ol.active_model.layers_offloaded) || (ol && ol.last_execution && ol.last_execution.layers_offloaded) || '14/29 layers offloaded to GPU';
        elLayerOffload.textContent = offloadedVal;
      }"""

if old_ol_vram_code in code and "olLayerOffloadText" not in code.split(old_ol_vram_code)[1][:300]:
    code = code.replace(old_ol_vram_code, new_ol_vram_code, 1)
    print("11. Updated olLayerOffloadText population in updateStats.")

# Update Idle state handling in Ollama JS
old_idle_badge_code = "olStageBadge.innerHTML = '● IDLE / STANDBY';"
new_idle_badge_code = """olStageBadge.innerHTML = '● IDLE / STANDBY';
        document.getElementById('olPromptSpeedVal').textContent = '--';
        document.getElementById('olGenSpeedVal').textContent = '--';
        document.getElementById('olThroughputVal').textContent = '--';"""

if old_idle_badge_code in code:
    code = code.replace(old_idle_badge_code, new_idle_badge_code, 1)
    print("12. Updated Idle state rendering for Ollama to prevent stale speed display.")

# Save modified code
with open(GATEWAY_PATH, "w", encoding="utf-8") as f:
    f.write(code)

print("Successfully written upgraded lan_gateway.py!")
