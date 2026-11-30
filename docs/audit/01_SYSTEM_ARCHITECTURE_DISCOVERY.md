# 01 — System Architecture Discovery

**Audit ID:** Z440-UTH-FULL-SYSTEM-AUDIT-001  
**Gate:** Gate 0 / Gate 1 (Read-Only)  
**Date:** 2026-11-29

## 1. Confirmed Hosts & Hardware
### Workstation (`DESKTOP-74DM2T1`)
- **Model:** HP Z440 Workstation
- **OS:** Microsoft Windows 11 Pro (`10.0.26200`, Build `26200`)
- **CPU:** Intel Xeon E5-1650 v4 @ `3.60GHz` (`6` physical cores, `12` logical processors, `3601` MHz max/current reported)
- **RAM:** `34,271,903,744` bytes (`31.92 GiB` usable; 4x 8GB DDR4-2133 ECC Registered reported in exporter metadata)
- **GPU:** NVIDIA Quadro P400 (`2048 MiB` VRAM, driver `582.99`, PCIe Gen3 x16 max / Gen1 x4 idle)
- **Storage (Physical):** `SanDisk SD7SB2Q512G1001` (`512 GB` SSD, Healthy/OK), `KINGSTON RBUSC180S37128GJ` (`128 GB` SSD, Healthy/OK)
- **Logical Volumes:** `C:\` (`475.95 GB`, `50.7%` used), `G:\` (`475.95 GB` FAT32, `53.2%` used), `T:\` (`119.23 GB` NTFS, `57.5%` used)
- **Network:** `Ethernet` (`192.168.137.1/24`, 1000 Mbps), `Wi-Fi 6` (`192.168.10.110/24`, 308 Mbps), `Tailscale` (`100.101.193.12/32`)

### Hub (`Minipc`)
- **OS:** Debian GNU/Linux 13 (`trixie`), kernel `6.12.107+deb13-amd64` x86_64
- **CPU:** Intel Celeron J1900 @ `1.99GHz` (`4` cores / `4` threads)
- **RAM:** `7.7 GiB` (`2.0 GiB` used, `5.7 GiB` available; `6.1 GiB` swap)
- **Storage:** `/dev/sda1` (`111G`, `14G` used, `92G` avail, `13%`)
- **Network:** `enp1s0` (`192.168.137.50/24`), `wlxc025e9176bb5` (`192.168.10.132/24`)

## 2. Project & Runtime Locations
- **Workstation Repo:** `c:\Users\user\Documents\My Workspace\Telemmetry Hub Upgrades\`
  - `core\z440_sensor_exporter.py` (`29,915` bytes) — running as `pythonw.exe` PID `19956` on `0.0.0.0:8110`
  - `core\minipc_unified_hub.py` (`29,930` bytes) — matches MiniPC `/home/ghost_mini/telemetry_capture/telemetry_collector.py` (`29,930` bytes)
  - `core\dashboard.html` (`67,565` bytes) — matches MiniPC `/home/ghost_mini/telemetry_capture/dashboard.html` (`67,565` bytes)
- **MiniPC Service:** `telemetry-capture.service` (systemd user unit, `active (running)`, PID `5468`, `19.2M` cgroup memory) listening on `0.0.0.0:8085`.

## 3. End-to-End Data Flow
1. **Workstation Collection (`:8110`):** Pull-only `ThreadingHTTPServer` (`SensorCollector.collect(include_hwinfo=True)`). Reads `psutil` (CPU, RAM, `C:\` disk, NICs, top 10 processes), Win32 `GetPerformanceInfo`, cached `nvidia-smi` (30s TTL), cached PDH VRAM per-process (60s TTL), cached EventLog/SMB `:445` (300s TTL), cached `token_consumption.db` (60s TTL), parallel TCP port probes (9 AI/service ports), `llama-server` `:8089` HTTP (`/props`, `/slots`, `/metrics`), and on-demand `HWiNFOReader`.
2. **MiniPC Collection (`MiniPCCollector`):** Reads `/proc/stat`, `/sys/class/thermal/thermal_zone{0,1}/temp`, `/proc/meminfo`, `os.statvfs("/")`, `/proc/net/dev`, `/proc/self/statm`.
3. **Polling & Aggregation (`HubEngine`):** Polls `http://192.168.137.1:8110/api/sensors?hwinfo=1` (`timeout=4.0s`) every `30.0s` idle or `5.0s` when SSE `/api/stream` viewers > 0.
4. **Alerting & Health (`AlertIncidentEngine`):** Evaluates thresholds with `10.0s` hysteresis recovery gate; deducts `-20` (critical) / `-10` (warning) from `100` for `ACTIVE` alerts.
5. **Storage (`hub_telemetry.db`):** SQLite WAL (`telemetry_samples`, `saved_chats`, `alerts_history`), 30-day retention prune.
6. **API & UI (`:8085`):** Serves `dashboard.html`, `/api/status`, `/api/stream` (SSE), `/api/history`, `/api/correlations`, `/api/alerts`, `/api/operations`, `/api/config`, `/api/chats`, `/api/save_chat`.
