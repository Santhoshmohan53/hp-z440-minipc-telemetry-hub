-- Canonical SQLite WAL Schema for the Active Telemetry Hub
-- Source: /home/ghost_mini/telemetry_capture/hub_telemetry.db (Mini PC 192.168.137.50)
-- Managed by: core/minipc_telemetry_collector.py

CREATE TABLE IF NOT EXISTS schema_migrations (
    version INTEGER PRIMARY KEY,
    name TEXT NOT NULL,
    applied_utc TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS machines (
    machine_id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    os TEXT,
    host_ip TEXT,
    last_seen_utc TEXT,
    status TEXT NOT NULL DEFAULT 'UNKNOWN'
);

CREATE TABLE IF NOT EXISTS metric_definitions (
    metric_id TEXT PRIMARY KEY,
    unit TEXT NOT NULL,
    source TEXT NOT NULL,
    warn_threshold REAL,
    crit_threshold REAL
);

CREATE TABLE IF NOT EXISTS collection_health (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts_utc TEXT NOT NULL,
    machine_id TEXT NOT NULL,
    source_name TEXT NOT NULL,
    status TEXT NOT NULL,
    error_message TEXT,
    latency_ms REAL
);
CREATE INDEX IF NOT EXISTS idx_collection_health_ts ON collection_health(ts_utc);

CREATE TABLE IF NOT EXISTS snapshots (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    sample_id TEXT,
    timestamp TEXT NOT NULL,
    source_ts_utc TEXT,
    collector_ts_utc TEXT,
    clock_skew_sec REAL,
    quality TEXT DEFAULT 'LIVE',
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
CREATE INDEX IF NOT EXISTS idx_snapshots_ts ON snapshots(timestamp);
CREATE UNIQUE INDEX IF NOT EXISTS idx_snapshots_sample_id ON snapshots(sample_id) WHERE sample_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    timestamp TEXT NOT NULL,
    event_type TEXT NOT NULL,
    summary TEXT NOT NULL,
    details TEXT
);
CREATE INDEX IF NOT EXISTS idx_events_ts ON events(timestamp);

CREATE TABLE IF NOT EXISTS telemetry_samples (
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
CREATE INDEX IF NOT EXISTS idx_samples_ts ON telemetry_samples(ts);

CREATE TABLE IF NOT EXISTS saved_chats (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    source TEXT,
    title TEXT,
    file_path TEXT
);

CREATE TABLE IF NOT EXISTS alerts_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts REAL NOT NULL,
    rule_id TEXT NOT NULL,
    severity TEXT NOT NULL,
    state TEXT NOT NULL,
    title TEXT NOT NULL,
    details TEXT
);
CREATE INDEX IF NOT EXISTS idx_alerts_ts ON alerts_history(ts);

CREATE TABLE IF NOT EXISTS incidents (
    incident_id TEXT PRIMARY KEY,
    machine_id TEXT NOT NULL,
    metric TEXT NOT NULL,
    trigger_value REAL,
    threshold REAL,
    first_observed_utc TEXT NOT NULL,
    last_observed_utc TEXT NOT NULL,
    state TEXT NOT NULL,
    severity TEXT NOT NULL,
    acknowledged INTEGER NOT NULL DEFAULT 0,
    silenced_until_utc TEXT,
    supporting_evidence TEXT,
    recovery_evidence TEXT,
    notes_json TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX IF NOT EXISTS idx_incidents_state ON incidents(state);

CREATE TABLE IF NOT EXISTS inference_sessions (
    session_id TEXT PRIMARY KEY,
    machine_id TEXT NOT NULL,
    engine TEXT NOT NULL,
    model TEXT NOT NULL,
    started_utc TEXT NOT NULL,
    last_seen_utc TEXT NOT NULL,
    state TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inference_requests (
    request_id TEXT PRIMARY KEY,
    ts_utc TEXT NOT NULL,
    engine TEXT NOT NULL,
    model TEXT NOT NULL,
    prompt_tokens INTEGER,
    gen_tokens INTEGER,
    prompt_tok_s REAL,
    gen_tok_s REAL,
    duration_ms REAL
);
CREATE INDEX IF NOT EXISTS idx_inf_req_ts ON inference_requests(ts_utc);

CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ts_utc TEXT NOT NULL,
    actor TEXT NOT NULL,
    action TEXT NOT NULL,
    target TEXT NOT NULL,
    prev_state TEXT,
    next_state TEXT,
    details TEXT
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log(ts_utc);
