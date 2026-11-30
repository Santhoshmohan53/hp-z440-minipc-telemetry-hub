# 11 — Frontend Functional Audit (`core/dashboard.html`)

## 1. Accuracy & State Representation Findings — **FAIL**
1. **Missing Data Plotted as Zero (`drawTrendChart`, line 1394):**
   `const v = Number(row[s.key] ?? 0);` converts `null`/`undefined` values to `0`, visually fabricating zero-drops during offline or failed collector windows instead of breaking the line.
2. **Stale Workstation Values Displayed While Offline (`renderStatus`, lines 1051–1081):**
   Because `/api/status` returns `self._last_ws` when `workstation_online === false`, `renderStatus` continues displaying stale CPU/RAM/GPU numbers with only a subtle `OFFLINE · age Xs` text change.
3. **Sleeping Inference Engine Throughput (`line 1178`):**
   Displays `178.8 / 27.2 t/s` (`prompt_tok_s / gen_tok_s`) even when `llama-sleep-badge` reads `SLEEPING`, without distinguishing lifetime cumulative average from live throughput.
4. **Silent Fetch Error Handling (`lines 1450, 1466, 1601`):**
   `loadChats()` and `loadOperations()` swallow exceptions with `catch {}`, and initial `fetch("/api/status")` has no `.catch()`, leaving stale/placeholder values (such as `0` chats) with no error banner.
5. **Misleading Window Label (`line 1430`):**
   `summary-window-label` displays `60m` even though `/api/history?minutes=60` is capped at `LIMIT 500` (~`41.6m` at 5s cadence).
6. **VRAM Process Sum vs Physical VRAM (`line 1171`):**
   Displays PDH WDDM dedicated usage (`sum 2225.3 MB`) without noting it is WDDM virtualized budget rather than physical `nvidia-smi` framebuffer (`1765 MB`).
