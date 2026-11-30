# HP Z440 Workstation & Mini PC Master Telemetry Hub
## Upgrade & Consolidation Workspace

This repository consolidates the entire codebase, configuration, operational history, defect tracking, and redesign options for the **HP Z440 & Mini PC Master Telemetry Hub**.

### Quick Navigation
- **Master System Dossier & Architectural Audit**: [docs/MASTER_SYSTEM_DOSSIER_AND_AUDIT.md](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/docs/MASTER_SYSTEM_DOSSIER_AND_AUDIT.md)
- **Active Core Monolith**: [core/lan_gateway.py](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/core/lan_gateway.py) (4,602 lines)
- **Active HUD Dashboard**: [core/master_hud.html](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/core/master_hud.html) (112 KB single-file frontend)
- **Mini PC Telemetry Collector**: [core/minipc_telemetry_collector.py](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/core/minipc_telemetry_collector.py)
- **Token Metrics Exporter**: [core/token_metrics_exporter.py](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/core/token_metrics_exporter.py)
- **Deployment Scripts**: [scripts/](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/scripts/)
- **Legacy Components**: [legacy/](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/legacy/)

---

### Core Decisions Ahead
We are at a decision gate:
1. **Option A (Redesign)**: Decouple the monolith into:
   - Standalone micro-router (DNS + Proxy, <150 LOC)
   - Lightweight SSE/WebSocket telemetry daemon (<300 LOC)
   - Clean, modern, efficient HUD UI (zero socket churn, fixing the `ISSUE-HUD-NET-01` network flatline bug)
2. **Option B (Decommission)**: Permanently shut down the custom hub, retire the HUD, and replace it with a minimal lightweight network pass-through.
