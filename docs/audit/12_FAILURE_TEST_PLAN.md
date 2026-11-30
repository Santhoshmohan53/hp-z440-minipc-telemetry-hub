# 12 — Failure & Recovery Test Plan

*(Per Gate 1 read-only rules, disruptive tests were NOT executed; status is `NOT EXECUTED` unless observed passively in live history.)*

| Test ID | Scenario | Preconditions | Test Method | Expected Result | Status |
| :--- | :--- | :--- | :--- | :--- | :--- |
| TEST 1 | Workstation disconnects from network | Hub polling `:8110` | Block `:8110` or stop exporter | `workstation_online=false`, `ws_offline` after gate, no stale `telemetry_samples` writes, clean recovery | **NOT EXECUTED** (passive history shows false `ws_offline` from 4s timeout + stale `self._last_ws` written to DB) |
| TEST 2 | One collector stops responding | `:8110` running | Simulate failure in `_read_gpu` or `_read_reliability` | Affected fields `null`, unrelated collectors continue, collector error recorded | **NOT EXECUTED** |
| TEST 3 | GPU telemetry unavailable | `nvidia-smi` fails | Simulate `nvidia-smi` error | `gpu.available=false`, no `0`s, health/monitoring reflects collector fault | **NOT EXECUTED** |
| TEST 4 | High VRAM allocation persists | VRAM > 90% | Allocate > 1844 MB VRAM | `ws_vram_high` triggers after entry gate, recovers with 10s hysteresis | **PARTIAL (PASSIVE)** (`alerts_history` id 7/8 shows `91.3% > 90.0%` ACTIVE → RESOLVED) |
| TEST 5 | Inference service stops | `:8089` running | Stop `llama-server.exe` | `llama.online=false`, `llama_chat.up=false`, system telemetry continues | **NOT EXECUTED** |
| TEST 6 | Database temporarily unavailable | `:8085` running | Simulate SQLite lock/error | DB error surfaced in `/api/status` & UI, no silent data loss | **NOT EXECUTED** |
| TEST 7 | One collector becomes slow | `:8110` running | Cold `reliability` (2.36s) + `vram_proc` (1.92s) | Other collectors unaffected, no `:8110` timeout | **FAIL (PASSIVE)** (cold sync execution >4.0s causes `ws_offline`) |
| TEST 8 | Stale telemetry returned by API | `ws_online=false` | Inspect `/api/status` & UI | Stale data clearly badged STALE, never written as live | **FAIL (CODE)** (`self._last_ws` written to DB and shown on tiles) |
| TEST 9 | Clock difference between hosts | Both hosts up | Measure `ws_now - mini_ts` | Clock skew measured (`0.212s` observed), pairing tolerance documented | **PASS (MEASURED)** (`0.212s` skew; tolerance not yet enforced in code) |
| TEST 10 | Optional service stopped | `ollama`/`comfyui` down | Inspect `/api/status` & alerts | `up=false` shown as optional/stopped, no critical incident | **PASS (PASSIVE)** (`ollama`, `comfyui`, `llama_embed` down without false incident) |
