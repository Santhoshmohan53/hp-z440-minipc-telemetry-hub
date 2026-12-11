# Active Telemetry System Consolidation (End-to-End)

Verified snapshot of the currently active telemetry pipeline, scripts, database schema, correlation/RCA engine, frontend, and physical hardware inventory.

## 1. End-to-End Architecture

```text
HP Z440 Workstation (192.168.137.1)
  └─ core/z440_telemetry_pusher.py (pythonw.exe, 1 Hz HTTP keep-alive POST)
       │  POST http://192.168.137.50:8085/api/ingest/workstation
       ▼
Mini PC Edge Hub (192.168.137.50:8085)
  └─ telemetry-capture.service -> /home/ghost_mini/telemetry_capture/telemetry_collector.py
       │  (exact match to core/minipc_telemetry_collector.py)
       ├─► SQLite WAL Writer -> /home/ghost_mini/telemetry_capture/hub_telemetry.db
       ├─► Analytics Engine  -> compute_correlations() (Pearson r), compute_baselines(), Alert/RCA
       ├─► SSE / REST API    -> /api/telemetry/stream, /api/telemetry, /api/correlations, /api/baselines, /api/alerts, /api/history
       └─► Static UI         -> dist/ (built from src/ via Vite)
```

Optional Express/Vite BFF (`server.ts`) proxies `/api/telemetry/*` and incident mutations to `TELEMETRY_COLLECTOR_URL` and provides opt-in Gemini forecast endpoints. Legacy standalone HTML dashboards (`core/dashboard.html`, `core/hub_3d.html`, `core/master_hud.html`) and pre-`bc128f5` audit documents in `docs/audit/` are **superseded** by the authoritative Vite React build (`src/` -> `dist/`) served by `core/minipc_telemetry_collector.py` on `:8085`.

### Authentication & Network Security Architecture
- **Network Binding & Allowlist**: `core/minipc_telemetry_collector.py` defaults to `127.0.0.1:8085` (overridden to `192.168.137.50` in `telemetry-capture.service.d/override.conf`) and restricts `ALLOWED_NETWORKS` to `127.0.0.0/8,192.168.137.0/24` (configurable via `TELEMETRY_ALLOWED_CIDRS`). CORS is restricted to `ALLOWED_ORIGINS` (never `*`).
- **Ingest Authentication**: `POST /api/ingest/workstation` enforces `Authorization: Bearer <TELEMETRY_INGEST_TOKEN>` when configured.
- **Administrative Mutations**: `PATCH /api/incidents/:id` and `POST /api/incidents/silence-all-info` enforce `TELEMETRY_ADMIN_TOKEN` on the collector. Browser clients never hold `TELEMETRY_ADMIN_TOKEN` (no `sessionStorage`/`localStorage` secret); authenticated admin mutations are routed through the server-side proxy (`server.ts`), which injects `process.env.TELEMETRY_ADMIN_TOKEN`.

---

## 2. Active Files & Scripts

| Component | Host | Path | Role |
| :--- | :--- | :--- | :--- |
| **1 Hz Workstation Pusher** | HP Z440 | `core/z440_telemetry_pusher.py` | Active `pythonw.exe` daemon; collects CPU/RAM/Disk/Net via Win32 ctypes, GPU via NVML, optional HWiNFO shared memory (`Global\HWiNFO_SENS_SM2`), and `llama.cpp` (`:8089`) metrics; pushes 1 Hz JSON to `:8085/api/ingest/workstation`. |
| **Pull-Only Sensor Exporter** | HP Z440 | `core/z440_sensor_exporter.py` | Stateless HTTP exporter (port `8110`) for deep diagnostics (PCIe/BAR1, Win32 commit, PDH VRAM, WHEA, AI ports, token ledger). |
| **Mini PC Collector & Hub** | Mini PC | `core/minipc_telemetry_collector.py` | Deployed to `/home/ghost_mini/telemetry_capture/telemetry_collector.py` (`telemetry-capture.service`); ingests Z440 frames, collects Mini PC metrics, runs SQLite WAL writer, correlation/baseline/alert engines, SSE stream, and serves `dist/`. |
| **Deployment Script** | HP Z440 | `scripts/deploy_realtime_hub.py` | Deploys `core/minipc_telemetry_collector.py` + `dist/` to Mini PC via SSH/SFTP, restarts `telemetry-capture.service`, and launches `core/z440_telemetry_pusher.py` detached. |
| **BFF / API Proxy** | HP Z440 / Dev | `server.ts` | Express server proxying `/api/telemetry/*`, normalizing payloads, managing incident overrides, and serving Vite/static frontend. |
| **Frontend Views & Contracts** | Build -> `dist/` | `src/App.tsx`, `src/contracts/telemetryApiContract.ts`, `src/views/*`, `src/components/*` | React + TypeScript + Tailwind UI including `CorrelationRcaView.tsx`, `MasterCommandCentreView.tsx`, `AlertsIncidentsView.tsx`, `BaselinesHistoryView.tsx`, etc. |
| **Database Schema** | Mini PC | `docs/db_schema.sql` | Canonical DDL for `/home/ghost_mini/telemetry_capture/hub_telemetry.db`. |

---

## 3. Active Database (`hub_telemetry.db`)

- **Live Path**: `/home/ghost_mini/telemetry_capture/hub_telemetry.db` (Mini PC, SQLite WAL mode, ~17 MB).
- **Schema**: `docs/db_schema.sql`
- **Verified Live Table Row Counts (2026-12-04)**:
  - `snapshots`: 69,754 rows
  - `telemetry_samples`: 22,488 rows
  - `saved_chats`: 4,759 rows
  - `events`: 817 rows
  - `alerts_history`: 456 rows

---

## 4. Correlation & RCA Pipeline

1. **Backend (`core/minipc_telemetry_collector.py` -> `compute_correlations()`)**:
   - Cached 15s (`_cached_corr`).
   - Queries up to 240 rows from `snapshots` over the trailing 1-hour window for `cpu_pct`, `ram_pct`, `gpu_util_pct`, `gpu_temp`, `io_total_mbs`.
   - Computes pairwise Pearson correlation coefficient ($r \in [-1, 1]$), classifies strength (`STRONG` $|r| \ge 0.7$, `MODERATE` $|r| \ge 0.4$, `WEAK` $< 0.4$) and direction (`POSITIVE`/`NEGATIVE`), and returns top 8 pairs sorted by $|r|$ via `/api/correlations` and `/api/telemetry/correlations`.
2. **Proxy (`server.ts`)**:
   - Proxies `/api/telemetry/correlation` to the collector.
3. **Frontend (`src/views/CorrelationRcaView.tsx`)**:
   - Renders live Pearson correlation pairs and alert-driven RCA findings from `/api/telemetry/alerts` and `/api/telemetry/correlation`.

---

## 5. Verified Physical Hardware Inventory (No Virtual/Simulated Devices)

### Node 1: HP Z440 Workstation (`192.168.137.1`)
- **System / Chassis**: Hewlett-Packard HP Z440 Workstation (`x64-based PC`)
- **Motherboard / BIOS**: Hewlett-Packard `212B` (v1.01) | BIOS `M60 v02.62` (2024-01-04)
- **CPU**: Intel Xeon E5-1650 v4 @ 3.60 GHz (6 cores / 12 logical processors, Socket `CPU0`)
- **RAM**: 32 GB (4 x 8 GB Hynix DDR4-2133 ECC RDIMM: `HMA41GR7MFR4N-TF` in `CPU0-DIMM1`/`CPU0-DIMM8`, `HMA41GR7AFR4N-TF` in `CPU0-DIMM3`/`CPU0-DIMM6`)
- **GPU**: NVIDIA Quadro P400 (2 GB VRAM, PCI `VEN_10DE&DEV_1CB3`, Driver `32.0.15.8299`)
- **Physical Storage**:
  - `SanDisk SD7SB2Q512G1001` — 476.94 GB SATA SSD (Healthy)
  - `KINGSTON RBUSC180S37128GJ` — 119.24 GB SATA SSD (Healthy)
- **Physical Network Adapters**:
  - `Intel(R) Ethernet Connection (2) I218-LM` — 1 Gbps (`18-60-24-93-A6-3D`, Up)
  - `AIC8800D80 USB WiFi` (`USB\VID_368B&PID_8D83`) — 390 Mbps (`68-15-79-0F-1E-44`, Up)
- **Monitors**:
  - `DELL P2319H` (Serial `12RRBH3`)
  - `HKC E2412F`
- **Physical USB Peripherals**:
  - `Realtek Bluetooth 5.3 Adapter` (`USB\VID_0BDA&PID_A725`)
  - `Generic SuperSpeed USB Hub` (`USB\VID_0451&PID_8140`)
  - `USB Input Device` (`USB\VID_25A7&PID_FA61`, 2.4G receiver/HID)

### Node 2: Mini PC Edge Hub (`192.168.137.50`)
- **System**: OEM `YV16`
- **CPU**: Intel Celeron J1900 @ 1.99 GHz (4 cores / 4 threads, 1 socket)
- **RAM**: 7.7 GiB physical RAM (6.1 GiB swap)
- **GPU (Integrated)**: Intel Atom Z36xxx/Z37xxx Series Graphics & Display
- **Physical Storage**: `Winconway SSD 128GB` (`sda`, 119.2 GB SATA SSD)
- **Physical Network & USB**:
  - `Realtek RTL8111/8168/8211/8411` PCIe Gigabit Ethernet (`enp1s0`, `00:e0:0e:01:84:97`, Up)
  - `Realtek RTL8188EUS` 802.11n USB Wi-Fi (`USB\VID_0BDA:8179`)
  - `Edimax EW-7611ULB` 802.11b/g/n + Bluetooth 4.0 USB Adapter (`USB\VID_7392:a611`)
  - `Genesys Logic` USB 2.0 Hub (`USB\VID_05e3:0608`)
  - `MosArt` 2.4G Input Device (`USB\VID_062a:385a`)
  - `QinHeng CH340` USB Serial Converter (`USB\VID_1a86:7523`)
