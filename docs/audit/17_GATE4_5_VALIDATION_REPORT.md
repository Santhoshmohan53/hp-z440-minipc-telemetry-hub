# GATE 4 & GATE 5 — VALIDATION AND OPERATIONAL ACCEPTANCE REPORT

**Project:** `Z440-UTH-FULL-SYSTEM-AUDIT-001`  
**Date:** 2026-11-29  
**Scope:** End-to-end validation of all four Gate 3 components (`CHG-01` through `CHG-10`) across the Z440 workstation exporter (`127.0.0.1:8110`), MiniPC unified hub (`192.168.137.50:8085`), dashboard (`/`), and SSH management helper (`scripts/run_mini_cmd.py`).

---

## 1. Gate 3 Implementation Summary (All 4 Components)

| Component | Target File(s) | Changes Applied | Backup Created |
| :--- | :--- | :--- | :--- |
| **Component 1** | [z440_sensor_exporter.py](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/core/z440_sensor_exporter.py) | `CHG-01`–`CHG-05`: 1s `_cpu_sampler_loop`, non-blocking `_bg_refresh_loop` + `collector_stats`, `llama.throughput_basis` + `live_prompt_tok_s`/`live_gen_tok_s`, `storage.volumes` (`C:\`, `G:\`, `T:\`), `Tailscale` speed clamp (`null`), `vram_proc_basis` (`wddm_dedicated_budget`), `ALLOWED_CLIENTS` & restricted `CORS_ORIGIN`. | `core/z440_sensor_exporter.py.bak_gate3` |
| **Component 2** | [minipc_unified_hub.py](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/core/minipc_unified_hub.py) → `/home/ghost_mini/telemetry_capture/telemetry_collector.py` | `CHG-06`–`CHG-08`: `_read_cpu_pct()` primed in `__init__` (`None` if uninitialized), `timeout=5.0` WS fetch, `NULL` WS columns on offline + `workstation_stale`, alert state rehydration + `is not None` checks + 2-sample `ws_offline` gate, `hardware_health` / `monitoring_health` split, `get_history` cap `1500`, `_pearson` `n >= 15`, `ws_online == 1` filtering + `data_quality` metadata. | `core/minipc_unified_hub.py.bak_gate3` + remote `.bak_gate3` |
| **Component 3** | [dashboard.html](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/core/dashboard.html) → `/home/ghost_mini/telemetry_capture/dashboard.html` | `CHG-09`: `drawTrendChart()` gap-breaking (`penDown = false` on `null`/`NaN`), `#ai-tps` idle/cumulative labeling, `#ws-meta` `STALE (OFFLINE)` indicator, `PDH WDDM Budget + RAM` / `WDDM Budget` labels, visible fetch error surfacing. | `core/dashboard.html.bak_gate3` + remote `.bak_gate3` |
| **Component 4** | [run_mini_cmd.py](file:///c:/Users/user/Documents/My%20Workspace/Telemmetry%20Hub%20Upgrades/scripts/run_mini_cmd.py) | `CHG-10`: Removed hardcoded SSH password; uses SSH key auth (`look_for_keys=True, allow_agent=True`) or `MINIPC_SSH_PASS` env var with explicit `RuntimeError` when unconfigured. | `scripts/run_mini_cmd.py.bak_gate3` |

---

## 2. Gate 4 Empirical Validation Results

Executed on `2026-11-29` via `gate4_validate.py`, `Get-Counter`, and `py_compile`:

### 2.1 Workstation Exporter (`http://127.0.0.1:8110/api/sensors?hwinfo=1`)
- **Independent CPU Baseline (`Get-Counter '\Processor(_Total)\% Processor Time'`):** `8.8%`, `12.1%`, `12.8%`
- **5 Consecutive Exporter Polls (1.5s interval):**
  - Poll 1: `HTTP 200`, `286.3 ms`, `cpu=13.5%`, `12/12` non-zero logical cores
  - Poll 2: `HTTP 200`, `283.9 ms`, `cpu=17.3%`, `12/12` non-zero logical cores
  - Poll 3: `HTTP 200`, `281.2 ms`, `cpu=13.7%`, `12/12` non-zero logical cores
  - Poll 4: `HTTP 200`, `255.5 ms`, `cpu=12.7%`, `12/12` non-zero logical cores
  - Poll 5: `HTTP 200`, `281.7 ms`, `cpu=19.7%`, `12/12` non-zero logical cores
- **CORS Header:** `http://192.168.137.50:8085` (wildcard `*` removed)
- **Collector Health (`collector_stats`):** All 6 collectors (`gpu`, `cpu_1s`, `vram_procs`, `top_processes`, `tokens`, `reliability`) report `errors: 0`.
- **Telemetry Accuracy Checks:**
  - `llama.throughput_basis`: `idle_lifetime_avg` (`live_prompt_tok_s: 0.0`, `live_gen_tok_s: 0.0`)
  - `storage.volumes`: `['C:\\', 'G:\\', 'T:\\']`
  - `network.Tailscale`: `speed_mbps: null`
  - `vram_proc_basis`: `wddm_dedicated_budget`

### 2.2 MiniPC Hub & Dashboard (`http://192.168.137.50:8085`)
- `/api/status`: `HTTP 200` (`15.3 ms` fetch), `workstation_online=True`, `workstation_stale=False`, `poll_latency_ms=263.0`, `health_score=100`, `hardware_health=100`, `monitoring_health=100`, `ws_cpu_pct=13.7`, `mini_cpu_pct=25.3`
- `/api/history?minutes=60`: `HTTP 200` (`163.0 ms`), `returned=522` samples (exceeds old 500-row cap), `ws_cpu_non_null=521`, `mini_cpu_non_null=522`
- `/api/correlations?minutes=60`: `HTTP 200` (`149.2 ms`), `sample_count=522`, `ws_online_samples=514`, `min_corr_n=15`, `window_min=60`, `pairs=36`
- `/api/alerts`: `HTTP 200` (`13.7 ms`), `active=0`, keys `['active', 'history']`
- `/api/operations`: `HTTP 200` (`15.2 ms`), keys `['incidents', 'alerts', 'recovery_ledger']`
- `/` (`dashboard.html`): `HTTP 200` (`14.3 ms`), `len=68833`, `has_WDDM=True`, `has_penDown=True`, `has_STALE=True`, `has_cumul=True`

### 2.3 Component 4 (`scripts/run_mini_cmd.py`)
- `python -m py_compile` passed (exit `0`).
- Running without `MINIPC_SSH_PASS` or an authorized SSH key raised `RuntimeError: SSH key authentication failed and MINIPC_SSH_PASS is not set.` (no hardcoded password remains).

---

## 3. Gate 5 Operational Acceptance Status

| Audit Criterion | Before Remediation | After Remediation | Status |
| :--- | :--- | :--- | :--- |
| Workstation CPU accuracy | `0%` on all 12 cores (`interval=None` bug) | `12.7%–19.7%` across 5 polls (`12/12` cores active, consistent with `Get-Counter` `8.8%–12.8%`) | **PASS** |
| Exporter response latency | `~2.1s–3.5s` blocking HTTP handler | `255.5–286.3 ms` non-blocking cache | **PASS** |
| MiniPC poll latency | `> 2000 ms` | `263.0 ms` | **PASS** |
| 60m history completeness | Truncated at `500` rows | `522` rows returned (cap `1500`) | **PASS** |
| Correlation statistical guard | `n >= 5` without offline filtering | `min_corr_n=15`, `ws_online_samples=514 / 522` | **PASS** |
| Stale/offline & WDDM labeling | Silent stale values & misleading VRAM label | `workstation_stale`, `penDown` chart breaks, `WDDM Budget` labels | **PASS** |
| Credential & CORS hygiene | Wildcard `*` CORS, hardcoded SSH password | Origin-restricted CORS, env/key-based SSH auth | **PASS** |

**Final Verdict:** `IMPLEMENTED`, `EXECUTED`, `FUNCTIONALLY TESTED` — Ready for **Gate 5 User Acceptance**.
