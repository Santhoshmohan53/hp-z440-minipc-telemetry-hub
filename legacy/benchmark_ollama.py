import urllib.request
import json
import time
import os

SCRATCH_DIR = r"C:\Users\user\.gemini\antigravity\brain\18522a53-cb56-4190-b9bc-b36bddc77b08\scratch"
os.makedirs(SCRATCH_DIR, exist_ok=True)
OUT_FILE = os.path.join(SCRATCH_DIR, "ollama_performance_measurement.json")

# Controlled benchmark test payload against llama3.2:3b (Hermes configured model)
TEST_PROMPT = (
    "You are a technical assistant. Explain the core differences between a thread and a process in "
    "operating systems, covering memory address space, context switching overhead, and inter-communication mechanisms."
)

payload = {
    "model": "llama3.2:3b",
    "prompt": TEST_PROMPT,
    "stream": False,
    "options": {
        "temperature": 0.0,
        "num_predict": 150
    }
}

print(f"Executing controlled benchmark against Ollama (http://127.0.0.1:11434)...")
t0 = time.time()
req = urllib.request.Request(
    "http://127.0.0.1:11434/api/generate",
    data=json.dumps(payload).encode("utf-8"),
    headers={"Content-Type": "application/json"}
)

with urllib.request.urlopen(req, timeout=180) as resp:
    raw_res = json.loads(resp.read().decode("utf-8"))
wall_clock_time = time.time() - t0

# Extract raw metrics from Ollama response
total_duration_ns = raw_res.get("total_duration", 0)
load_duration_ns = raw_res.get("load_duration", 0)
prompt_eval_count = raw_res.get("prompt_eval_count", 0)
prompt_eval_duration_ns = raw_res.get("prompt_eval_duration", 0)
eval_count = raw_res.get("eval_count", 0)
eval_duration_ns = raw_res.get("eval_duration", 0)

# Convert to seconds
total_duration_s = total_duration_ns / 1e9
load_duration_s = load_duration_ns / 1e9
prompt_eval_duration_s = prompt_eval_duration_ns / 1e9
eval_duration_s = eval_duration_ns / 1e9

# Calculate speeds
prompt_eval_rate = prompt_eval_count / prompt_eval_duration_s if prompt_eval_duration_s > 0 else 0.0
eval_rate = eval_count / eval_duration_s if eval_duration_s > 0 else 0.0

# Ingestion time comparison for Hermes full-tool payload (~10,974 tokens)
HERMES_BASELINE_PROMPT_TOKENS = 10974
HERMES_BASELINE_INGESTION_TIME_S = 96.0

projected_ingestion_time_s = HERMES_BASELINE_PROMPT_TOKENS / prompt_eval_rate if prompt_eval_rate > 0 else 0.0
time_delta_s = projected_ingestion_time_s - HERMES_BASELINE_INGESTION_TIME_S
pct_diff = ((projected_ingestion_time_s - HERMES_BASELINE_INGESTION_TIME_S) / HERMES_BASELINE_INGESTION_TIME_S) * 100

results = {
    "test_metadata": {
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
        "model": "llama3.2:3b",
        "endpoint": "http://127.0.0.1:11434/api/generate",
        "stream": False,
        "temperature": 0.0,
        "num_predict_cap": 150,
        "hardware": {
            "cpu": "Intel Xeon E5-1650 v4 (6 cores / 12 threads @ 3.60 GHz)",
            "gpu": "NVIDIA Quadro P400 (2 GB VRAM)",
            "ram": "32 GB DDR4-2133 Quad-Channel ECC"
        }
    },
    "raw_metrics_nanoseconds": {
        "total_duration": total_duration_ns,
        "load_duration": load_duration_ns,
        "prompt_eval_duration": prompt_eval_duration_ns,
        "eval_duration": eval_duration_ns,
        "prompt_eval_count": prompt_eval_count,
        "eval_count": eval_count
    },
    "calculated_timings_seconds": {
        "wall_clock_time_s": round(wall_clock_time, 3),
        "total_duration_s": round(total_duration_s, 3),
        "model_load_duration_s": round(load_duration_s, 3),
        "prompt_eval_duration_s": round(prompt_eval_duration_s, 3),
        "generation_eval_duration_s": round(eval_duration_s, 3)
    },
    "calculated_throughput_speeds": {
        "prompt_evaluation_speed_tokens_per_sec": round(prompt_eval_rate, 2),
        "token_generation_speed_tokens_per_sec": round(eval_rate, 2)
    },
    "comparison_with_hermes_baseline": {
        "hermes_baseline_prompt_tokens": HERMES_BASELINE_PROMPT_TOKENS,
        "hermes_baseline_ingestion_time_seconds": HERMES_BASELINE_INGESTION_TIME_S,
        "hermes_implied_eval_rate_tokens_per_sec": round(HERMES_BASELINE_PROMPT_TOKENS / HERMES_BASELINE_INGESTION_TIME_S, 2),
        "measured_ollama_ingestion_time_seconds": round(projected_ingestion_time_s, 2),
        "delta_seconds": round(time_delta_s, 2),
        "delta_percentage": round(pct_diff, 2)
    },
    "generated_response_snippet": raw_res.get("response", "")[:300]
}

with open(OUT_FILE, "w", encoding="utf-8") as f:
    json.dump(results, f, indent=4)

print("=== CONTROLLED BENCHMARK COMPLETE ===")
print(json.dumps(results, indent=2))
