import os
import glob
import re
import json
import sqlite3
import datetime
from pathlib import Path

VAULT_ROOT = Path(r"C:\Users\user\Documents\Personal Memory Vault")
CHATGPT_DIR = VAULT_ROOT / "09 - ChatGPT Conversations"
GEMINI_DIR = VAULT_ROOT / "10 - Gemini Conversations"
DESKTOP_CHATGPT = Path.home() / "Desktop" / "Chat"
DESKTOP_GEMINI = Path.home() / "Desktop" / "gemini chat"

DB_PATH = r"C:\Users\user\Documents\My Workspace\TOOLS\prometheus-3.15.1.windows-amd64\token_consumption.db"

# Pricing per 1 Million tokens (USD): [input, output, cache]
PRICING_TABLE = {
    "gemini-flash": (0.075, 0.30, 0.01875),
    "gemini-pro": (1.25, 5.00, 0.3125),
    "gpt-4o": (2.50, 10.00, 1.25),
    "gpt-4o-mini": (0.15, 0.60, 0.075),
    "claude-3-5-sonnet": (3.00, 15.00, 0.30),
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
    return "default"

def compute_cost(model_name, input_tokens, output_tokens, cache_tokens):
    key = normalize_model_name(model_name)
    inp_price, out_price, cache_price = PRICING_TABLE.get(key, PRICING_TABLE["default"])
    return (
        (input_tokens / 1_000_000.0) * inp_price
        + (output_tokens / 1_000_000.0) * out_price
        + (cache_tokens / 1_000_000.0) * cache_price
    )

def parse_markdown_conversation(filepath):
    try:
        with open(filepath, "r", encoding="utf-8", errors="ignore") as f:
            content = f.read()
    except Exception:
        return None, None, []

    # Frontmatter extraction
    chat_id = None
    model = "default"
    created_at = None

    id_match = re.search(r'(?:chat_id|conversation_id):\s*["\']?([^"\']+)["\']?', content)
    if id_match:
        chat_id = id_match.group(1).strip()
    if not chat_id:
        chat_id = os.path.splitext(os.path.basename(filepath))[0]

    model_match = re.search(r'model:\s*["\']?([^"\']+)["\']?', content)
    if model_match:
        model = model_match.group(1).strip()

    date_match = re.search(r'created:\s*([^\n]+)', content)
    if date_match:
        created_at = date_match.group(1).strip().strip('"').strip("'")
    if not created_at:
        try:
            mtime = os.path.getmtime(filepath)
            created_at = datetime.datetime.utcfromtimestamp(mtime).isoformat() + "Z"
        except Exception:
            created_at = datetime.datetime.utcnow().isoformat() + "Z"

    # Split by Prompt / Response sections
    sections = re.split(r'##\s+(?:Prompt|Response):', content, flags=re.IGNORECASE)
    turns = []
    current_prompt = ""

    for sec in sections[1:]:
        sec = sec.strip()
        if "### 👤 User" in sec or sec.startswith("### User"):
            lines = [l for l in sec.splitlines() if not l.startswith("### ") and not l.startswith("*202")]
            current_prompt = "\n".join(lines).strip()
        elif "### 🤖 Assistant" in sec or sec.startswith("### Assistant"):
            lines = [l for l in sec.splitlines() if not l.startswith("### ") and not l.startswith("*202")]
            response_text = "\n".join(lines).strip()
            
            # Subword / byte approximation: 1 token ~= 4 chars of English text
            inp_tok = max(1, len(current_prompt) // 4)
            out_tok = max(1, len(response_text) // 4)
            turns.append((inp_tok, out_tok))
            current_prompt = ""

    # Fallback if split regex failed (e.g. single block or standard chat format)
    if not turns and len(content) > 100:
        total_tok = max(1, len(content) // 4)
        turns.append((int(total_tok * 0.3), int(total_tok * 0.7)))

    return chat_id, model, created_at, turns

def scan_and_ingest():
    conn = sqlite3.connect(DB_PATH, timeout=15)
    conn.execute("PRAGMA journal_mode=WAL;")
    conn.execute("PRAGMA synchronous=NORMAL;")

    targets = [
        ("gemini_web", GEMINI_DIR),
        ("gemini_web", DESKTOP_GEMINI),
        ("chatgpt_web", CHATGPT_DIR),
        ("chatgpt_web", DESKTOP_CHATGPT),
    ]

    total_ingested_files = 0
    total_turns_added = 0

    for source, directory in targets:
        if not directory.exists():
            continue
        md_files = glob.glob(str(directory / "*.md"))
        print(f"Scanning {source} in {directory}: {len(md_files)} files found")

        for filepath in md_files:
            mtime = os.path.getmtime(filepath)
            cur = conn.cursor()
            cur.execute("SELECT last_offset, last_mtime FROM file_offsets WHERE filepath = ?", (filepath,))
            row = cur.fetchone()
            if row and row[1] >= mtime:
                continue  # Already ingested

            res = parse_markdown_conversation(filepath)
            if not res or not res[3]:
                continue
            chat_id, raw_model, created_at, turns = res
            norm_model = normalize_model_name(raw_model)

            batch = []
            for step_idx, (inp, out) in enumerate(turns):
                cost = compute_cost(norm_model, inp, out, 0)
                batch.append((
                    chat_id, step_idx, source, norm_model,
                    inp, out, 0, cost, created_at
                ))

            if batch:
                conn.executemany("""
                    INSERT OR IGNORE INTO turns 
                    (session_id, step_index, source, model, input_tokens, output_tokens, cache_read_tokens, cost_usd, created_at)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """, batch)
                total_turns_added += len(batch)

            conn.execute("""
                INSERT INTO file_offsets (filepath, last_offset, last_mtime)
                VALUES (?, ?, ?)
                ON CONFLICT(filepath) DO UPDATE SET last_offset=excluded.last_offset, last_mtime=excluded.last_mtime
            """, (filepath, os.path.getsize(filepath), mtime))

            total_ingested_files += 1

        conn.commit()

    print(f"Completed: Ingested {total_ingested_files} files, {total_turns_added} new conversation turns.")
    conn.close()

if __name__ == "__main__":
    scan_and_ingest()
