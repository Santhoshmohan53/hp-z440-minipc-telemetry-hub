# 06 — Alert & Incident Audit

## 1. Alert Rules & Hysteresis (`AlertIncidentEngine`, `minipc_unified_hub.py:229-362`)
- **Rules:** `ws_offline` (warning), `ws_cpu_high` (>90%), `ws_ram_high` (>90%), `ws_commit_high` (>88%), `ws_gpu_hot` (>82°C, critical), `ws_vram_high` (>90%), `smb_unmounted` (warning), `smb_offline` (critical), `mini_temp_high` (>80°C, warning).
- **Hysteresis:** `10.0s` recovery gate (`RECOVERING` → `RESOLVED`), persisted in `alerts_history`.
- **Verified Defects:**
  1. **False `ws_offline` Incidents:** `alerts_history` contains `4` `ACTIVE` and `4` `RESOLVED` `ws_offline` events. Root cause: `HubEngine._fetch_workstation()` uses `timeout=4.0s`, while synchronous cold-cache collector runs on `:8110` (`reliability_cold` 2359ms + `vram_proc_cold` 1917ms + `top_processes` 380ms + `ports` 209ms + `gpu_cold` 160ms) exceed `4.0s` (~5.0s), triggering false `ws_offline` alerts that auto-resolve 10s later.
  2. **Immediate `ACTIVE` Trigger (No Entry Gate):** `ws_vram_high` and `ws_offline` fire `ACTIVE` on a single sample above threshold (no duration gate on entry, only on recovery).
  3. **In-Memory State Loss on Restart:** `self._states = {}` is not rehydrated from `alerts_history` on startup.
  4. **Missing Values Converted to `0`:** `None` CPU/RAM/GPU temp becomes `0`, suppressing detection of broken collectors.

## 2. Health Score Model (`_compute_health`, `lines 400-406`) — **FAIL**
- Formula: `score = 100 - sum(20 if critical else 10 for a in alerts if a["state"] == "ACTIVE")`.
- **Flaws:** Ignores `RECOVERING` state, ignores data freshness/staleness, ignores collector latency/timeouts, ignores recent incident frequency, and scores an unreachable workstation (`ws_offline`, `warning`) as `90/100`.
