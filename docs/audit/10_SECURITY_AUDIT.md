# 10 — Security & Operational Safety Audit

## 1. Network Exposure & Bindings
- **Workstation Exporter (`z440_sensor_exporter.py`):** Binds `0.0.0.0:8110` (exposed on `Ethernet 192.168.137.1`, `Wi-Fi 6 192.168.10.110`, and `Tailscale 100.101.193.12`), rather than restricting to the point-to-point MiniPC link `192.168.137.1`.
- **MiniPC Hub (`telemetry_collector.py`):** Binds `0.0.0.0:8085` (exposed on both `enp1s0 192.168.137.50` and `wlxc025e9176bb5 192.168.10.132`).
- **Other Workstation Listeners:** `0.0.0.0:8095` (`whisper_service.py`), `0.0.0.0:8120` (`MediaHarvester`), `0.0.0.0:8097` (`open-webui`).

## 2. Authentication, Access Control & CORS — **FAIL**
- **Zero Authentication:** Neither `:8085` nor `:8110` enforces authentication or API tokens.
- **Unauthenticated Mutating Endpoints:** `POST /api/config` (modifies alert thresholds and writes `hub_config.json`) and `POST /api/save_chat` (writes JSON files to `CHAT_ARCHIVE_DIR` and inserts into SQLite) on `:8085` are unauthenticated.
- **Permissive CORS:** Both `:8110` and `:8085` set `Access-Control-Allow-Origin: *` on JSON responses, allowing any browser tab on any origin to read telemetry or mutate `/api/config` if reachable.

## 3. Secrets & Credentials in Repository — **HIGH RISK**
- **Verified Defect:** `scripts/run_mini_cmd.py` contains a hardcoded plaintext SSH password for `ghost_mini@192.168.137.50` (not reproduced here). Recommend migrating to SSH key-based auth and removing plaintext credentials from scripts.
