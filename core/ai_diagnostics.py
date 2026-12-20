#!/usr/bin/env python3
"""
Read-only Evidence-Based Diagnostics & Optional Local LLM Synthesis
-------------------------------------------------------------------
Produces deterministic bottleneck/anomaly reports from live telemetry,
baselines, correlations, and active incidents. Strictly separates measured
FACTS (with source + timestamp) from HYPOTHESES, never asserts causation
from correlation, and optionally calls local llama.cpp (:8089) for concise
narrative synthesis without blocking the 1 Hz collection pipeline.
"""

from __future__ import annotations

import datetime
import json
import os
import time
import urllib.request

DEFAULT_LLAMA_CHAT_URL = os.environ.get(
    "DIAGNOSTICS_LLAMA_URL", "http://127.0.0.1:8089/v1/chat/completions"
)


def _utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def build_diagnostic_report(
    telemetry_payload: dict,
    baselines: dict | None = None,
    correlations: dict | None = None,
    *,
    z_threshold: float = 2.0,
) -> dict:
    """Build a deterministic, read-only diagnostic report from telemetry snapshots."""
    now_iso = _utc_now_iso()
    profiles = telemetry_payload.get("profiles") or {}
    z440 = profiles.get("z440") or {}
    ws_online = bool(telemetry_payload.get("workstationOnline"))
    ws_stale = bool(telemetry_payload.get("workstationStale"))
    incidents = telemetry_payload.get("incidents") or []

    facts: list[dict] = []
    hypotheses: list[dict] = []
    recommendations: list[str] = []

    ts_z440 = z440.get("sampledAtIso") or now_iso

    # 1. Connectivity / staleness check
    if not ws_online:
        facts.append({
            "kind": "FACT",
            "category": "connectivity",
            "metric": "workstationOnline",
            "value": False,
            "severity": "critical",
            "source": z440.get("sourceId") or "minipc-collector",
            "timestamp": now_iso,
            "summary": "HP Z440 workstation is offline (no recent push frames).",
        })
        recommendations.append("Verify z440_telemetry_pusher.py is running on the HP Z440 and can reach Mini PC :8085.")
    elif ws_stale:
        age = telemetry_payload.get("workstationAgeSec")
        facts.append({
            "kind": "FACT",
            "category": "connectivity",
            "metric": "workstationAgeSec",
            "value": age,
            "unit": "s",
            "severity": "warning",
            "source": "minipc-collector",
            "timestamp": now_iso,
            "summary": f"HP Z440 push stream is stale (age={age}s).",
        })

    # 2. Active incidents
    active_incidents = [i for i in incidents if str(i.get("state") or i.get("status") or "").lower() == "active"]
    for inc in active_incidents:
        facts.append({
            "kind": "FACT",
            "category": "alert",
            "metric": inc.get("id"),
            "value": inc.get("status") or inc.get("state"),
            "severity": inc.get("severity") or "warning",
            "source": inc.get("sourceId") or "alert-engine",
            "timestamp": inc.get("timestamp") or now_iso,
            "summary": f"Active incident {inc.get('id')}: {inc.get('title')} ({inc.get('rca') or 'threshold triggered'}).",
        })

    # 3. Deterministic hardware bottleneck signals
    if ws_online:
        vram_used = z440.get("gpuVramUsed")
        vram_total = z440.get("gpuVramTotal")
        if isinstance(vram_used, (int, float)) and isinstance(vram_total, (int, float)) and vram_total > 0:
            vram_pct = round(vram_used * 100.0 / vram_total, 1)
            if vram_pct >= 88.0:
                facts.append({
                    "kind": "FACT",
                    "category": "gpu_vram",
                    "metric": "gpuVramPct",
                    "value": vram_pct,
                    "unit": "%",
                    "severity": "critical" if vram_pct >= 94.0 else "warning",
                    "source": "NVML",
                    "timestamp": ts_z440,
                    "summary": f"Quadro P400 VRAM pressure is {vram_pct}% ({vram_used}/{vram_total} GB).",
                })
                hypotheses.append({
                    "kind": "HYPOTHESIS",
                    "category": "gpu_vram",
                    "confidence": "HIGH",
                    "causal_claim": False,
                    "summary": "2 GB VRAM headroom is nearly exhausted; GPU offload of LLMs risks OOM or silent CPU fallback.",
                })
                recommendations.append("Keep llama.cpp CPU-only (-t 6) on Z440 and check CUDA consumers (e.g., Whisper STT) before GPU workloads.")

        cpu_temp = z440.get("cpuTemp")
        if isinstance(cpu_temp, (int, float)) and cpu_temp >= 75.0:
            facts.append({
                "kind": "FACT",
                "category": "thermal",
                "metric": "cpuTemp",
                "value": cpu_temp,
                "unit": "°C",
                "severity": "critical" if cpu_temp >= 82.0 else "warning",
                "source": z440.get("sensorProvider") or "LHM",
                "timestamp": ts_z440,
                "summary": f"CPU temperature is elevated at {cpu_temp} °C.",
            })
            recommendations.append("Inspect sustained CPU processes and verify chassis airflow; Z440 fan RPMs are not exposed via LHM.")

        ram_pct = z440.get("ramPct")
        if isinstance(ram_pct, (int, float)) and ram_pct >= 85.0:
            facts.append({
                "kind": "FACT",
                "category": "memory",
                "metric": "ramPct",
                "value": ram_pct,
                "unit": "%",
                "severity": "critical" if ram_pct >= 92.0 else "warning",
                "source": "Win32_GlobalMemoryStatusEx",
                "timestamp": ts_z440,
                "summary": f"System RAM usage is elevated at {ram_pct}%.",
            })
            recommendations.append("Check for concurrent LLM instances or large Python processes consuming DDR4 ECC memory.")

        drive_temps = z440.get("driveTemps") or {}
        for dkey, dinfo in drive_temps.items():
            if not isinstance(dinfo, dict):
                continue
            dt = dinfo.get("temp_c")
            if isinstance(dt, (int, float)) and dt >= 55.0:
                facts.append({
                    "kind": "FACT",
                    "category": "storage_thermal",
                    "metric": f"{dkey}.temp_c",
                    "value": dt,
                    "unit": "°C",
                    "severity": "warning" if dt < 65.0 else "critical",
                    "source": "LHM",
                    "timestamp": ts_z440,
                    "summary": f"SSD {dinfo.get('model') or dkey} temperature is {dt} °C.",
                })

    # 4. Baseline z-score deviations (only when baselines exist)
    baseline_ready = bool((baselines or {}).get("ready"))
    for m in (baselines or {}).get("metrics") or []:
        z = m.get("z_score")
        if isinstance(z, (int, float)) and abs(z) >= z_threshold:
            facts.append({
                "kind": "FACT",
                "category": "baseline_deviation",
                "metric": m.get("label"),
                "value": z,
                "unit": "sigma",
                "severity": "info" if not baseline_ready else "warning",
                "source": "sqlite-baselines",
                "timestamp": now_iso,
                "summary": (
                    f"{m.get('label')} deviates by z={z} from rolling mean={m.get('mean')} "
                    f"(std={m.get('std')}, n={m.get('samples')}, baseline_ready={baseline_ready})."
                ),
            })

    # 5. Strongest non-causal correlation highlights
    top_corr = []
    for p in ((correlations or {}).get("pairs") or [])[:3]:
        if abs(p.get("r") or 0) >= 0.4:
            top_corr.append({
                "pair": f"{p.get('x_label')} vs {p.get('y_label')}",
                "r": p.get("r"),
                "spearman_rho": p.get("spearman_rho"),
                "n": p.get("n"),
                "n_eff": p.get("n_eff"),
                "p_value": p.get("p_value"),
                "best_lag_sec": p.get("best_lag_sec"),
                "causal_claim": False,
            })
            hypotheses.append({
                "kind": "HYPOTHESIS",
                "category": "correlation",
                "confidence": "LOW_TO_MODERATE",
                "causal_claim": False,
                "summary": (
                    f"{p.get('x_label')} and {p.get('y_label')} co-vary "
                    f"(r={p.get('r')}, rho={p.get('spearman_rho')}, n={p.get('n')}, n_eff={p.get('n_eff')}). "
                    "Correlation only; not causal proof."
                ),
            })

    if not facts:
        status = "NOMINAL"
    elif any(f.get("severity") == "critical" for f in facts):
        status = "CRITICAL"
    elif any(f.get("severity") == "warning" for f in facts):
        status = "DEGRADED"
    else:
        status = "OBSERVING"

    return {
        "generated_at": now_iso,
        "status": status,
        "read_only": True,
        "causal_claim": False,
        "baseline_ready": baseline_ready,
        "facts": facts,
        "hypotheses": hypotheses,
        "top_correlations": top_corr,
        "recommendations": recommendations,
        "limitations": [
            "Motherboard fan RPM, VRM, and PCH temperatures are not exposed by HP Z440 NPCD379H via LHM 0.9.6.",
            "Correlations and lagged cross-correlations are observational only, not causal proofs.",
        ],
    }


def synthesize_with_local_llm(
    report: dict,
    *,
    chat_url: str = DEFAULT_LLAMA_CHAT_URL,
    model: str = "default",
    timeout_sec: float = 20.0,
) -> dict:
    """Optionally ask local llama.cpp to summarize a deterministic report.

    Strictly read-only and non-fatal: returns ok=False with error detail if
    the local daemon is unavailable or times out.
    """
    compact_evidence = {
        "status": report.get("status"),
        "baseline_ready": report.get("baseline_ready"),
        "facts": report.get("facts", [])[:10],
        "top_correlations": report.get("top_correlations", [])[:3],
        "recommendations": report.get("recommendations", [])[:5],
    }
    prompt = (
        "You are a concise hardware reliability analyst. Based ONLY on the JSON evidence below, "
        "write 3 short bullet points: (1) Verified facts, (2) Likely bottleneck hypothesis "
        "(explicitly state correlation is not causation), (3) Recommended read-only next check. "
        "Do NOT invent any numbers.\n\n"
        f"{json.dumps(compact_evidence, separators=(',', ':'))}"
    )
    body = json.dumps({
        "model": model,
        "messages": [{"role": "user", "content": prompt}],
        "temperature": 0.1,
        "max_tokens": 220,
    }).encode("utf-8")

    t0 = time.perf_counter()
    try:
        req = urllib.request.Request(
            chat_url,
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=timeout_sec) as resp:
            raw = json.loads(resp.read().decode("utf-8"))
        elapsed_ms = round((time.perf_counter() - t0) * 1000.0, 1)
        choice = (raw.get("choices") or [{}])[0]
        text = ((choice.get("message") or {}).get("content") or "").strip()
        usage = raw.get("usage") or {}
        timings = raw.get("timings") or {}
        return {
            "ok": True,
            "model": raw.get("model") or model,
            "latency_ms": elapsed_ms,
            "completion_tokens": usage.get("completion_tokens"),
            "prompt_tokens": usage.get("prompt_tokens"),
            "predicted_per_second": timings.get("predicted_per_second"),
            "summary": text,
            "source_report_timestamp": report.get("generated_at"),
        }
    except Exception as exc:
        return {
            "ok": False,
            "model": model,
            "latency_ms": round((time.perf_counter() - t0) * 1000.0, 1),
            "error": str(exc),
            "summary": None,
        }
