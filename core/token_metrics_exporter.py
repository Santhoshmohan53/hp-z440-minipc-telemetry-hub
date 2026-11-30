"""
LLM Token & Cost Observability Exporter (Production Service)
Integrates Antigravity agent sessions, external LLM APIs, and Chrome/mobile web apps (ChatGPT, Gemini).
Exposes Prometheus metrics on 127.0.0.1:9470, provides an ingestion API at /api/ingest,
and autonomously maintains a periodic atomic snapshot in the Obsidian Personal Memory Vault.
Includes an automated 15-minute sync loop for Desktop & Vault web conversation exports.
"""

import datetime
import glob
import json
import os
import sqlite3
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DB_PATH = os.path.join(BASE_DIR, "token_consumption.db")
ANTIGRAVITY_BRAIN_DIR = os.path.expanduser(r"~\.gemini\antigravity\brain")
LISTEN_HOST = "0.0.0.0"
LISTEN_PORT = 9470
POLL_INTERVAL_SECONDS = 30
WEB_SYNC_INTERVAL_SECONDS = 900       # Run desktop/vault web export sync every 15 minutes
OBSIDIAN_SYNC_INTERVAL_SECONDS = 3600 # Force refresh summary note at least hourly

VAULT_DIR = os.path.join(os.path.expanduser("~"), r"Documents\Personal Memory Vault\AgentMemory\Metrics")
VAULT_LEDGER_PATH = os.path.join(VAULT_DIR, "llm_token_ledger.md")
DESKTOP_SYNC_SCRIPT = r"C:\Users\user\Documents\My Workspace\ONSIT\phoneinfoga_Darwin_x86_64\phoneinfoga_Windows_i386\gemini_obsidian_exporter\sync_desktop_exports_to_vault.py"
VAULT_SCANNER_SCRIPT = os.path.join(BASE_DIR, "vault_web_scanner.py")
CODEX_SCANNER_SCRIPT = os.path.join(BASE_DIR, "codex_desktop_scanner.py")
CHROME_SCRAPER_SCRIPT = os.path.join(BASE_DIR, "chrome_web_scraper_daemon.py")

DESKTOP_DIR = os.path.join(os.path.expanduser("~"), "Desktop")
DESKTOP_CHATGPT_DIR = os.path.join(DESKTOP_DIR, "Chat")
DESKTOP_GEMINI_DIR = os.path.join(DESKTOP_DIR, "gemini chat")

VAULT_BASE_DIR = os.path.join(os.path.expanduser("~"), r"Documents\Personal Memory Vault")
VAULT_CHATGPT_DIR = os.path.join(VAULT_BASE_DIR, "09 - ChatGPT Conversations")
VAULT_GEMINI_DIR = os.path.join(VAULT_BASE_DIR, "10 - Gemini Conversations")

def sanitize_filename(name, max_length=80):
    import re
    if not name or not name.strip():
        return "Untitled Conversation"
    clean = re.sub(r'[<>:"/\\|?*\x00-\x1f]', '-', name)
    clean = re.sub(r'-+', '-', clean).strip('. -')
    stem = clean.split('.')[0].upper()
    if stem in ("CON", "PRN", "AUX", "NUL", "COM1", "COM2", "LPT1"):
        clean = f"_{clean}"
    if len(clean) > max_length:
        clean = clean[:max_length].rstrip('. -')
    return clean or "Untitled"

def handle_save_chat(data):
    source = data.get("source", "gemini_web")
    chat_id = str(data.get("chat_id", "")).strip()
    title = str(data.get("title", "Untitled")).strip()
    markdown_content = data.get("markdown", "")
    message_count = int(data.get("message_count", 0) or 0)
    user_message_count = int(data.get("user_message_count", 0) or 0)
    assistant_message_count = int(data.get("assistant_message_count", 0) or max(0, message_count - user_message_count))
    token_count = int(data.get("token_count", 0) or 0)
    model = data.get("model", "gemini-2.0-flash" if "gemini" in source else "gpt-4o")

    if not chat_id or not markdown_content:
        return {"status": "error", "message": "Missing chat_id or markdown content"}

    desktop_folder = DESKTOP_GEMINI_DIR if "gemini" in source else DESKTOP_CHATGPT_DIR
    vault_folder = VAULT_GEMINI_DIR if "gemini" in source else VAULT_CHATGPT_DIR
    os.makedirs(desktop_folder, exist_ok=True)
    os.makedirs(vault_folder, exist_ok=True)

    # 1. Rigorous Data-Loss Prevention: check existing manifest
    manifest_path = os.path.join(vault_folder, "_export_manifest.json")
    manifest = {}
    if os.path.exists(manifest_path):
        try:
            with open(manifest_path, "r", encoding="utf-8") as f:
                manifest = json.load(f)
        except Exception:
            manifest = {}
    convs = manifest.setdefault("conversations", {})
    existing = convs.get(chat_id, {})
    prev_msgs = existing.get("message_count", 0)
    prev_user = existing.get("user_message_count", 0)

    # Reject if incoming has fewer turns than what is already securely recorded
    if prev_msgs > message_count and prev_user >= user_message_count:
        return {
            "status": "skipped",
            "reason": f"Data loss prevention: existing record has {prev_msgs} msgs (incoming has {message_count})",
            "chat_id": chat_id
        }

    # 2. Determine consistent filename
    clean_title = sanitize_filename(title)
    existing_filename = existing.get("filename")
    if existing_filename and os.path.exists(os.path.join(desktop_folder, existing_filename)):
        filename = existing_filename
    else:
        date_slug = datetime.datetime.now().strftime("%Y%m%d-%H%M")
        prefix = "Gemini" if "gemini" in source else "ChatGPT"
        filename = f"{prefix}-{clean_title}-{date_slug}.md"

    # 3. Dual-Save: Desktop + Obsidian Vault
    desktop_filepath = os.path.join(desktop_folder, filename)
    vault_filepath = os.path.join(vault_folder, filename)
    with open(desktop_filepath, "w", encoding="utf-8") as f:
        f.write(markdown_content)
    with open(vault_filepath, "w", encoding="utf-8") as f:
        f.write(markdown_content)

    # 4. Update manifest in both Desktop and Vault
    now_iso = datetime.datetime.utcnow().isoformat() + "Z"
    convs[chat_id] = {
        "title": title,
        "filename": filename,
        "created": existing.get("created", now_iso),
        "updated": now_iso,
        "message_count": message_count,
        "user_message_count": user_message_count,
        "assistant_message_count": assistant_message_count,
        "token_count": token_count,
        "model": model
    }
    manifest["last_export"] = now_iso
    manifest["total_conversations"] = len(convs)
    manifest["total_messages"] = sum(c.get("message_count", 0) for c in convs.values())
    manifest["total_tokens"] = sum(c.get("token_count", 0) for c in convs.values())

    with open(manifest_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)
    desktop_manifest = os.path.join(desktop_folder, "_export_manifest.json")
    with open(desktop_manifest, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    # 5. Record tokens in SQLite database & sync to Obsidian ledger
    inp_tokens = user_message_count * 150
    out_tokens = max(0, token_count - inp_tokens)
    ledger.record_turn(chat_id, message_count, source, model, inp_tokens, out_tokens, 0, now_iso)
    ledger.sync_to_obsidian(force=True)

    return {
        "status": "saved",
        "chat_id": chat_id,
        "filename": filename,
        "messages": message_count,
        "user_messages": user_message_count,
        "tokens": token_count
    }

# Pricing per 1 Million tokens (USD): [input, output, cache]
PRICING_TABLE = {
    "gemini-flash": (0.075, 0.30, 0.01875),
    "gemini-pro": (1.25, 5.00, 0.3125),
    "gpt-4o": (2.50, 10.00, 1.25),
    "gpt-4o-mini": (0.15, 0.60, 0.075),
    "claude-3-5-sonnet": (3.00, 15.00, 0.30),
    "claude-3-5-haiku": (0.80, 4.00, 0.08),
    "ollama": (0.0, 0.0, 0.0),
    "default": (0.10, 0.40, 0.02)
}


def normalize_model_name(name):
    if not name:
        return "gemini-flash"
    n = name.lower()
    if "flash" in n:
        return "gemini-flash"
    elif "pro" in n or "gemini" in n:
        return "gemini-pro"
    elif "4o-mini" in n or "bidi-mini" in n:
        return "gpt-4o-mini"
    elif "4o" in n or "chatgpt" in n:
        return "gpt-4o"
    elif "haiku" in n:
        return "claude-3-5-haiku"
    elif "claude" in n or "sonnet" in n:
        return "claude-3-5-sonnet"
    elif "ollama" in n or "llama" in n or "qwen" in n:
        return "ollama"
    return "default"


def compute_cost(model_name, input_tokens, output_tokens, cache_tokens):
    key = normalize_model_name(model_name)
    inp_price, out_price, cache_price = PRICING_TABLE.get(key, PRICING_TABLE["default"])
    return (
        (input_tokens / 1_000_000.0) * inp_price
        + (output_tokens / 1_000_000.0) * out_price
        + (cache_tokens / 1_000_000.0) * cache_price
    )


class TokenLedger:
    def __init__(self, db_path):
        self.db_path = db_path
        self._lock = threading.Lock()
        self._last_obsidian_sync = 0
        self._init_db()

    def _get_connection(self):
        conn = sqlite3.connect(self.db_path, timeout=10)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=NORMAL;")
        return conn

    def _init_db(self):
        with self._lock, self._get_connection() as conn:
            conn.execute("""
                CREATE TABLE IF NOT EXISTS turns (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    session_id TEXT,
                    step_index INTEGER,
                    source TEXT,
                    model TEXT,
                    input_tokens INTEGER,
                    output_tokens INTEGER,
                    cache_read_tokens INTEGER,
                    cost_usd REAL,
                    created_at TEXT,
                    UNIQUE(session_id, step_index, source)
                )
            """)
            conn.execute("""
                CREATE TABLE IF NOT EXISTS file_offsets (
                    filepath TEXT PRIMARY KEY,
                    last_offset INTEGER,
                    last_mtime REAL
                )
            """)
            conn.commit()

    def record_turn(self, session_id, step_index, source, model, input_tokens, output_tokens, cache_read_tokens, created_at):
        norm_model = normalize_model_name(model)
        cost = compute_cost(norm_model, input_tokens, output_tokens, cache_read_tokens)
        with self._lock, self._get_connection() as conn:
            conn.execute("""
                INSERT OR IGNORE INTO turns 
                (session_id, step_index, source, model, input_tokens, output_tokens, cache_read_tokens, cost_usd, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """, (session_id, step_index, source, norm_model, input_tokens, output_tokens, cache_read_tokens, cost, created_at))
            conn.commit()

    def record_batch(self, turns_batch, offset_info=None):
        if not turns_batch and not offset_info:
            return
        with self._lock, self._get_connection() as conn:
            if turns_batch:
                conn.executemany("""
                    INSERT OR IGNORE INTO turns 
                    (session_id, step_index, source, model, input_tokens, output_tokens, cache_read_tokens, cost_usd, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, turns_batch)
            if offset_info:
                filepath, offset, mtime = offset_info
                conn.execute("""
                    INSERT INTO file_offsets (filepath, last_offset, last_mtime)
                    VALUES (?, ?, ?)
                    ON CONFLICT(filepath) DO UPDATE SET last_offset=excluded.last_offset, last_mtime=excluded.last_mtime
                """, (filepath, offset, mtime))
            conn.commit()

    def get_metrics_summary(self):
        with self._lock, self._get_connection() as conn:
            cursor = conn.cursor()
            cursor.execute("""
                SELECT source, model, 
                       SUM(input_tokens), 
                       SUM(output_tokens), 
                       SUM(cache_read_tokens), 
                       SUM(cost_usd),
                       COUNT(DISTINCT session_id)
                FROM turns
                GROUP BY source, model
            """)
            rows = cursor.fetchall()
            return rows

    def get_file_offset(self, filepath):
        with self._lock, self._get_connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT last_offset, last_mtime FROM file_offsets WHERE filepath = ?", (filepath,))
            row = cur.fetchone()
            return (row[0], row[1]) if row else (0, 0.0)

    def get_all_file_offsets(self):
        with self._lock, self._get_connection() as conn:
            cur = conn.cursor()
            cur.execute("SELECT filepath, last_offset, last_mtime FROM file_offsets")
            return {row[0]: (row[1], row[2]) for row in cur.fetchall()}

    def sync_to_obsidian(self, force=False):
        now = time.time()
        if not force and (now - self._last_obsidian_sync < 60):
            return

        try:
            os.makedirs(VAULT_DIR, exist_ok=True)
            rows = self.get_metrics_summary()

            total_inp = sum((r[2] or 0) for r in rows)
            total_out = sum((r[3] or 0) for r in rows)
            total_cache = sum((r[4] or 0) for r in rows)
            total_cost = sum((r[5] or 0.0) for r in rows)
            total_tokens = total_inp + total_out + total_cache
            cache_efficiency = (total_cache / (total_inp + total_cache) * 100) if (total_inp + total_cache) > 0 else 0.0
            updated_str = datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S")

            md = [
                "# LLM Token Consumption Ledger",
                f"> **Last Synced:** `{updated_str}` | **Total Spend:** `${total_cost:.2f}` | **Cache Efficiency:** `{cache_efficiency:.1f}%`",
                "",
                "### Global Aggregates",
                f"- **Total Tokens:** `{total_tokens:,}`",
                f"- **Fresh Input:** `{total_inp:,}`",
                f"- **Model Output:** `{total_out:,}`",
                f"- **Cached Context:** `{total_cache:,}`",
                f"- **Estimated Spend:** `${total_cost:.4f}`",
                "",
                "### Breakdown by Platform & Model",
                "| Source | Model | Input | Output | Cached | Est. Cost | Sessions |",
                "| :--- | :--- | :--- | :--- | :--- | :--- | :--- |"
            ]

            for r in rows:
                src, mdl, inp, out, cache, cost, sess = r
                md.append(f"| {src} | `{mdl}` | {(inp or 0):,} | {(out or 0):,} | {(cache or 0):,} | ${(cost or 0.0):.4f} | {sess or 0} |")

            md.append("")
            md.append("*(Auto-synced by `token_metrics_exporter.py` background service)*\n")

            temp_path = VAULT_LEDGER_PATH + ".tmp"
            with open(temp_path, "w", encoding="utf-8") as f:
                f.write("\n".join(md))
            os.replace(temp_path, VAULT_LEDGER_PATH)
            self._last_obsidian_sync = now
        except Exception:
            pass


ledger = TokenLedger(DB_PATH)


class AntigravityScanner:
    @staticmethod
    def scan_once():
        pattern = os.path.join(ANTIGRAVITY_BRAIN_DIR, "*", ".system_generated", "logs", "transcript.jsonl")
        files = glob.glob(pattern)
        new_data_found = False
        all_offsets = ledger.get_all_file_offsets()

        for filepath in files:
            try:
                mtime = os.path.getmtime(filepath)
                last_offset, last_mtime = all_offsets.get(filepath, (0, 0.0))
                if mtime <= last_mtime and last_offset > 0:
                    continue

                session_id = os.path.basename(os.path.dirname(os.path.dirname(os.path.dirname(filepath))))
                current_model = "gemini-flash"
                turns_batch = []

                with open(filepath, "r", encoding="utf-8", errors="ignore") as f:
                    if last_offset > 0:
                        f.seek(last_offset)
                    while True:
                        line = f.readline()
                        if not line:
                            break
                        line_str = line.strip()
                        if not line_str:
                            continue
                        try:
                            item = json.loads(line_str)
                            content = str(item.get("content", ""))
                            if "Model Selection" in content:
                                if "Flash" in content:
                                    current_model = "gemini-flash"
                                elif "Pro" in content:
                                    current_model = "gemini-pro"

                            inp = int(item.get("input_tokens", 0) or 0)
                            out = int(item.get("output_tokens", 0) or 0)
                            cache = int(item.get("cache_read_tokens", 0) or 0)
                            step_index = int(item.get("step_index", 0) or 0)
                            created_at = item.get("created_at", datetime.datetime.utcnow().isoformat() + "Z")

                            if inp > 0 or out > 0 or cache > 0:
                                norm_model = normalize_model_name(current_model)
                                cost = compute_cost(norm_model, inp, out, cache)
                                turns_batch.append((
                                    session_id, step_index, "antigravity", norm_model,
                                    inp, out, cache, cost, created_at
                                ))
                        except Exception:
                            continue
                    new_offset = f.tell()
                    if turns_batch or new_offset > last_offset:
                        ledger.record_batch(turns_batch, offset_info=(filepath, new_offset, mtime))
                        new_data_found = True
            except Exception:
                continue

        if new_data_found:
            ledger.sync_to_obsidian()


def run_web_desktop_vault_sync():
    """Runs the Codex desktop scanner, desktop sync script, and vault markdown scanner."""
    no_win = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
    try:
        if os.path.exists(CODEX_SCANNER_SCRIPT):
            subprocess.run([sys.executable, CODEX_SCANNER_SCRIPT], capture_output=True, timeout=120, creationflags=no_win)
    except Exception:
        pass

    try:
        if os.path.exists(DESKTOP_SYNC_SCRIPT):
            subprocess.run([sys.executable, DESKTOP_SYNC_SCRIPT], capture_output=True, timeout=60, creationflags=no_win)
    except Exception:
        pass

    try:
        if os.path.exists(VAULT_SCANNER_SCRIPT):
            subprocess.run([sys.executable, VAULT_SCANNER_SCRIPT], capture_output=True, timeout=60, creationflags=no_win)
    except Exception:
        pass

    ledger.sync_to_obsidian(force=True)


def background_worker():
    last_web_sync = 0
    last_hourly_sync = time.time()

    while True:
        try:
            # 1. Antigravity real-time scan
            AntigravityScanner.scan_once()

            # 2. Periodic Desktop & Vault Web Export Sync (every 15 minutes)
            now = time.time()
            if now - last_web_sync >= WEB_SYNC_INTERVAL_SECONDS:
                run_web_desktop_vault_sync()
                last_web_sync = now

            # 3. Hourly Obsidian snapshot sync
            if now - last_hourly_sync >= OBSIDIAN_SYNC_INTERVAL_SECONDS:
                ledger.sync_to_obsidian(force=True)
                last_hourly_sync = now
        except Exception:
            pass
        time.sleep(POLL_INTERVAL_SECONDS)


class MetricsHandler(BaseHTTPRequestHandler):
    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, Authorization")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.end_headers()

    def do_GET(self):
        if self.path == "/metrics" or self.path.startswith("/metrics?"):
            self.send_response(200)
            self.send_header("Content-Type", "text/plain; version=0.0.4; charset=utf-8")
            self.send_cors_headers()
            self.end_headers()

            rows = ledger.get_metrics_summary()
            lines = [
                "# HELP llm_exporter_up Exporter operational status",
                "# TYPE llm_exporter_up gauge",
                "llm_exporter_up 1",
                "# HELP llm_tokens_total Cumulative tokens consumed by LLMs",
                "# TYPE llm_tokens_total counter",
                "# HELP llm_cost_estimated_usd_total Estimated cost in USD based on standard token pricing",
                "# TYPE llm_cost_estimated_usd_total counter",
                "# HELP llm_active_sessions_total Distinct active sessions recorded",
                "# TYPE llm_active_sessions_total gauge"
            ]

            total_input = 0
            total_output = 0
            total_cached = 0
            total_cost = 0.0

            for row in rows:
                source, model, inp, out, cache, cost, sessions = row
                inp = inp or 0
                out = out or 0
                cache = cache or 0
                cost = cost or 0.0
                sessions = sessions or 0

                total_input += inp
                total_output += out
                total_cached += cache
                total_cost += cost

                lines.append(f'llm_tokens_total{{source="{source}",model="{model}",type="input"}} {inp}')
                lines.append(f'llm_tokens_total{{source="{source}",model="{model}",type="output"}} {out}')
                lines.append(f'llm_tokens_total{{source="{source}",model="{model}",type="cached"}} {cache}')
                lines.append(f'llm_cost_estimated_usd_total{{source="{source}",model="{model}"}} {cost:.6f}')
                lines.append(f'llm_active_sessions_total{{source="{source}",model="{model}"}} {sessions}')

            lines.append(f'llm_tokens_aggregate_total{{type="input"}} {total_input}')
            lines.append(f'llm_tokens_aggregate_total{{type="output"}} {total_output}')
            lines.append(f'llm_tokens_aggregate_total{{type="cached"}} {total_cached}')
            lines.append(f'llm_tokens_aggregate_total{{type="all"}} {total_input + total_output + total_cached}')
            lines.append(f'llm_cost_aggregate_usd_total {total_cost:.6f}')

            output_text = "\n".join(lines) + "\n"
            self.wfile.write(output_text.encode("utf-8"))
        elif self.path == "/health":
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.end_headers()
            self.wfile.write(b'{"status": "ok", "service": "llm_token_exporter"}')
        else:
            self.send_response(404)
            self.end_headers()

    def do_POST(self):
        if self.path == "/api/ingest":
            try:
                length = int(self.headers.get("Content-Length", 0))
                body = self.rfile.read(length)
                data = json.loads(body.decode("utf-8"))

                source = data.get("source", "external_api")
                model = data.get("model", "default")
                inp = int(data.get("input_tokens", 0) or 0)
                out = int(data.get("output_tokens", 0) or 0)
                cache = int(data.get("cache_read_tokens", 0) or data.get("cached_tokens", 0) or 0)
                session_id = data.get("session_id", f"ext-{int(time.time()*1000)}")
                step_index = int(data.get("step_index", 0) or int(time.time()))
                created_at = data.get("created_at", datetime.datetime.utcnow().isoformat() + "Z")

                ledger.record_turn(session_id, step_index, source, model, inp, out, cache, created_at)
                ledger.sync_to_obsidian()

                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(b'{"status": "recorded"}')
            except Exception as e:
                self.send_response(400)
                self.send_header("Content-Type", "application/json")
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(json.dumps({"error": str(e)}).encode("utf-8"))
        elif self.path == "/api/save_chat":
            try:
                length = int(self.headers.get("Content-Length", 0))
                body = self.rfile.read(length)
                data = json.loads(body.decode("utf-8"))
                result = handle_save_chat(data)
                code = 200 if result.get("status") in ("saved", "skipped") else 400
                self.send_response(code)
                self.send_header("Content-Type", "application/json")
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(json.dumps(result).encode("utf-8"))
            except Exception as e:
                self.send_response(500)
                self.send_header("Content-Type", "application/json")
                self.send_cors_headers()
                self.end_headers()
                self.wfile.write(json.dumps({"status": "error", "error": str(e)}).encode("utf-8"))
        else:
            self.send_response(404)
            self.send_cors_headers()
            self.end_headers()

    def log_message(self, format, *args):
        return


def main():
    AntigravityScanner.scan_once()
    ledger.sync_to_obsidian(force=True)

    worker_thread = threading.Thread(target=background_worker, daemon=True)
    worker_thread.start()

    ThreadingHTTPServer.allow_reuse_address = True
    server = ThreadingHTTPServer((LISTEN_HOST, LISTEN_PORT), MetricsHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        ledger.sync_to_obsidian(force=True)
        server.shutdown()


if __name__ == "__main__":
    main()
