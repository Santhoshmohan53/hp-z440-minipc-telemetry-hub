# 16 — Gate 2 Remediation Plan

**Audit ID:** Z440-UTH-FULL-SYSTEM-AUDIT-001  
**Gate:** Gate 2 (Proposed Changes — Awaiting User Approval)  
**Date:** 2026-11-29  
**Constraint:** Zero files modified in Gate 2. API backward-compatibility and historical SQLite data preserved.

---

## Component 1: Workstation Exporter (`core/z440_sensor_exporter.py`)

### CHG-01 — Dedicated 1s Background CPU Sampler (`DEF-01`)
- **File:** `core/z440_sensor_exporter.py`
- **Current Implementation (lines 138, 490):**
  ```python
  psutil.cpu_percent(interval=None, percpu=True)  # in __init__
  ...
  per_core = psutil.cpu_percent(interval=None, percpu=True)  # in collect()
  ```
- **Proposed Implementation:** Add a daemon thread (`_cpu_sampler_loop`) inside `SensorCollector` that calls `psutil.cpu_percent(interval=1.0, percpu=True)` in a dedicated loop and stores `(per_core, cpu_total, ts)` under `self._cpu_lock`. `collect()` reads the latest snapshot without calling `psutil.cpu_percent(interval=None)`.
- **Reason:** Eliminates `0.0%` CPU readings (`84.4%` of DB samples and `3/4` live HTTP polls) caused by per-request `interval=None` resets.
- **Risk:** Low. Uses ~0.05% CPU on 1 thread.
- **Rollback:** Restore `z440_sensor_exporter.py` from `.bak` and restart PID `19956`.
- **Validation Test:** Poll `http://127.0.0.1:8110/api/sensors` 6 times at `1.2s` intervals and compare against an independent `psutil.cpu_percent(interval=1.0)` check; 0/6 polls may return `0.0%` while workstation is active.

### CHG-02 — Non-Blocking Background Refresh for Slow Collectors (`DEF-02`)
- **File:** `core/z440_sensor_exporter.py`
- **Current Implementation (lines 525–531):** `collect()` calls `_read_gpu()`, `_read_vram_per_process()`, `_read_reliability()`, `_read_token_ledger()`, and `_top_processes()` synchronously under `self._lock`. Cold runs take `2359ms + 1917ms + 380ms + 209ms + 160ms > 4.0s`.
- **Proposed Implementation:** Run a lightweight background refresh loop (or per-collector threads) that refreshes `gpu` (every 30s), `vram_procs` (every 60s), `reliability` (every 300s), `tokens` (every 60s), and `top_processes` (every 5s) outside the HTTP request path. `collect()` copies the latest cached dicts + timestamps + `collector_stats` (last duration ms, last success ts, error count) in `<50 ms`.
- **Reason:** Eliminates `>4.0s` cold-cache spikes that trigger false `ws_offline` incidents on the MiniPC.
- **Risk:** Low-Medium (thread synchronization; mitigated by per-cache locks/atomic dict swaps).
- **Rollback:** Restore `z440_sensor_exporter.py` backup and restart `:8110`.
- **Validation Test:** Measure 20 consecutive `:8110/api/sensors` response times across 65+ seconds (crossing `gpu` and `vram_proc` TTLs); max response latency must stay `<500 ms`.

### CHG-03 — Sleeping `llama.cpp` Throughput Labeling (`DEF-06`)
- **File:** `core/z440_sensor_exporter.py`
- **Current Implementation (lines 457–468):** Computes `out["prompt_tok_s"] = round(pt / ps, 1)` and `out["gen_tok_s"] = round(gt / gs, 1)` from lifetime `/metrics` counters even when `is_sleeping == True`.
- **Proposed Implementation:** Keep `prompt_tok_s` and `gen_tok_s` for backward compatibility, add `throughput_basis: "idle_lifetime_avg" if out.get("is_sleeping") else "active_lifetime_avg"`, and compute `live_prompt_tok_s` / `live_gen_tok_s` (`0.0` or `None` when `is_sleeping`).
- **Reason:** Prevents sleeping inference engine from displaying historical lifetime averages as live throughput.
- **Risk:** Low (additive JSON fields only).
- **Rollback:** Revert `z440_sensor_exporter.py`.
- **Validation Test:** Query `:8110/api/sensors` while `llama-server` is idle; verify `llama.is_sleeping == True` and `llama.throughput_basis == "idle_lifetime_avg"`.

### CHG-04 — Storage Volumes, Tailscale Speed, VRAM Note (`DEF-08`)
- **File:** `core/z440_sensor_exporter.py`
- **Current Implementation (lines 495–512):** Only queries `C:\`; passes raw `if_stats[nic_name].speed` (`4294` on Tailscale).
- **Proposed Implementation:** Add `storage.volumes` (list for `C:\`, `G:\`, `T:\`) while retaining `c_used_pct`/`c_free_gb`/`c_total_gb`. Clamp `speed_mbps` to `None` when `>= 4294` (bogus WMI sentinel). Add `gpu.vram_proc_basis = "wddm_dedicated_budget"`.
- **Reason:** Fixes missing drive visibility, bogus 4.29 Gbps Tailscale speed, and WDDM vs physical VRAM confusion.
- **Risk:** Low (additive fields).
- **Rollback:** Revert `z440_sensor_exporter.py`.
- **Validation Test:** Verify `storage.volumes` lists `C:\`, `G:\`, `T:\` and `network.Tailscale.speed_mbps` is `None`.

### CHG-05 — Exporter Network Allowlist & CORS (`DEF-04`)
- **File:** `core/z440_sensor_exporter.py`
- **Current Implementation (lines 642, 646):** Allows all client IPs and sets `Access-Control-Allow-Origin: *`.
- **Proposed Implementation:** Enforce client IP allowlist (`127.0.0.1`, `::1`, `192.168.137.1`, `192.168.137.50`, configurable via `EXPORTER_ALLOWED_IPS`) returning `403` otherwise, and restrict CORS to `http://192.168.137.50:8085`.
- **Reason:** Prevents telemetry exposure over Wi-Fi/Tailscale.
- **Risk:** Low (confirm MiniPC polls from `192.168.137.50`).
- **Rollback:** Revert `z440_sensor_exporter.py`.
- **Validation Test:** Verify `127.0.0.1:8110/api/sensors` and MiniPC `192.168.137.1:8110/api/sensors` return `200`, while unauthorized source/origin is restricted.

---

## Component 2: MiniPC Unified Hub (`core/minipc_unified_hub.py` → `/home/ghost_mini/telemetry_capture/telemetry_collector.py`)

### CHG-06 — Eliminate Stale `self._last_ws` DB Pollution & First-Sample `0.0` (`DEF-03`)
- **File:** `core/minipc_unified_hub.py`
- **Current Implementation (lines 128, 392–398, 437–470):** `MiniPCCollector._read_cpu_pct()` returns `0.0` on first call; `_fetch_workstation()` uses `timeout=4.0` and returns `self._last_ws` on failure; `_store_sample()` writes `ws_*` values from `self._last_ws` even when `ws_online == 0`.
- **Proposed Implementation:**
  - `_read_cpu_pct()` returns `None` on first call.
  - `_fetch_workstation()` uses `timeout=5.0`.
  - `_store_sample()` writes `None` (`NULL`) for all `ws_*` columns whenever `not p["workstation_online"]`.
  - Add `workstation_stale: not ws_online` to `/api/status` payload.
- **Reason:** Stops offline gaps from writing duplicated stale metrics into `hub_telemetry.db`.
- **Risk:** Low. Preserves existing schema and historical rows.
- **Rollback:** Restore `/home/ghost_mini/telemetry_capture/telemetry_collector.py` backup and `systemctl --user restart telemetry-capture.service`.
- **Validation Test:** Verify new `ws_online=0` condition (or code unit test) stores `NULL` for `ws_cpu_pct`, `ws_ram_pct`, `ws_gpu_temp`, `ws_gpu_util`.

### CHG-07 — Alert State Rehydration, Null-Safe Evaluation, Separated Health Score (`DEF-07`)
- **File:** `core/minipc_unified_hub.py`
- **Current Implementation (lines 235, 283–289, 400–406):** `self._states = {}` empty on restart; `None` coerced to `0`; `_compute_health` only deducts for `ACTIVE` alerts.
- **Proposed Implementation:**
  - Rehydrate `self._states` from latest `alerts_history` per `rule_id` on startup.
  - Guard `None` metrics explicitly (`if cpu_pct is None:` emit `ws_cpu_missing` data-quality warning instead of `0`).
  - Require 2 consecutive polls (or `10s` entry gate) for `ws_offline` and `ws_vram_high` to suppress single-poll transients.
  - Compute `hardware_health`, `monitoring_health` (penalizes `not ws_online`, `age > 15s`, `RECOVERING`, missing metrics), and composite `health_score`.
- **Reason:** Prevents silent collector failures and misleading `100/100` health scores.
- **Risk:** Low-Medium (additive health fields; `health_score` key preserved).
- **Rollback:** Restore backup `telemetry_collector.py` and restart service.
- **Validation Test:** Unit test `AlertIncidentEngine` with `ws_cpu_pct=None` and `ws_online=False`; verify `monitoring_health < 100` and no `0` coercion.

### CHG-08 — Correlation Window & Statistical Rigor (`DEF-05`)
- **File:** `core/minipc_unified_hub.py`
- **Current Implementation (lines 484–498, 532–620):** `get_history` caps at `LIMIT 500` (~41.6m at 5s); `_pearson` accepts `n >= 3`; no `window_min` or quality flag.
- **Proposed Implementation:** Raise `get_history` cap to `1500`; exclude `ws_online == 0` rows for WS pairs; require `n >= 15` in `_pearson`; return `window_min` and `data_quality` (flagging if >50% of `ws_cpu_pct` values are `0.0`).
- **Reason:** Ensures full 60m window and statistically defensible correlations.
- **Risk:** Low (purely additive fields + accurate window).
- **Rollback:** Restore backup `telemetry_collector.py`.
- **Validation Test:** Query `/api/correlations?minutes=60`; verify `window_min == 60`, `n >= 15` on returned pairs, and `sample_count` reflects actual 60m rows.

---

## Component 3: Frontend Dashboard (`core/dashboard.html` → `/home/ghost_mini/telemetry_capture/dashboard.html`)

### CHG-09 — Null-Safe Charting, Stale/Idle Badges, Error Visibility (`DEF-06`, `DEF-07`)
- **File:** `core/dashboard.html`
- **Current Implementation (lines 1051–1081, 1178, 1217, 1394, 1450, 1466, 1601):**
  - `drawTrendChart` coerces `null` to `0`.
  - `ai-tps` displays `178.8 / 27.2 t/s` while `SLEEPING` without idle/avg label.
  - `loadChats`, `loadOperations`, and `/api/status` swallow errors silently.
- **Proposed Implementation:**
  - Break trend lines on `null`/`undefined` (`let penDown = false`).
  - Label `ai-tps` as `Avg ... t/s (idle)` when `llama.is_sleeping`.
  - Badge WS section `STALE` when `!d.workstation_online`.
  - Surface fetch errors in `#alert-bar` instead of empty `catch {}`.
  - Display `WDDM Budget` note on VRAM table and `volumes` if present.
- **Reason:** Prevents frontend from fabricating `0` drops or hiding stale/error states.
- **Risk:** Low (HTML/JS only, no backend restart needed).
- **Rollback:** Restore backup `dashboard.html`.
- **Validation Test:** `node --check` on extracted `<script>`, plus live browser/HTTP verification of `dashboard.html` on `:8085`.

---

## Component 4: Scripts (`scripts/run_mini_cmd.py`)

### CHG-10 — Remove Hardcoded SSH Password (`DEF-04`)
- **File:** `scripts/run_mini_cmd.py`
- **Current Implementation (line 7):** `ssh.connect("192.168.137.50", username="ghost_mini", password="<redacted>", timeout=6)`
- **Proposed Implementation:** Use `password=os.environ.get("MINIPC_SSH_PASS")` with `look_for_keys=True, allow_agent=True`.
- **Reason:** Eliminates plaintext credential stored in workspace source.
- **Risk:** Low (falls back to SSH keys/agent or env var).
- **Rollback:** `git checkout` / restore file.
- **Validation Test:** Verify `MINIPC_SSH_PASS` or SSH key connects cleanly with no plaintext password in file.
