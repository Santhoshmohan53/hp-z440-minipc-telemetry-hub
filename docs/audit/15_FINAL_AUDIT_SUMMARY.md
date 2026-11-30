# 15 — Final Audit Summary (Gate 1 Read-Only Verdict)

**Audit ID:** Z440-UTH-FULL-SYSTEM-AUDIT-001  
**Date:** 2026-11-29  
**Mode:** Read-Only (Zero files, configs, services, or databases altered)

## Dimension Assessment Matrix

| Dimension | Verdict | Key Evidence |
| :--- | :--- | :--- |
| A. Architecture correctness | **PARTIAL** | Pull-only `:8110` → `:8085` SQLite WAL works, but sync PowerShell under `_lock` violates non-blocking design |
| B. Telemetry accuracy | **FAIL** | WS CPU returns `0.0%` on `84.4%` of DB samples & `3/4` live polls; PDH VRAM sum (`2225 MB`) > `2048 MB`; `G:\`/`T:\` missing |
| C. Data integrity | **FAIL** | `25/41` offline rows (`ws_online=0`) contain duplicated stale `self._last_ws` values in `hub_telemetry.db` |
| D. Data freshness | **PARTIAL** | Clock skew `0.212s` and `age 0.0–0.8s` when online, but stale `self._last_ws` is served/stored when offline |
| E. Correlation validity | **FAIL** | `60m` window truncated at `500` rows (~41.6m), polluted by `0.0%` CPU & offline rows, `n>=3` without p-value/CI |
| F. Alert reliability | **FAIL** | `4` false `ws_offline` incidents caused by `>4.0s` cold collector blocking; `None` metrics coerced to `0` |
| G. Incident management | **PARTIAL** | 10s hysteresis gate works, but `_states` is in-memory only (lost on restart) and health score ignores freshness |
| H. Collector reliability | **FAIL** | Cold `reliability` (`2359 ms`) + `vram_proc` (`1917 ms`) block `:8110` for `>4.9s`, causing timeouts |
| I. Service monitoring | **PARTIAL** | All 9 ports probed accurately, but optional stopped services (`ollama`, `comfyui`, `llama_embed`) lack criticality tags |
| J. AI workload visibility | **FAIL** | Sleeping `llama-server` (`is_sleeping=True`, `slots_active=0`) displays lifetime avg `178.8 / 27.2 t/s` as live |
| K. Database integrity | **PARTIAL** | `PRAGMA integrity_check = ok`, WAL active, `135` chats match dir; but `telemetry_samples` polluted by stale/zero rows |
| L. Security | **FAIL** | `:8110` & `:8085` bind `0.0.0.0` with `CORS *`, no auth on `POST /api/config` & `/api/save_chat`, plaintext password in `run_mini_cmd.py` |
| M. Frontend accuracy | **FAIL** | `drawTrendChart` plots `null` as `0`, displays stale WS metrics when offline, silent `catch {}` blocks |
| N. Failure recovery | **NOT TESTED** | Disruptive failure tests deferred per Gate 1 read-only rules (passive logs show timeout-induced `ws_offline`) |
| O. Operational readiness | **PARTIAL** | Core infrastructure is solid and lightweight, but `DEF-01` through `DEF-07` must be fixed before trusting metrics/alerts |

## Gate 1 Summary
- **Working:** MiniPC collector (`CPU`, `temp`, `RAM`, `disk`), WS RAM/Commit/GPU temp/PCIe/BAR1, SQLite WAL integrity (`ok`), clock sync (`0.212s`), `135` saved chats parity.
- **Not Working:** WS CPU `0.0%` intermittent zeroing (`DEF-01`), cold-cache `>4.0s` blocking causing false `ws_offline` (`DEF-02`), stale `self._last_ws` DB pollution (`DEF-03`), sleeping `llama.cpp` throughput display (`DEF-06`), correlation window truncation & `0.0%` contamination (`DEF-05`), unauthenticated POST + hardcoded SSH password (`DEF-04`).
- **Awaiting User Approval:** Ready to proceed to **Gate 2 (Remediation Plan)** with exact file-by-file diffs, risks, rollback, and validation tests.
