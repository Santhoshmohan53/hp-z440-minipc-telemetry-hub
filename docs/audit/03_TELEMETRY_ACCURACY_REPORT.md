# 03 — Telemetry Accuracy Report

## 1. CPU Telemetry — **FAIL**
- **Verified Defect:** `:8110/api/sensors` intermittently returns `cpu.usage_pct = 0.0` and `per_core_pct = [0.0]*12`.
- **Evidence:**
  - Live 6-poll test (`1.1s` intervals): `0.0%, 7.5%, 0.0%, 10.4%, 0.0%, 8.1%`.
  - Live 4-poll test (`1.2s` intervals): `0.0%, 8.3%, 0.0%, 0.0%`.
  - MiniPC `hub_telemetry.db`: `422` of the last `500` stored samples (`84.4%`) have `ws_cpu_pct = 0.0`.
  - Independent `psutil` 1s measurement on workstation: `1.1%`–`6.7%` (non-zero across cores).
- **Root Cause:** `z440_sensor_exporter.py:490` calls `psutil.cpu_percent(interval=None, percpu=True)` on-demand per HTTP request without a dedicated background sampling interval or minimum delta guard.

## 2. RAM & Memory Telemetry — **PASS (with interpretation note)**
- **Evidence:** Independent `psutil.virtual_memory()` (`31.92 GB` total, `12.79 GB` used, `19.12 GB` available, `40.1%`, `swap 4.1%`) matches `:8110` (`31.92 GB`, `12.80 GB`, `19.12 GB`, `40.1%`, `swap 4.1%`).
- **Note:** `system_cache_gb` (`19.27 GB`) from Win32 `GetPerformanceInfo` overlaps `available_gb` (`19.12 GB`) and is not double-counted in `used_gb`.

## 3. GPU Telemetry — **PARTIAL**
- **Framebuffer & Thermal/PCIe:** `nvidia-smi` matches `:8110` (`Quadro P400`, `38–39°C`, `1765–1793 / 2048 MiB`, `Gen1/3 x4/16 Idle ASPM`, `BAR1 2/256 MB`, `power_w: null` `[N/A]`).
- **Per-Process VRAM Attribution Defect:** Windows PDH `\GPU Process Memory(*)\Dedicated Usage` top-8 processes sum to `2225.3 MB` (`llama-server.exe 864.8 + dwm.exe 749.3 + explorer.exe 268.4 + chrome.exe 143.4 + Telegram.exe 90.9 + ...`), exceeding `2048 MB` physical VRAM because WDDM dedicated memory budget includes virtualized/paged allocations rather than strictly resident framebuffer bytes.

## 4. Storage Telemetry — **PARTIAL**
- `C:\` matches `psutil.disk_usage("C:\\")` (`475.95 GB`, `234.53 GB` free, `50.7%`).
- **Gap:** `G:\` (`475.95 GB`, `53.2%`) and `T:\` (`119.23 GB`, `57.5%`) are not collected or displayed. `disk_io_counters()` aggregates all physical disks and divides by `1_048_576` (MiB/s) while naming fields `read_mbps`/`write_mbps`.

## 5. Network Telemetry — **PARTIAL**
- `Wi-Fi 6`, `Ethernet`, and `Tailscale` are tracked independently with monotonic `dt` byte deltas.
- **Defects:** `Tailscale` reports `speed_mbps: 4294` (bogus WMI/adapter placeholder). `hub_telemetry.db` sums `Wi-Fi 6 + Ethernet` into `ws_net_down`/`ws_net_up`, conflating local `192.168.137.1` exporter traffic with WAN traffic.

## 6. MiniPC Telemetry — **PASS**
- Independent 1s `/proc/stat` measurement (`0.3%`) and `/sys/class/thermal` (`38.0°C`, `39.0°C`) are consistent with `MiniPCCollector` (`0.0–6.8%`, `38.0°C`). First sample after startup returns `0.0` instead of `None`.
