# GATE 5A — Live Data Consistency & Reliability Verification Report

**Project:** Z440 Unified Telemetry & Correlation Hub (`Z440-UTH-FULL-SYSTEM-AUDIT-001`)  
**Mode:** Read-Only Verification (No code, config, schema, or service changes performed)  
**Date:** 2026-11-30  

---

## Executive Summary

| # | Investigation Item | Verdict | Summary |
|---|---|---|---|
| 1 | Current vs. Historical Values | **FAIL (UI Cadence & Label Mismatch)** | `/api/status` and `/api/history` last row match identically at the same timestamp; discrepancy (`43.9%` vs `14.2%`) is caused by 5s SSE live updates vs. 30s `setInterval` history refreshes for the Summary Table's `Current` column. |
| 2 | Health Score (`100 / 100`) | **FAIL (Memoryless Scoring)** | `_compute_health()` evaluates only instantaneous active/recovering alerts; once `ws_offline` or `ws_vram_high` resolves after `10.0s` hysteresis, `monitoring_health` and `hardware_health` snap back to `100` with zero rolling-window memory of repeated interruptions. |
| 3 | Historical Sample Coverage (`528`–`576` vs `~720`) | **PASS (By Design) / LIMITATION** | `run_loop()` drops from `5.0s` (`ACTIVE_UI_POLL_SEC`) to `30.0s` (`BASE_POLL_SEC`) whenever no visible SSE client is connected (`document.hidden` or tab closed), plus `~0.3–2.7s` poll overhead after `_STOP.wait()`. |
| 4 | Saved Chats (`159` vs `/api/chats (0)`) | **FAIL (Duplicate DOM ID)** | `core/dashboard.html` defines `id="chats-count"` twice (line 721 KPI card and line 842 Archive header); `document.getElementById("chats-count")` updates only the first element, leaving the second permanently at `0`. |
| 5 | Correlation Validity | **PARTIAL PASS / LIMITATION** | Pairwise alignment and `ws_online == 1` filtering in `compute_analytics()` are sound, but `drawScatter()` omits the `ws_online === 1` guard, and `_pearson()` lacks p-values, confidence intervals, and autocorrelation/effective-$N$ ($N_{\text{eff}}$) adjustment. |
| 6 | GPU VRAM (`1772 / 2048 MB`, `90.7%` alert) | **PASS** | `nvidia-smi` reports physical framebuffer usage (`1832 / 2048 MB` live, `89.5%`), while per-process attribution reports WDDM `Dedicated Usage` (`wddm_dedicated_budget`), whose top-8 sum (`2274.2 MB`) legitimately differs from physical VRAM due to WDDM virtualization/paging. |

---

## 1. Current vs. Historical Values

### Verified Facts
- **Live KPI Source:** `renderStatus(d)` (`core/dashboard.html`) is driven by SSE `/api/stream` (`core/minipc_unified_hub.py:793-811`), which pushes `ENGINE.get_status()` every `ACTIVE_UI_POLL_SEC = 5.0` seconds while the tab is visible.
- **Historical "Current" Source:** The "Window Summary Statistics" table (`core/dashboard.html:802-818`) has a column header `<th>Current</th>` (line 814) populated by `s.last` (`core/dashboard.html:1287`) from `/api/history?minutes=...` (`compute_analytics()` at `core/minipc_unified_hub.py:644`).
- **Polling Mismatch:** `loadHistoryAndCorrelations()` (`core/dashboard.html:1442-1450, 1629`) runs only on initial load, manual Refresh, window change, or `setInterval(..., 30000)` (**every 30 seconds**).
- **Same-Instant Parity:** Live probe at `ts = 1795982482.6982791` confirmed `/api/status` (`ws_cpu = 15.3%`, `mini_cpu = 3.5%`) and the final element of `/api/history?minutes=60` (`ws_cpu_pct = 15.3`, `mini_cpu_pct = 3.5`, `ts = 1795982482.6982791`) are identical.

### Root Cause
`dashboard.html` updates live KPI cards every **5s** via SSE, but refreshes the Summary Table's `Current` column (`s.last`) only every **30s** via `/api/history`. During transient CPU bursts (`43.9%` WS / `69.2%` MiniPC), the Summary Table lags by up to 25–30 seconds (`14.2%` / `35.9%`) and uses the ambiguous column label `Current` instead of `Last Sampled`.

### Source Files & Functions
- `core/minipc_unified_hub.py`: `HubEngine.poll_once()` (L472), `HubEngine._store_sample()` (L504), `compute_analytics()` (L628), `HubHandler.do_GET()` `/api/stream` (L793)
- `core/dashboard.html`: `renderAnalytics()` (L1223, L1287), `loadHistoryAndCorrelations()` (L1442), `setInterval(..., 30000)` (L1629)

### Impact
Operators see conflicting CPU values on the same screen (`43.9%` vs `14.2%`) and may misinterpret the Summary Table as stale or broken.

### Proposed Correction
1. Rename the Summary Table column header `Current` (`core/dashboard.html:814`) to `Last in Window` (or update `s.last` in-place from SSE `renderStatus(d)` if real-time parity is desired).
2. Optionally align `loadHistoryAndCorrelations()` or append the incoming SSE sample to `historySamples` / summary `last` without requiring a full 30s SQLite re-query.

### Regression Test
- Verify that when `/api/status` updates via SSE, either the Summary Table header clearly states `Last in Window` (with timestamp) or its value matches the live KPI within 1 poll cycle.

### Status: **FAIL** (UI cadence & label discrepancy)

---

## 2. Health Score (`hardware_health = 100`, `monitoring_health = 100`)

### Verified Facts
- **Scoring Formula (`HubEngine._compute_health`, `core/minipc_unified_hub.py:446-470`):**
  - Initializes `score = 100`, `hw_score = 100`, `mon_score = 100`.
  - Iterates over **currently active/recovering** alerts returned by `self._alert_engine.evaluate(ws_online, ws, mini)`:
    - `ACTIVE` + `critical` → `-20`
    - `ACTIVE` + `warning` → `-10`
    - `RECOVERING` → `-5`
    - `RESOLVED` → `0`
  - Rule buckets:
    - `hw_rules = {"ws_cpu_high", "ws_ram_high", "ws_commit_high", "ws_gpu_hot", "ws_vram_high", "mini_temp_high"}`
    - `mon_rules = {"ws_offline", "smb_unmounted", "smb_offline"}`
  - Offline/staleness overrides:
    - If `not ws_online`: `mon_score = min(mon_score, 70)`
    - Else if `age > 60.0`: `score -= 10`, `mon_score -= 15`
  - All scores clamped with `max(0, ...)`.
- **Entry Gate:** `ws_offline` uses a 2-sample entry gate (`core/minipc_unified_hub.py:355-359`), so a single failed poll does not record an `ACTIVE` alert in `alerts_history` (though `mon_score` is capped at `70` for that poll).
- **Live Alert History (`/api/alerts`):** Contains 14 historical events: 5 `ws_offline` episodes (IDs 1–6, 9–12) and 2 `ws_vram_high` episodes (`91.3%` IDs 7–8; `90.7%` IDs 13–14). All transitioned to `RESOLVED` after `hysteresis_sec = 10.0s`.

### Root Cause
`_compute_health()` is **purely memoryless**. As soon as `ws_offline` or `ws_vram_high` clears the 10-second recovery gate, `monitoring_health` and `hardware_health` immediately reset to `100`, concealing repeated collector flaps or intermittent unreachability.

### Source Files & Functions
- `core/minipc_unified_hub.py`: `AlertIncidentEngine.evaluate()` (L304), `HubEngine._compute_health()` (L446)

### Impact
`monitoring_health = 100` overstates collector reliability when the workstation exporter has experienced repeated `ws_offline` interruptions in the recent hour.

### Proposed Correction
Add a **rolling-window reliability penalty** to `monitoring_health` (e.g., query `telemetry_samples` or `alerts_history` over the last 60 minutes: deduct points proportional to `ws_offline` sample ratio and/or distinct `ws_offline` `ACTIVE` transitions in the last 60m, while keeping `hardware_health` instantaneous or lightly damped).

### Regression Test
Unit tests for `_compute_health()`:
1. Steady healthy state (0 offline in 60m) → `hw_score=100, mon_score=100`.
2. `ws_online=False` (1st poll, pre-2-sample gate) → `mon_score <= 70`.
3. `ws_vram_high` `ACTIVE` (`90.7%`) → `hw_score=90, mon_score=100`.
4. Post-recovery (`ws_online=True`, 3 `ws_offline` transitions in last 60m) → `mon_score < 100` (e.g., `85` instead of `100`).

### Status: **FAIL** (does not account for repeated collector interruptions)

---

## 3. Historical Sample Coverage (`528`–`576` vs. `~720` Expected)

### Verified Facts
- **Live 60m Measurement (`/api/history?minutes=60`):**
  - `576` samples spanning `59.86 minutes`
  - Inter-sample $\Delta t$: `min = 1.89s`, `median = 5.60s`, `mean = 6.25s`, `max = 95.06s`
  - `52` intervals `> 7.0s`, including `30.74s`–`32.7s` intervals and one `95.06s` gap.
  - `ws_online == 0` samples: `6` (`570` online).
- **Cadence Logic (`core/minipc_unified_hub.py:29-30, 581-589`):**
  - `ACTIVE_UI_POLL_SEC = 5.0` is used **only when `self._sse_clients > 0`**.
  - When no SSE client is connected (`self._sse_clients == 0`), `run_loop()` uses `BASE_POLL_SEC = 30.0`.
  - `dashboard.html:1609-1611` calls `stopSSE()` whenever `document.hidden` is true (tab backgrounded/minimized/closed).
  - `_STOP.wait(wait_s)` runs *after* `poll_once()`, so actual cycle time is `5.0s + poll_latency (~0.3–2.7s) ≈ 5.6s` median (max `~642–679` samples/hr even with 100% visible SSE).
- **Offline Filtering vs. Paired Correlation Samples:**
  - `telemetry_samples` and `/api/history` **retain** `ws_online == 0` rows (`576` total).
  - `compute_analytics()` (`core/minipc_unified_hub.py:631-667`) filters `s.get("ws_online") == 1` for all `ws_*` summaries and any correlation pair involving a `ws_*` metric (`n = 570`), while MiniPC-only pairs use all `n = 576` rows.

### Root Cause
Missing samples relative to `720` are caused by: (1) fallback to `30.0s` `BASE_POLL_SEC` whenever no browser tab is open/visible, (2) post-poll sleep (`5.0s + 0.3–2.7s` collection latency), and (3) a `95.06s` restart/gap during service reload.

### Source Files & Functions
- `core/minipc_unified_hub.py`: `BASE_POLL_SEC` / `ACTIVE_UI_POLL_SEC` (L29-30), `HubEngine.run_loop()` (L581), `compute_analytics()` (L628)
- `core/dashboard.html`: `visibilitychange` → `stopSSE()` (L1609)

### Impact
If continuous 5-second historical resolution is expected for correlation/incident post-mortems, backgrounding or closing the dashboard silently degrades sampling 6× to 30 seconds.

### Proposed Correction
1. If continuous 5s history is desired, set `BASE_POLL_SEC = 5.0` (or `10.0`) independently of `_sse_clients`, and use deadline-aligned scheduling (`next_t += interval`) instead of post-poll `_STOP.wait(interval)`.
2. Display `effective_sample_rate` / `expected_samples` in the UI `corr-meta` badge.

### Regression Test
- Measure sample count over 5 minutes with SSE closed; verify cadence matches configured `BASE_POLL_SEC` with drift `< 0.5s/min`.

### Status: **PASS (explained by current design) / LIMITATION**

---

## 4. Saved Chats (`159` Displayed vs. `/api/chats (0)` Indicator)

### Verified Facts
- `/api/chats` returns `{"total": 166, "recent": [...]}` (`core/minipc_unified_hub.py:572-579`).
- `core/dashboard.html` contains **two elements with the same `id="chats-count"`**:
  1. Line 721 (Top KPI Card): `<span id="chats-count" class="kpi-val mono" style="font-size:16px;">--</span>`
  2. Line 842 (Archive Panel Header): `<span class="mono muted" style="font-size:12px;">/api/chats (<span id="chats-count">0</span>)</span>`
- `loadChats()` (`core/dashboard.html:1457`) executes `$("chats-count").textContent = data.total ?? 0;` where `$` is `document.getElementById`.

### Root Cause
`document.getElementById("chats-count")` returns only the **first** DOM element with `id="chats-count"` (line 721), updating the KPI card (`159` / `166`) while leaving the Archive panel header (line 842) permanently at its initial HTML literal `0`.

### Source Files & Functions
- `core/dashboard.html`: KPI card (L721), Archive header (L842), `loadChats()` (L1452-1457)
- `core/minipc_unified_hub.py`: `HubEngine.get_saved_chats()` (L572)

### Impact
UI displays contradictory saved-chat counts (`166` vs `0`) on the same page.

### Proposed Correction
Rename line 842's `id` to `id="chats-archive-count"` and update both elements in `loadChats()` (`$("chats-count").textContent = total; $("chats-archive-count").textContent = total;`).

### Regression Test
- Verify no duplicate `id` attributes exist in `core/dashboard.html` and both `#chats-count` and `#chats-archive-count` equal `/api/chats` `total`.

### Status: **FAIL**

---

## 5. Correlation Validity

### Verified Facts
- **Timestamp Alignment:** `poll_once()` (`core/minipc_unified_hub.py:472-502`) fetches workstation `:8110` (`~260ms`) and immediately samples MiniPC (`~150ms`), storing both in the same `telemetry_samples` row (`delta < 0.5s`).
- **Pairwise Selection & Missing Data (`compute_analytics`, L654-691):** Excludes `None` values and requires `ws_online == 1` when either `kx` or `ky` is a `ws_*` metric (`n = 576` for WS pairs, `n = 582` for MiniPC-only pairs in live 582-sample check; `min_corr_n = 15`).
- **Scatter Plot Discrepancy (`drawScatter`, `core/dashboard.html:1325-1327`):** Filters only `!== null && !== undefined`, **without** checking `s.ws_online === 1`. In the live 60m window, `5` pre-upgrade `ws_online == 0` rows still contain `ws_cpu_pct = 0.0`, causing `drawScatter()` to plot points excluded from `_pearson()`.
- **Autocorrelation & Confidence Limitations:** Live 582-sample analysis shows strong lag-1 autocorrelation ($r_1$):
  - `ws_ram_pct`: $r_1 = 0.991$, $N = 576 \Rightarrow N_{\text{eff}} \approx 2.5$
  - `ws_gpu_temp`: $r_1 = 0.978$, $N = 576 \Rightarrow N_{\text{eff}} \approx 6.5$
  - `ws_cpu_pct`: $r_1 = 0.735$, $N = 576 \Rightarrow N_{\text{eff}} \approx 87.9$
  - `mini_cpu_pct`: $r_1 = 0.733$, $N = 582 \Rightarrow N_{\text{eff}} \approx 89.7$
  - `_pearson()` reports raw $r$ and $R^2$ without p-values, effective sample size $N_{\text{eff}}$, or Spearman rank correlation for outliers, leading slow-drift cross-host pairs (e.g., `ws_gpu_util` vs `mini_temp_c`, $r = -0.489$) to be labeled `"Moderate"` without statistical-significance caveats. Correlation does not imply causation.

### Root Cause
1. `drawScatter()` lacks the `ws_online === 1` filter used by `compute_analytics()`.
2. `_pearson()` treats autocorrelated time-series samples as i.i.d. observations and omits significance/robustness metrics.

### Source Files & Functions
- `core/minipc_unified_hub.py`: `_pearson()` (L604), `compute_analytics()` (L628)
- `core/dashboard.html`: `drawScatter()` (L1296, L1325-1327)

### Impact
Cross-host drift correlations can be over-interpreted as meaningful relationships, and scatter plots can include offline zeroed legacy rows.

### Proposed Correction
1. Add `(!isWsPair || s.ws_online === 1)` to `drawScatter()` (`core/dashboard.html:1326`).
2. Compute and display effective sample size $N_{\text{eff}}$ (Bartlett/lag-1 adjusted) and two-tailed p-value (or suppress/downgrade `"Moderate"`/`"Strong"` labels when $N_{\text{eff}} < 15$ or $p \ge 0.05$).

### Regression Test
- Verify `drawScatter()` point count `pts.length` equals `pair.n` for every `(x, y)` pair, including when `ws_online == 0` rows have non-null legacy values.

### Status: **PARTIAL PASS** (alignment sound; scatter filter & statistical confidence require correction)

---

## 6. GPU VRAM (`1772 / 2048 MB`, `90.7%` Alert, WDDM Dedicated-Budget Attribution)

### Verified Facts
- **Total VRAM Metric:** `vram_used_mb` and `vram_total_mb` (`1832.0 / 2048.0 MB` = `89.5%` live) are collected via `nvidia-smi --query-gpu=...,memory.used,memory.total,...` (`core/z440_sensor_exporter.py:287-288`), representing **physical GPU framebuffer allocation** on the Quadro P400.
- **Historical Alert:** `ws_vram_high` (`ws_vram_warn = 90.0%`) triggered at `90.7%` (`~1857 MB`) and `91.3%` (`~1870 MB`) when `nvidia-smi` physical VRAM exceeded `90.0%`, and resolved cleanly after `10.0s` hysteresis when physical VRAM dropped below `90.0%`.
- **Per-Process Attribution (`vram_processes`):** Collected via Windows PDH `\GPU Process Memory(*)\Dedicated Usage` (`core/z440_sensor_exporter.py:309-347`, 60s cache) and tagged `vram_proc_basis: "wddm_dedicated_budget"` (L699).
- **Live Non-Additivity:** At `nvidia-smi = 1832.0 MB`, the sum of the top 8 PDH `Dedicated Usage` processes is **`2274.2 MB`** (`llama-server.exe 864.8 + dwm.exe 734.6 + explorer.exe 220.2 + Obsidian.exe 169.2 + chrome.exe 154.3 + Telegram.exe 57.6 + msedgewebview2.exe 37.8 + csrss.exe 35.7`), exceeding physical 2048 MB.

### Root Cause (Expected OS Behavior)
Under Windows WDDM, `\GPU Process Memory(*)\Dedicated Usage` measures **per-process WDDM dedicated memory budget/commitments** (which WDDM can overcommit and page/evict to system RAM, and which includes per-process DWM/compositor allocations), whereas `nvidia-smi` reports **actual physical framebuffer usage** on the card. Therefore, process sums do not equal (and can exceed) `nvidia-smi` `vram_used_mb`.

### Source Files & Functions
- `core/z440_sensor_exporter.py`: `_collect_gpu()` (L282-301), `_read_vram_per_process()` (L309-347), `vram_proc_basis` (L699)
- `core/minipc_unified_hub.py`: `ws_vram_high` threshold check (L320-335)

### Impact
Data is accurate for both physical pressure (`nvidia-smi`) and per-process WDDM ranking, though users comparing the sum of rows against `2048 MB` without context may be confused.

### Proposed Correction
Keep both metrics as-is; optionally add a concise note in `dashboard.html` (`<caption>GPU VRAM Attribution (WDDM dedicated budget — may exceed physical 2048 MB due to WDDM paging)</caption>`).

### Regression Test
- Confirm `vram_used_mb <= vram_total_mb` from `nvidia-smi` and `vram_proc_basis == "wddm_dedicated_budget"` in `:8110/api/sensors`.

### Status: **PASS**

---

## Stop Gate

Per **GATE 5A** instructions, no code, configuration, or service changes have been made. Please review these findings and confirm which proposed corrections you would like approved for implementation.
