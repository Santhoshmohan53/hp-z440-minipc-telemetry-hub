-- Canonical SQLite WAL Schema for the Active Telemetry Hub
-- Source: /home/ghost_mini/telemetry_capture/hub_telemetry.db (Mini PC 192.168.137.50)
-- Managed by: core/minipc_telemetry_collector.py

CREATE TABLE snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    cpu_pct REAL,
    cpu_temp REAL,
    cpu_clock_mhz INTEGER,
    ram_pct REAL,
    ram_used_gb REAL,
    ddr4_bw_pct REAL,
    gpu_util_pct REAL,
    gpu_vram_mb REAL,
    gpu_temp REAL,
    io_total_mbs REAL,
    io_queue_weight REAL,
    ollama_loaded INTEGER,
    ollama_model TEXT,
    prompt_eval_speed REAL,
    eval_speed REAL,
    throughput REAL,
    spend_usd REAL,
    total_tokens INTEGER,
    fresh_tokens INTEGER,
    cache_hit_pct REAL,
    burn_rate REAL
);
CREATE INDEX idx_snapshots_ts ON snapshots(timestamp);

CREATE TABLE events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    event_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    details TEXT
);
CREATE INDEX idx_events_ts ON events(timestamp);

CREATE TABLE telemetry_samples (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    ws_online INTEGER NOT NULL,
    ws_cpu_pct REAL,
    ws_ram_pct REAL,
    ws_gpu_temp REAL,
    ws_gpu_util REAL,
    ws_net_down REAL,
    ws_net_up REAL,
    mini_cpu_pct REAL,
    mini_temp_c REAL,
    mini_ram_pct REAL,
    health_score INTEGER,
    raw_json TEXT
);
CREATE INDEX idx_samples_ts ON telemetry_samples(ts);

CREATE TABLE saved_chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    source TEXT,
    title TEXT,
    file_path TEXT
);

CREATE TABLE alerts_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    rule_id TEXT NOT NULL,
    severity TEXT NOT NULL,
    state TEXT NOT NULL,
    title TEXT NOT NULL,
    details TEXT
);
CREATE INDEX idx_alerts_ts ON alerts_history(ts);
