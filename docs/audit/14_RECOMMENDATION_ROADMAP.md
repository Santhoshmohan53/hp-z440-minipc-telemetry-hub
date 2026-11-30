# 14 — Recommendation & Improvement Roadmap

## Category A — Required Corrections (Verified Defects)
1. **Fix Workstation CPU `0.0%` (`DEF-01`):** Add a 1s background CPU sampler thread in `z440_sensor_exporter.py`. *Complexity: Low | Risk: Low | Restart: Exporter `:8110` | DB Change: No.*
2. **Eliminate Synchronous Collector Blocking (`DEF-02`):** Move `reliability`, `vram_proc`, `gpu`, and `top_processes` to background refresh threads in `z440_sensor_exporter.py` so `/api/sensors` responds in `<50 ms`. *Complexity: Medium | Risk: Low | Restart: Exporter `:8110` | DB Change: No.*
3. **Stop Polluting DB with Stale `self._last_ws` (`DEF-03`):** In `minipc_unified_hub.py`, write `NULL` for WS columns when `ws_online == False` and exclude `ws_online == 0` from correlations. *Complexity: Low | Risk: Low | Restart: Hub `:8085` | DB Change: No.*
4. **Fix Sleeping `llama.cpp` Throughput & Chart `null`-to-`0` (`DEF-06`, `DEF-07`):** Distinguish lifetime average vs live `tok/s` and break `drawTrendChart` lines on `null`. *Complexity: Low | Risk: Low | Restart: No (HTML) / Exporter | DB Change: No.*

## Category B — Reliability & Security Improvements
5. **Separate Hardware Health vs Monitoring/Freshness Score (`DEF-07`):** Add data-freshness, collector-error, and recent-incident penalties.
6. **Rehydrate Alert State on Startup & Add Entry Duration Gate:** Persist/restore active alerts from `alerts_history`.
7. **Security Hardening (`DEF-04`):** Bind `:8110` to `192.168.137.1` (or allowlist `192.168.137.50`), restrict CORS, remove plaintext password from `scripts/run_mini_cmd.py`.

## Category C & D — Telemetry & Statistical Improvements
8. **Fix Correlation Window & Rigor (`DEF-05`):** Increase `get_history` limit to `1500`, return `window_min`, enforce `n >= 15`, add Spearman `rho` and 95% CI.
9. **Add `G:\` & `T:\` Storage Volumes, Separate LAN vs WAN Network, Label WDDM VRAM (`DEF-08`).**
10. **Optional HWiNFO64 Shared Memory Activation:** Enable SHM in HWiNFO64 if Xeon core temps/power/fan RPMs are desired.

## Evaluation of 20 Requested Capabilities
- **Build from existing data (no new collectors):** Data freshness indicator (1, 2), per-collector latency monitoring (4), HW vs monitoring health separation (5), CPU/GPU/RAM correlation (7), inference performance labeling (8), VRAM/storage trend prediction (9, 10, 11), network interruption detection (12), incident root-cause assistance (14), automatic recovery verification (15), workload timeline (16), resource consumption by AI model (17), historical comparison (18), configurable service criticality (19), monitoring overhead measurement (20 — already partially present via `self_metrics`).
- **Requires new/upgraded logic:** Collector reliability score (3 — needs per-collector error counters), historical anomaly detection (6 — needs rolling z-score/IQR), service dependency mapping (13 — needs static dependency graph).
