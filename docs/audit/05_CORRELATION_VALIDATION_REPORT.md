# 05 — Correlation Validation Report

## 1. Window & Sample Truncation — **FAIL**
- `HubEngine.get_history(minutes=60, limit=500)` (`minipc_unified_hub.py:484-498`) applies `ORDER BY ts DESC LIMIT 500`.
- At `5.0s` active cadence, `60` minutes requires `720` samples; `LIMIT 500` silently truncates the window to ~`41.6` minutes while the UI labels it `60m`.
- `/api/correlations` returns `sample_count: 500` and omits `window_min` (`None`).

## 2. Data Alignment & Contamination — **FAIL**
- `compute_analytics()` pairs metrics by row in `telemetry_samples`. Because `25` offline rows (`ws_online=0`) contain duplicated stale `self._last_ws` values, workstation metrics are paired against live MiniPC metrics from a different time, inflating/distorting cross-host correlations.
- `422/500` (`84.4%`) recent samples have `ws_cpu_pct = 0.0`, invalidating any correlation involving `ws_cpu_pct` (`ws_cpu_pct` variance is artificially collapsed).

## 3. Statistical Rigor — **PARTIAL**
- `_pearson()` (`lines 532-553`) computes Pearson `r`, `r2`, `slope`, `intercept`, `n` with `n < 3` cutoff.
- **Gaps:**
  - `n >= 3` is statistically indefensible (`df = 1` can yield `r = ±1.0` from 3 points).
  - No p-value, confidence interval, or Spearman rank correlation for skewed/non-linear metrics (e.g., network bursts, GPU utilization spikes).
  - No explicit data-quality flag when `ws_cpu_pct` is predominantly `0.0` or offline rows are present.
