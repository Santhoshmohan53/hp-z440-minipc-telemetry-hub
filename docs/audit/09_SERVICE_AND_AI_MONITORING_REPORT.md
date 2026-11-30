# 09 — Service, AI Workload & HWiNFO Monitoring Report

## 1. Service Inventory & Expected Availability
`z440_sensor_exporter.py:47-57` probes 9 ports with `timeout=0.2s` and treats all identically (`UP`/`DOWN` with no criticality or startup-mode classification):

| Service | Port | Live State | Observed Process | Classification Gap |
| :--- | :--- | :--- | :--- | :--- |
| `llama_chat` | `127.0.0.1:8089` | **UP** | `llama-server.exe` (PID `14804`) | Core inference |
| `llama_embed` | `127.0.0.1:8087` | **DOWN** | Not running | Optional/on-demand; triggers 200ms TCP timeout |
| `whisper_stt` | `0.0.0.0:8095` | **UP** | `python.exe whisper_service.py` (PID `6660`) | Active |
| `inference_api` | `127.0.0.1:8099` | **UP** | `python.exe engine\inference_api.py` (PID `14668`) | Active |
| `ollama` | `127.0.0.1:11434` | **DOWN** | Not running | Optional/stopped; triggers 200ms TCP timeout |
| `memory_mcp` | `127.0.0.1:8001` | **UP** | `pythonw.exe memory_server.py` (PID `7288`) | Active |
| `system_mcp` | `127.0.0.2:8002` | **UP** | `pythonw.exe system_server.py` (PID `5704`) | Active |
| `media_harvester` | `0.0.0.0:8120` | **UP** | `python.exe server.py` (PID `13768`) | Active |
| `comfyui` | `127.0.0.1:8188` | **DOWN** | Not running | Optional/on-demand; triggers 200ms TCP timeout |

## 2. AI Inference Monitoring (`ws.llama`) — **FAIL**
- **Verified Defect:** `/api/status` reports `is_sleeping: True`, `slots_active: 0`, `requests_processing: 0`, while simultaneously reporting `prompt_tok_s: 178.8` and `gen_tok_s: 27.2`.
- **Root Cause:** `z440_sensor_exporter.py:457-462` divides lifetime cumulative Prometheus counters (`llamacpp:prompt_tokens_total / llamacpp:prompt_seconds_total` and `tokens_predicted_total / tokens_predicted_seconds_total`) and presents them without distinguishing **lifetime average** from **current live throughput**.

## 3. HWiNFO Integration — **OFF (OPTIONAL / ENABLE IF THERMAL/FAN/POWER NEEDED)**
- **Verified State:** `HWiNFO64.exe` (PID `12224`) is running on the workstation, but `HWiNFOReader.read()` returns `available: false, source: "unavailable"` because all 3 read paths (`Global\HWiNFO_SENS_SM2` shared memory, `HKCU\Software\HWiNFO64\VSB` registry, `C:\Program Files\HWiNFO64\*.csv`) are inactive/unconfigured.
- **Missing Metrics Due to HWiNFO OFF:** CPU package/core temperatures, Xeon CPU package power (W), chassis/CPU fan RPMs, SSD temperatures, and `TjMax` thermal margin (`hw-throttle` currently shows `-- margin`).
- **Recommendation:** **ENABLE** (specifically HWiNFO64 Shared Memory Support or Registry VSB) if CPU thermal margin, fan RPMs, and package power are desired, as Windows/psutil cannot read Xeon E5-1650 v4 core temps natively.
