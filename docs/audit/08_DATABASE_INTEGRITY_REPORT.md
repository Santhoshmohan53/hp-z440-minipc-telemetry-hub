# 08 — Database Integrity Report

## 1. Hub SQLite Database (`/home/ghost_mini/telemetry_capture/hub_telemetry.db`)
- **Engine & Mode:** SQLite WAL (`PRAGMA journal_mode=WAL`, `PRAGMA synchronous=NORMAL`, `busy_timeout=5000`), size `14,077,952` bytes (`~13.4 MiB`).
- **Integrity Check:** `PRAGMA integrity_check` → **`ok`**.
- **Tables & Row Counts:**
  - `telemetry_samples`: `813` rows (spanning `3.08` hours: `1795969681.39` to `1795980762.86`).
  - `saved_chats`: `135` rows.
  - `alerts_history`: `10` rows.
- **Data Integrity Defects:**
  - `25` of `41` `ws_online = 0` rows in `telemetry_samples` contain non-null stale `ws_cpu_pct` values copied from `self._last_ws`.
  - `422` of the last `500` rows (`84.4%`) have `ws_cpu_pct = 0.0`.
  - `raw_json` column is always `NULL` (`None`).
  - `telemetry_samples` lacks `collected_at` (workstation timestamp) vs `stored_at` (hub timestamp).

## 2. Saved Chats Discrepancy Investigation
- **Live Observation:** `/api/chats` returns `{"total": 135, "recent": [...]}` (`135` rows in `saved_chats` table, matching `135` `.json` files in `/home/ghost_mini/gemini_collector/saved_chats`).
- **Resolution:** Currently consistent (`135 == 135`). The `/api/status` payload does not include a `chats_count` field (the frontend fetches `/api/chats` separately via `loadChats()`). If `/api/chats` fails, `loadChats()` has an empty `catch {}` block, leaving `#chats-count` at its initial HTML placeholder (`0` or `--`).
