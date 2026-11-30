# 07 — Collector Performance Report

## 1. Measured Per-Collector Latencies (`z440_sensor_exporter.py`)
Measured directly on `DESKTOP-74DM2T1` via `time.perf_counter()`:

| Collector / Stage | Source | Cold Duration (ms) | Cached Duration (ms) | Cache TTL | Execution Mode |
| :--- | :--- | ---: | ---: | :--- | :--- |
| `_read_reliability` | PowerShell `Get-WinEvent` + `Get-Counter` + TCP `:445` | **2,359.20** | 0.00 | 300s | Synchronous under `_lock` |
| `_read_vram_per_process` | PowerShell `Get-Counter` GPU Process Memory | **1,917.09** | 0.00 | 60s | Synchronous under `_lock` |
| `_top_processes` | `psutil.process_iter` | **380.46** | Uncached | None | Synchronous every poll |
| `_probe_ports` | TCP connect x9 (`ThreadPoolExecutor`) | **209.25** | Uncached | None | Parallel 200ms timeout |
| `_read_gpu` | `nvidia-smi` x2 subprocesses | **160.46** | 0.00 | 30s | Synchronous under `_lock` |
| `_read_token_ledger` | SQLite RO `token_consumption.db` | **51.14** | 0.00 | 60s | Synchronous under `_lock` |
| `_probe_llama_metrics` | HTTP `:8089` `/props`, `/slots`, `/metrics` | **30.82** | Uncached | None | Synchronous every poll |

## 2. Bottleneck & Overhead Analysis
- **Warm Poll:** `top_processes` (`380.5 ms`) + `ports` (`209.3 ms`) + `llama` (`30.8 ms`) + HTTP/JSON ≈ `638–686 ms` (observed in `/api/status`).
- **Cold Poll Spike:** When `reliability` (`2359 ms`) and `vram_proc` (`1917 ms`) expire together, synchronous execution under `self._lock` exceeds `4,900 ms`, breaching the MiniPC's `4.0s` HTTP timeout (`_fetch_workstation`).
- **Monitoring Resource Overhead:**
  - Workstation exporter (`PID 19956`): lightweight pull-only `pythonw.exe` (spikes CPU briefly during PowerShell spawns).
  - MiniPC hub (`PID 5468`): `19.2 MB` cgroup memory (`33.0 MB` RSS reported), `~1%` CPU on J1900.
- **Recommended Isolation Design:** Move `reliability`, `vram_proc`, `gpu`, and `top_processes` to non-blocking background refresh threads (or stale-while-revalidate caches) so `/api/sensors` never blocks on PowerShell/subprocess execution.
