# 02 — Telemetry Inventory

| Metric | Source | Collector | Interval / Cache | Unit | Validation Status | Display Location |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| WS CPU % & Per-Core % | `psutil.cpu_percent(interval=None, percpu=True)` | `z440_sensor_exporter.py` | On-poll (no min window) | `%` | **FAIL** (intermittent `0.0%`) | WS CPU card + 12-core grid |
| WS CPU Freq | `psutil.cpu_freq()` | `z440_sensor_exporter.py` | On-poll | `MHz` | **PASS** (`3601.0` MHz) | WS CPU subtext |
| WS Physical RAM | `psutil.virtual_memory()` | `z440_sensor_exporter.py` | On-poll | `GB`, `%` | **PASS** (`12.80/31.92 GB`, `40.1%`) | WS RAM card |
| WS Commit / Cache / Kernel | Win32 `GetPerformanceInfo` | `z440_sensor_exporter.py` | On-poll | `GB`, `%`, count | **PASS** (note: `SystemCache` overlaps `Available`) | Deep Hardware row |
| WS GPU Temp/Util/VRAM/PCIe/BAR1 | `nvidia-smi` + `-q -d MEMORY` | `z440_sensor_exporter.py` | `30s` cache | `°C`, `%`, `MiB`, Gen/x | **PASS** (note: `power_w` N/A on P400) | WS GPU card + Deep HW |
| WS VRAM Per-Process | Windows PDH `\GPU Process Memory(*)\Dedicated Usage` | `z440_sensor_exporter.py` | `60s` cache | `MB` | **PARTIAL** (sum `2225.3 MB` > `2048 MB` physical VRAM) | Per-Process VRAM table |
| WS Storage (`C:\` + I/O) | `psutil.disk_usage("C:\\")` + `disk_io_counters()` | `z440_sensor_exporter.py` | On-poll | `GB`, `%`, `MB/s` | **PARTIAL** (`G:\` and `T:\` omitted) | WS Storage card |
| WS Network (`Wi-Fi 6`, `Ethernet`, `Tailscale`) | `psutil.net_io_counters(pernic=True)` | `z440_sensor_exporter.py` | On-poll delta | `Mbps`, `bytes` | **PARTIAL** (Tailscale speed `4294` bogus; DB sums Wi-Fi+Eth) | Network table |
| WS Reliability (WHEA, Throttle, Pages/s, SMB) | PowerShell `Get-WinEvent`, `Get-Counter`, TCP `:445`, `Z:\` | `z440_sensor_exporter.py` | `300s` cache | count, `pg/s`, `ms` | **PASS** (blocks poll for `2359 ms` when cold) | Deep Hardware row |
| WS AI Ports & `llama.cpp` | TCP connect + HTTP `:8089` `/props`, `/slots`, `/metrics` | `z440_sensor_exporter.py` | On-poll | `ms`, `tok/s`, `%` | **FAIL** (`tok/s` shows lifetime avg while sleeping) | Services + AI Workload |
| WS Token Ledger | SQLite RO `token_consumption.db` | `z440_sensor_exporter.py` | `60s` cache | turns, tokens, `$` | **PASS** | Token Ledger card |
| WS HWiNFO64 | `HWiNFOReader` (SHM / Registry VSB / CSV) | `z440_sensor_exporter.py` | On-demand (`hwinfo=1`) | `°C`, `RPM`, etc. | **OFF** (`available: false`) | HWiNFO badge & Dev table |
| MiniPC CPU % | `/proc/stat` delta | `MiniPCCollector` | On-poll (5s/30s) | `%` | **PASS** (first sample `0.0` instead of `None`) | MiniPC CPU card |
| MiniPC Temp / RAM / Disk / Net | `/sys/class/thermal`, `/proc/meminfo`, `statvfs("/")`, `/proc/net/dev` | `MiniPCCollector` | On-poll (5s/30s) | `°C`, `GB`, `%`, `Mbps` | **PASS** | MiniPC cards + Net table |
