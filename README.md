# HP Z440 Workstation & Mini PC Master Telemetry Hub

Unified local telemetry, diagnostics, and observability hub for the **HP Z440 Workstation** and **Mini PC** node. This public repository contains the active backend collectors, workstation pusher, AI diagnostics module, React/Vite 13-view dashboard, test suite, and full engineering audit trail for review.

---

## Architecture Overview

| Layer | Path | Role |
| :--- | :--- | :--- |
| **Workstation Pusher (Z440)** | [`core/z440_telemetry_pusher.py`](core/z440_telemetry_pusher.py) | Streams HP Z440 metrics with LibreHardwareMonitor HTTP reader and HWiNFO VSB fallback |
| **Mini PC Collector / API** | [`core/minipc_telemetry_collector.py`](core/minipc_telemetry_collector.py) | Central collector, SQLite storage, alert/health engine, Spearman/$n_{\text{eff}}$/lag statistics, and HTTP/SSE API |
| **AI Diagnostics** | [`core/ai_diagnostics.py`](core/ai_diagnostics.py) | Diagnostic analysis and reporting helpers for hub telemetry |
| **BFF / Dev Server** | [`server.ts`](server.ts) | Express proxy/BFF server for the React frontend |
| **Frontend Dashboard** | [`src/`](src/) | React 19 + Vite 8 + Tailwind CSS v4 dashboard with 13 operational views |
| **Automated Tests** | [`tests/`](tests/) | 7 gate test modules (`test_gate1`–`test_gate7`) covering integrity, probes, AI/history, RCA/security, LHM/stats, and consistency |
| **Deployment Scripts** | [`scripts/`](scripts/) | Deployment, startup, and LHM scheduled task scripts (including `setup_lhm_task.ps1`, `deploy_realtime_hub.py`) |
| **Legacy / Prior Core** | [`core/lan_gateway.py`](core/lan_gateway.py), [`core/master_hud.html`](core/master_hud.html), [`core/minipc_unified_hub.py`](core/minipc_unified_hub.py), [`legacy/`](legacy/) | Earlier monolithic gateway, unified hub, and HTML dashboards retained for reference |

### Dashboard Views (`src/views/`)
- `MasterCommandCentreView.tsx`
- `HardwareThermalView.tsx`
- `CpuGpuView.tsx`
- `StorageDiskView.tsx`
- `NetworkOsView.tsx`
- `MemoryRetrievalView.tsx`
- `AiInferenceView.tsx`
- `AgentsWorkflowsView.tsx`
- `RuntimeApiView.tsx`
- `AppsServicesView.tsx`
- `AlertsIncidentsView.tsx`
- `CorrelationRcaView.tsx`
- `BaselinesHistoryView.tsx`

---

## Latest Review Summary & Audit Trail

- **Latest Review Summary (2026-12-21)**: [`docs/audit/18_REVIEW_SUMMARY_2026-12-21.md`](docs/audit/18_REVIEW_SUMMARY_2026-12-21.md)
- **Master System Dossier & Audit**: [`docs/MASTER_SYSTEM_DOSSIER_AND_AUDIT.md`](docs/MASTER_SYSTEM_DOSSIER_AND_AUDIT.md)
- **Gate 4 & 5 Validation Report**: [`docs/audit/17_GATE4_5_VALIDATION_REPORT.md`](docs/audit/17_GATE4_5_VALIDATION_REPORT.md)
- **Gate 5A Live Consistency Report**: [`docs/audit/GATE5A_LIVE_CONSISTENCY_REPORT.md`](docs/audit/GATE5A_LIVE_CONSISTENCY_REPORT.md)
- **Full Audit Report Index**: [`docs/audit/`](docs/audit/) (`01_SYSTEM_ARCHITECTURE_DISCOVERY.md` through `18_REVIEW_SUMMARY_2026-12-21.md`)

---

## Verification Commands

```powershell
# Python test suite (gates 1-7)
python -m pytest -q

# Frontend TypeScript check
npx tsc --noEmit

# Frontend production build
npm run build
```

Current verified state at `2026-12-21`:
- `python -m pytest -q`: **27 passed** (`20.55s`)
- `npx tsc --noEmit`: **exit code 0** (no errors)
- Latest implementation commit prior to docs update: `938a498` (`fix: align alert counts, LHM fan provenance, sensor discovery, forecast 501 state, and keep-alive drain`)
