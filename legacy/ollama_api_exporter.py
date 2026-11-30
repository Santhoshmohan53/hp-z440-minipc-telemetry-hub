"""Local Prometheus metrics from Ollama /api/ps & /api/tags, NVIDIA SMI, Loki disk use,
and live runtime inference telemetry parsed from Ollama llama-server logs.
"""
import csv
import json
import os
import re
import subprocess
import threading
import time
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

OLLAMA_PS_URL = "http://127.0.0.1:11434/api/ps"
OLLAMA_TAGS_URL = "http://127.0.0.1:11434/api/tags"
STDERR_LOG = os.path.expanduser(r"~\AppData\Local\Ollama\server.stderr.log")
NVSMI = r"C:\Windows\System32\nvidia-smi.exe"
LOKI_DATA = r"C:\Users\user\Documents\My Workspace\TOOLS\prometheus-3.15.1.windows-amd64\loki\data"
LISTEN = ("127.0.0.1", 9469)
POLL_SECONDS = 15
REASONS = ("sw_thermal", "hw_thermal", "hw_slowdown")
CREATE_NO_WINDOW = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)

p_peval = re.compile(r'prompt eval time =\s*([\d\.]+)\s*ms\s*/\s*(\d+)\s*tokens.*?([\d\.]+)\s*tokens per second')
p_eval = re.compile(r'(?<!prompt )eval time =\s*([\d\.]+)\s*ms\s*/\s*(\d+)\s*tokens.*?([\d\.]+)\s*tokens per second')
p_total = re.compile(r'total time =\s*([\d\.]+)\s*ms\s*/\s*(\d+)\s*tokens')
p_ngen = re.compile(r'tg =\s*([\d\.]+)\s*t/s')
p_pproc = re.compile(r'prompt processing.*?([\d\.]+)\s*tokens per second')
p_idle = re.compile(r'all slots are idle')
p_active = re.compile(r'launch_slot_.*?processing task')
p_model_tmpl = re.compile(r'template selection model=(?:registry\.ollama\.ai/library/)?([^\s]+)')

state = {
    "up": 0,
    "last_scrape": 0.0,
    "models_loaded": [],
    "models_installed": [],
    "gpu": [],
    "loki_disk_bytes": 0,
}
lock = threading.Lock()
last_disk_check = 0.0


class OllamaLogTailer:
    def __init__(self, log_path):
        self.log_path = log_path
        self.lock = threading.Lock()
        self.active_model = "qwen3:0.6b"
        self.inference_active = 0
        self.inference_stage = "idle"  # "idle", "prompt_eval", "eval"
        self.live_token_gen_speed = 0.0
        self.live_prompt_eval_speed = 0.0
        self.last_prompt_eval_speed = 0.0
        self.last_prompt_eval_tokens = 0
        self.last_prompt_eval_ms = 0.0
        self.last_eval_speed = 0.0
        self.last_eval_tokens = 0
        self.last_eval_ms = 0.0
        self.last_total_speed = 0.0
        self.last_total_tokens = 0
        self.last_total_ms = 0.0
        self.prompt_eval_tokens_total = 0
        self.prompt_eval_duration_seconds_total = 0.0
        self.eval_tokens_total = 0
        self.eval_duration_seconds_total = 0.0
        self.inference_tokens_total = 0
        self.inference_duration_seconds_total = 0.0
        self.inference_requests_total = 0
        self.last_activity_time = time.time()
        self.last_file_pos = 0

    def parse_line(self, line):
        m_tmpl = p_model_tmpl.search(line)
        if m_tmpl:
            self.active_model = m_tmpl.group(1).strip()

        if p_active.search(line):
            self.inference_active = 1
            self.inference_stage = "prompt_eval"
            self.last_activity_time = time.time()

        if p_idle.search(line):
            self.inference_active = 0
            self.inference_stage = "idle"
            self.live_token_gen_speed = 0.0
            self.live_prompt_eval_speed = 0.0

        m_proc = p_pproc.search(line)
        if m_proc:
            self.inference_active = 1
            self.inference_stage = "prompt_eval"
            self.live_prompt_eval_speed = float(m_proc.group(1))
            self.last_activity_time = time.time()

        m_gen = p_ngen.search(line)
        if m_gen:
            self.inference_active = 1
            self.inference_stage = "eval"
            self.live_token_gen_speed = float(m_gen.group(1))
            self.last_activity_time = time.time()

        m_pe = p_peval.search(line)
        if m_pe:
            ms, tok, spd = float(m_pe.group(1)), int(m_pe.group(2)), float(m_pe.group(3))
            self.last_prompt_eval_ms = ms
            self.last_prompt_eval_tokens = tok
            self.last_prompt_eval_speed = spd
            self.prompt_eval_tokens_total += tok
            self.prompt_eval_duration_seconds_total += ms / 1000.0
            self.last_activity_time = time.time()

        m_ev = p_eval.search(line)
        if m_ev:
            ms, tok, spd = float(m_ev.group(1)), int(m_ev.group(2)), float(m_ev.group(3))
            self.last_eval_ms = ms
            self.last_eval_tokens = tok
            self.last_eval_speed = spd
            self.eval_tokens_total += tok
            self.eval_duration_seconds_total += ms / 1000.0
            self.last_activity_time = time.time()

        m_tot = p_total.search(line)
        if m_tot:
            ms, tok = float(m_tot.group(1)), int(m_tot.group(2))
            self.last_total_ms = ms
            self.last_total_tokens = tok
            self.last_total_speed = tok / (ms / 1000.0) if ms > 0 else 0.0
            self.inference_tokens_total += tok
            self.inference_duration_seconds_total += ms / 1000.0
            self.inference_requests_total += 1
            self.last_activity_time = time.time()

    def start_tailing(self):
        # 1. Catch up on all historical log lines
        if os.path.exists(self.log_path):
            try:
                with open(self.log_path, "r", encoding="utf-8", errors="ignore") as f:
                    for line in f:
                        self.parse_line(line)
                    self.last_file_pos = f.tell()
            except Exception:
                pass

        # 2. Continuous real-time tail
        while True:
            try:
                if os.path.exists(self.log_path):
                    file_size = os.path.getsize(self.log_path)
                    if file_size < self.last_file_pos:
                        self.last_file_pos = 0  # Truncated or rotated

                    with open(self.log_path, "r", encoding="utf-8", errors="ignore") as f:
                        f.seek(self.last_file_pos)
                        while True:
                            line = f.readline()
                            if not line:
                                break
                            with self.lock:
                                self.parse_line(line)
                        self.last_file_pos = f.tell()

                with self.lock:
                    # Auto-expire active status if idle for > 4 seconds after activity
                    if self.inference_active and time.time() - self.last_activity_time > 4.0:
                        self.inference_active = 0
                        self.inference_stage = "idle"
                        self.live_token_gen_speed = 0.0
                        self.live_prompt_eval_speed = 0.0

            except Exception:
                pass
            time.sleep(0.5)


tailer = OllamaLogTailer(STDERR_LOG)


def poll_ollama():
    global last_disk_check
    while True:
        now = time.time()
        up = 0
        loaded = []
        installed = []
        # 1. Poll /api/ps (running models in VRAM)
        try:
            req_ps = urllib.request.Request(OLLAMA_PS_URL, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req_ps, timeout=5) as resp_ps:
                payload_ps = json.loads(resp_ps.read().decode("utf-8"))
                loaded = payload_ps.get("models", []) or []
                up = 1
        except Exception:
            pass

        # 2. Poll /api/tags (installed models catalog)
        try:
            req_tags = urllib.request.Request(OLLAMA_TAGS_URL, headers={"Accept": "application/json"})
            with urllib.request.urlopen(req_tags, timeout=5) as resp_tags:
                payload_tags = json.loads(resp_tags.read().decode("utf-8"))
                installed = payload_tags.get("models", []) or []
                up = 1
        except Exception:
            pass

        with lock:
            state.update(up=up, last_scrape=now, models_loaded=loaded, models_installed=installed)
            # Synchronize active model name from /api/ps if loaded
            if loaded:
                for mod in loaded:
                    mname = mod.get("name") or mod.get("model") or ""
                    if "embed" not in mname:
                        tailer.active_model = mname
                        break
                else:
                    tailer.active_model = loaded[0].get("name") or loaded[0].get("model") or tailer.active_model

        # 3. Poll NVIDIA SMI
        gpu = []
        try:
            fields = [
                "uuid", "power.draw",
                "clocks_throttle_reasons.sw_thermal_slowdown",
                "clocks_throttle_reasons.hw_thermal_slowdown",
                "clocks_throttle_reasons.hw_slowdown",
            ]
            result = subprocess.run(
                [NVSMI, "--query-gpu=" + ",".join(fields), "--format=csv,noheader,nounits"],
                capture_output=True, text=True, timeout=5, check=True,
                creationflags=CREATE_NO_WINDOW
            )
            for row in csv.reader(result.stdout.splitlines(), skipinitialspace=True):
                if len(row) != len(fields):
                    continue
                item = {"uuid": row[0].strip(), "power": row[1].strip(), "reasons": {}}
                for reason, value in zip(REASONS, row[2:]):
                    item["reasons"][reason] = 1 if value.strip().lower() == "active" else 0
                try:
                    item["power"] = float(item["power"])
                except ValueError:
                    item["power"] = None
                gpu.append(item)
        except Exception:
            pass
        with lock:
            state["gpu"] = gpu

        # 4. Check Loki data disk usage
        if now - last_disk_check >= 60:
            size = 0
            try:
                for root, _, files in os.walk(LOKI_DATA):
                    for filename in files:
                        try:
                            size += os.path.getsize(os.path.join(root, filename))
                        except OSError:
                            pass
            except OSError:
                pass
            with lock:
                state["loki_disk_bytes"] = size
            last_disk_check = now
        time.sleep(POLL_SECONDS)


def label(value):
    return json.dumps(str(value), ensure_ascii=True)


def metrics_text():
    with lock:
        up = state["up"]
        last_scrape = state["last_scrape"]
        loaded = list(state["models_loaded"])
        installed = list(state["models_installed"])
        gpu = list(state["gpu"])
        loki_disk_bytes = state["loki_disk_bytes"]

    with tailer.lock:
        act_model = tailer.active_model
        is_active = tailer.inference_active
        stage = tailer.inference_stage
        live_gen_spd = tailer.live_token_gen_speed
        live_proc_spd = tailer.live_prompt_eval_speed
        last_pe_spd = tailer.last_prompt_eval_speed
        last_ev_spd = tailer.last_eval_speed
        last_tot_spd = tailer.last_total_speed
        pe_tok = tailer.prompt_eval_tokens_total
        pe_dur = tailer.prompt_eval_duration_seconds_total
        ev_tok = tailer.eval_tokens_total
        ev_dur = tailer.eval_duration_seconds_total
        inf_tok = tailer.inference_tokens_total
        inf_dur = tailer.inference_duration_seconds_total
        inf_reqs = tailer.inference_requests_total

    loaded_names = set(item.get("name") or item.get("model") or "" for item in loaded)
    act_lbl = f'{{model={label(act_model)}}}'

    lines = [
        "# HELP ollama_up Whether the Ollama API endpoint was reachable.",
        "# TYPE ollama_up gauge",
        f"ollama_up {up}",
        "# HELP ollama_last_scrape_timestamp_seconds Unix timestamp of the last Ollama API poll.",
        "# TYPE ollama_last_scrape_timestamp_seconds gauge",
        f"ollama_last_scrape_timestamp_seconds {last_scrape:.3f}",
        "# HELP ollama_models_loaded Number of models currently loaded into VRAM/RAM.",
        "# TYPE ollama_models_loaded gauge",
        f"ollama_models_loaded {len(loaded)}",
        "# HELP ollama_models_installed_total Total number of models installed on disk in Ollama catalog.",
        "# TYPE ollama_models_installed_total gauge",
        f"ollama_models_installed_total {len(installed)}",
        "# HELP ollama_installed_model_size_bytes Model disk size and metadata from Ollama catalog.",
        "# TYPE ollama_installed_model_size_bytes gauge",
        "# HELP ollama_model_loaded_status Whether a model is currently loaded in memory (1=loaded, 0=idle).",
        "# TYPE ollama_model_loaded_status gauge",
        "# HELP ollama_model_size_bytes Total model allocation size reported by Ollama /api/ps.",
        "# TYPE ollama_model_size_bytes gauge",
        "# HELP ollama_model_size_vram_bytes Model allocation in GPU VRAM reported by Ollama /api/ps.",
        "# TYPE ollama_model_size_vram_bytes gauge",
        "# HELP ollama_model_size_system_bytes Derived non-VRAM part of model allocation.",
        "# TYPE ollama_model_size_system_bytes gauge",
        "# HELP ollama_model_context_length Context length reported for a loaded model by Ollama /api/ps.",
        "# TYPE ollama_model_context_length gauge",
    ]

    for item in installed:
        name = item.get("name") or item.get("model") or "unknown"
        size = max(0, int(item.get("size") or 0))
        details = item.get("details", {})
        param_size = details.get("parameter_size", "unknown")
        quant = details.get("quantization_level", "unknown")
        family = details.get("family", "unknown")
        fmt = details.get("format", "gguf")

        lbl_str = f'{{model={label(name)},parameter_size={label(param_size)},quant={label(quant)},family={label(family)},format={label(fmt)}}}'
        lines.append(f"ollama_installed_model_size_bytes{lbl_str} {size}")

        is_loaded = 1 if name in loaded_names else 0
        lines.append(f"ollama_model_loaded_status{{model={label(name)}}} {is_loaded}")

    for item in loaded:
        name = item.get("name") or item.get("model") or "unknown"
        labels = "{model=" + label(name) + "}"
        size = max(0, int(item.get("size") or 0))
        vram = max(0, int(item.get("size_vram") or 0))
        context = max(0, int(item.get("context_length") or 0))
        lines.extend((
            f"ollama_model_size_bytes{labels} {size}",
            f"ollama_model_size_vram_bytes{labels} {vram}",
            f"ollama_model_size_system_bytes{labels} {max(0, size - vram)}",
            f"ollama_model_context_length{labels} {context}",
        ))

    # --- Live Runtime Execution Telemetry & Three Core Measurements ---
    lines.extend((
        "# HELP ollama_inference_active Actual runtime inference activity status (1=active executing, 0=idle).",
        "# TYPE ollama_inference_active gauge",
        f"ollama_inference_active{act_lbl} {is_active}",
        "# HELP ollama_inference_stage Actual runtime execution stage: 1 for active stage, 0 otherwise.",
        "# TYPE ollama_inference_stage gauge",
        f'ollama_inference_stage{{model={label(act_model)},stage="idle"}} {1 if stage == "idle" else 0}',
        f'ollama_inference_stage{{model={label(act_model)},stage="prompt_eval"}} {1 if stage == "prompt_eval" else 0}',
        f'ollama_inference_stage{{model={label(act_model)},stage="eval"}} {1 if stage == "eval" else 0}',
        "# HELP ollama_last_prompt_eval_tokens Tokens evaluated in the last prompt evaluation phase.",
        "# TYPE ollama_last_prompt_eval_tokens gauge",
        f"ollama_last_prompt_eval_tokens{act_lbl} {tailer.last_prompt_eval_tokens}",
        "# HELP ollama_last_eval_tokens Output tokens generated in the last completion phase.",
        "# TYPE ollama_last_eval_tokens gauge",
        f"ollama_last_eval_tokens{act_lbl} {tailer.last_eval_tokens}",
        "# HELP ollama_prompt_eval_tokens_per_second Actual prompt evaluation speed in tokens per second from real model execution.",
        "# TYPE ollama_prompt_eval_tokens_per_second gauge",
        f"ollama_prompt_eval_tokens_per_second{act_lbl} {last_pe_spd:.2f}",
        "# HELP ollama_eval_tokens_per_second Actual output generation speed in tokens per second from real model execution.",
        "# TYPE ollama_eval_tokens_per_second gauge",
        f"ollama_eval_tokens_per_second{act_lbl} {last_ev_spd:.2f}",
        "# HELP ollama_inference_throughput_tokens_per_second Actual runtime inference throughput in tokens per second.",
        "# TYPE ollama_inference_throughput_tokens_per_second gauge",
        f"ollama_inference_throughput_tokens_per_second{act_lbl} {last_tot_spd:.2f}",
        "# HELP ollama_live_token_generation_speed Runtime streaming token generation speed in tokens per second during active generation.",
        "# TYPE ollama_live_token_generation_speed gauge",
        f"ollama_live_token_generation_speed{act_lbl} {live_gen_spd:.2f}",
        "# HELP ollama_live_prompt_eval_speed Runtime streaming prompt evaluation speed in tokens per second during prompt processing.",
        "# TYPE ollama_live_prompt_eval_speed gauge",
        f"ollama_live_prompt_eval_speed{act_lbl} {live_proc_spd:.2f}",
        "# HELP ollama_prompt_eval_tokens_total Cumulative actual prompt tokens evaluated by the model.",
        "# TYPE ollama_prompt_eval_tokens_total counter",
        f"ollama_prompt_eval_tokens_total{act_lbl} {pe_tok}",
        "# HELP ollama_prompt_eval_duration_seconds_total Cumulative actual prompt evaluation duration in seconds.",
        "# TYPE ollama_prompt_eval_duration_seconds_total counter",
        f"ollama_prompt_eval_duration_seconds_total{act_lbl} {pe_dur:.3f}",
        "# HELP ollama_eval_tokens_total Cumulative actual generated output tokens by the model.",
        "# TYPE ollama_eval_tokens_total counter",
        f"ollama_eval_tokens_total{act_lbl} {ev_tok}",
        "# HELP ollama_eval_duration_seconds_total Cumulative actual output generation duration in seconds.",
        "# TYPE ollama_eval_duration_seconds_total counter",
        f"ollama_eval_duration_seconds_total{act_lbl} {ev_dur:.3f}",
        "# HELP ollama_inference_tokens_total Cumulative actual total inference tokens processed and generated.",
        "# TYPE ollama_inference_tokens_total counter",
        f"ollama_inference_tokens_total{act_lbl} {inf_tok}",
        "# HELP ollama_inference_duration_seconds_total Cumulative actual active inference runtime in seconds.",
        "# TYPE ollama_inference_duration_seconds_total counter",
        f"ollama_inference_duration_seconds_total{act_lbl} {inf_dur:.3f}",
        "# HELP ollama_inference_requests_total Cumulative actual completed inference requests.",
        "# TYPE ollama_inference_requests_total counter",
        f"ollama_inference_requests_total{act_lbl} {inf_reqs}",
    ))

    # --- Hardware & Infrastructure Metrics ---
    lines.extend((
        "# HELP nvidia_smi_throttle_reasons Whether a selected NVIDIA clocks throttle reason is active.",
        "# TYPE nvidia_smi_throttle_reasons gauge",
        "# HELP nvidia_smi_power_draw_watts NVIDIA SMI board power draw in watts when supported by the GPU.",
        "# TYPE nvidia_smi_power_draw_watts gauge",
    ))
    for item in gpu:
        uuid = label(item["uuid"])
        for reason, active in item["reasons"].items():
            lines.append(f"nvidia_smi_throttle_reasons{{uuid={uuid},reason={label(reason)}}} {active}")
        if item["power"] is not None:
            lines.append(f"nvidia_smi_power_draw_watts{{uuid={uuid}}} {item['power']}")

    lines.extend((
        "# HELP loki_disk_bytes Bytes currently stored under the local Loki data directory.",
        "# TYPE loki_disk_bytes gauge",
        f"loki_disk_bytes {loki_disk_bytes}",
    ))
    return "\n".join(lines) + "\n"


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/-/healthy":
            body = b"healthy\n"
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        if self.path != "/metrics":
            self.send_error(404)
            return
        body = metrics_text().encode("utf-8")
        self.send_response(200)
        self.send_header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, fmt, *args):
        pass


if __name__ == "__main__":
    threading.Thread(target=tailer.start_tailing, daemon=True).start()
    threading.Thread(target=poll_ollama, daemon=True).start()
    ThreadingHTTPServer(LISTEN, Handler).serve_forever()
