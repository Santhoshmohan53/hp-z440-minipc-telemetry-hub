# 04 — Data Quality & Time Synchronization Report

## 1. Clock Synchronization — **PASS**
- Measured clock difference `ws_now - mini_ts = 0.212s` (`ws_now=1795980687.041`, `mini_ts=1795980686.829`).
- Workstation payload age at MiniPC ingestion: `0.771s` (within `5.0s` polling cadence).
- All backend timestamps use Unix epoch seconds (`time.time()`, UTC-aligned).

## 2. Offline / Stale Data Contamination — **FAIL**
- **Verified Defect:** `HubEngine._fetch_workstation()` (`minipc_unified_hub.py:389-398`) returns `self._last_ws` (the previous cached workstation payload) when the HTTP fetch fails (`ws_online = False`).
- `HubEngine._store_sample()` (`lines 437-470`) writes `ws_cpu_pct`, `ws_ram_pct`, `ws_gpu_temp`, `ws_gpu_util`, `ws_net_down`, `ws_net_up` from that stale `self._last_ws` into `telemetry_samples` with `ws_online = 0`.
- **Database Evidence:** In `hub_telemetry.db`, out of `41` rows with `ws_online = 0`, **`25` rows contain non-null workstation metrics** (duplicated stale values).

## 3. Missing Data Handling — **FAIL**
- `dashboard.html:1394` (`drawTrendChart`) converts `null`/`undefined` values to `0` (`Number(row[s.key] ?? 0)`), rendering missing data as zero-value drops.
- `AlertIncidentEngine.evaluate()` (`minipc_unified_hub.py:283-289`) converts `None` metrics to `0`, masking collector failures.
- `telemetry_samples` stores only `ts` (ingestion/hub timestamp), not `collected_at` (workstation sensor timestamp) vs `stored_at`.
