#!/usr/bin/env python3
"""Gate 6 tests: LHM SSD/power/provenance, Spearman/n_eff/lag xcorr, AI diagnostics, retention."""

import datetime
import json
import os
import sqlite3
import sys
import tempfile
from unittest.mock import MagicMock, patch

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)
CORE = os.path.join(ROOT, "core")
if CORE not in sys.path:
    sys.path.insert(0, CORE)

import core.z440_telemetry_pusher as pusher
import core.minipc_telemetry_collector as col
import core.ai_diagnostics as diag


def test_lhm_extracts_both_ssds_and_scopes_cpu_power():
    sample_tree = {
        "Text": "Sensor",
        "Children": [
            {
                "Text": "DESKTOP",
                "Children": [
                    {
                        "Text": "SomeOtherDevice",
                        "Children": [
                            {"Text": "Power", "SensorId": "/other/0/power/0", "Value": "999.0 W"},
                        ],
                    },
                    {
                        "Text": "Intel Xeon E5-1650 v4",
                        "Children": [
                            {"Text": "CPU Package", "SensorId": "/intelcpu/0/power/0", "Value": "68.5 W"},
                            {"Text": "CPU Core", "SensorId": "/intelcpu/0/voltage/0", "Value": "1.112 V"},
                            {"Text": "Core Max", "SensorId": "/intelcpu/0/temperature/0", "Value": "62.0 °C"},
                        ],
                    },
                    {
                        "Text": "KINGSTON RBUSC180S37128GJ",
                        "Children": [
                            {"Text": "Temperature", "SensorId": "/ssd/0/temperature/0", "Value": "31.0 °C"},
                            {"Text": "Power On Hours", "SensorId": "/ssd/0/factor/24", "Value": "40525.000"},
                        ],
                    },
                    {
                        "Text": "SanDisk SD7SB2Q512G1001",
                        "Children": [
                            {"Text": "Temperature", "SensorId": "/ssd/1/temperature/0", "Value": "29.0 °C"},
                            {"Text": "Life", "SensorId": "/ssd/1/level/20", "Value": "100.0 %"},
                            {"Text": "Power On Hours", "SensorId": "/ssd/1/factor/24", "Value": "8986.000"},
                        ],
                    },
                ],
            }
        ],
    }

    fake_resp = MagicMock()
    fake_resp.read.return_value = json.dumps(sample_tree).encode("utf-8")
    fake_resp.__enter__.return_value = fake_resp
    fake_resp.__exit__.return_value = False

    reader = pusher.LibreHardwareMonitorReader()
    with patch("urllib.request.urlopen", return_value=fake_resp):
        out = reader.read()

    assert out["package_power_w"] == 68.5, f"Expected CPU package power 68.5, got {out.get('package_power_w')}"
    assert out["vcore_v"] == 1.112
    assert out["cpu_temp_c"] == 62.0
    assert out["source_provider"] == "LHM"
    assert "source_timestamp" in out
    assert "ssd/0" in out["drive_temps"] and out["drive_temps"]["ssd/0"]["temp_c"] == 31.0
    assert "ssd/1" in out["drive_temps"] and out["drive_temps"]["ssd/1"]["temp_c"] == 29.0
    assert out["drive_temps"]["ssd/1"]["life_pct"] == 100.0


def test_spearman_effective_n_and_lag_xcorr():
    # Perfect monotonic nonlinear relationship => Spearman == 1.0
    xs = [float(i) for i in range(1, 31)]
    ys = [x ** 2 for x in xs]
    sp = col._pearson_r_raw(col._rank_values(xs), col._rank_values(ys))
    assert sp is not None and abs(sp - 1.0) < 1e-9

    # Shifted signal: Y lags X by 2 steps => best_lag_steps == +2
    sig_x = [float((i % 7) - 3) for i in range(40)]
    sig_y = [0.0, 0.0] + sig_x[:-2]
    lag, best_r = col._best_lag_xcorr(sig_x, sig_y, max_lag=4)
    assert lag == 2 and best_r > 0.9


def test_correlations_window_and_schema():
    fd, tmp_db = tempfile.mkstemp(suffix=".db")
    os.close(fd)
    old_db = col.DB_PATH
    col.DB_PATH = tmp_db
    col._cached_corr_by_window.clear()
    try:
        col.init_db()
        now = datetime.datetime.now(datetime.timezone.utc)
        rows = []
        for i in range(30):
            ts = (now - datetime.timedelta(seconds=(30 - i) * 15)).isoformat()
            rows.append((
                ts, 20.0 + i * 2.0, 40.0 + i * 0.5, 10.0 + i * 1.5, 35.0 + i * 0.2, 5.0 + (i % 5), "LIVE"
            ))
        with col.get_db_connection(timeout=5.0) as conn:
            conn.executemany(
                "INSERT INTO snapshots (timestamp, cpu_pct, ram_pct, gpu_util_pct, gpu_temp, io_total_mbs, quality) VALUES (?, ?, ?, ?, ?, ?, ?)",
                rows,
            )
            conn.commit()
        res = col.compute_correlations("1h", force_refresh=True)
        assert res["window"] == "1h"
        assert res["total_rows"] == 30
        assert res["granger_status"] == "NOT_COMPUTED"
        assert len(res["pairs"]) > 0
        p0 = res["pairs"][0]
        assert "spearman_rho" in p0
        assert "n_eff" in p0 and 4 <= p0["n_eff"] <= p0["n"]
        assert "best_lag_sec" in p0
        assert p0["causal_claim"] is False
    finally:
        col.DB_PATH = old_db
        col._cached_corr_by_window.clear()
        try:
            os.remove(tmp_db)
        except OSError:
            pass


def test_ai_diagnostics_separates_facts_and_hypotheses():
    payload = {
        "workstationOnline": True,
        "workstationStale": False,
        "profiles": {
            "z440": {
                "sampledAtIso": "2026-12-20T18:00:00+00:00",
                "gpuVramUsed": 1.9,
                "gpuVramTotal": 2.0,
                "cpuTemp": 65.0,
                "ramPct": 55.0,
                "sensorProvider": "LHM",
                "driveTemps": {"ssd/0": {"model": "KINGSTON", "temp_c": 31.0}},
            }
        },
        "incidents": [],
    }
    baselines = {
        "ready": False,
        "metrics": [{"label": "RAM", "mean": 44.0, "std": 5.0, "current": 55.0, "z_score": 2.2, "samples": 200}],
    }
    correlations = {
        "pairs": [
            {
                "x_label": "CPU Load %",
                "y_label": "RAM Used %",
                "r": 0.56,
                "spearman_rho": 0.54,
                "n": 200,
                "n_eff": 45,
                "p_value": 0.0001,
                "best_lag_sec": 0,
            }
        ]
    }
    report = diag.build_diagnostic_report(payload, baselines=baselines, correlations=correlations)
    assert report["read_only"] is True
    assert report["causal_claim"] is False
    assert report["status"] in ("DEGRADED", "CRITICAL")
    assert any(f["category"] == "gpu_vram" and f["kind"] == "FACT" for f in report["facts"])
    assert any(h["kind"] == "HYPOTHESIS" and h["causal_claim"] is False for h in report["hypotheses"])
