#!/usr/bin/env python3
"""Regression tests for Gate 7: Dashboard Consistency Correction Sweep."""

import http.client
import json
import os
import sys
import threading
import time
import urllib.request
from http.server import ThreadingHTTPServer

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if ROOT not in sys.path:
    sys.path.insert(0, ROOT)

from core import minipc_telemetry_collector as col
from core import z440_telemetry_pusher as pusher


def test_health_score_consistency_in_payload():
    """Top-level healthScore, z440.healthScore, and minipc.healthScore must match."""
    with col.state_lock:
        saved = dict(col.latest_state)
    try:
        with col.state_lock:
            col.latest_state["health_score"] = 100  # deliberately stale initial value
            col.latest_state["workstation_online"] = True
            col.latest_state["workstation_stale"] = False
            col.latest_state["last_ws_ingest_mono"] = time.monotonic()
            col.latest_state["last_ws_ingest_iso"] = "2026-12-21T06:00:00+00:00"
            col.latest_state["db_ok"] = True
            col.latest_state["workstation"] = {
                "cpu": {"usage_pct": 12.0, "temp_c": 42.0},
                "memory": {"used_pct": 62.0, "used_gb": 19.8, "total_gb": 31.9},
                "gpu": {"util_pct": 0.0, "temp_c": 36.0, "vram_used_mb": 1850.0, "vram_total_mb": 2048.0},
                "sensors": {"cpu_temp_c": 42.0, "package_power_w": 38.0, "tjmax_c": 101.0},
                "sensor_sources": {"lhm_available": True, "hwinfo_available": False, "sensor_provider": "LHM", "field_sources": {"cpu_temp_c": "LHM"}},
                "services": {
                    "llama_cpp": {"online": True, "critical": True},
                    "mcp_memory": {"online": True, "critical": True},
                    "media_harvester": {"online": False, "critical": False},
                    "langgraph_2025": {"online": False, "critical": False},
                },
            }
        payload = col.build_ui_payload()
        hw = payload["healthScores"]["hardwareHealth"]["score"]
        mon = payload["healthScores"]["monitoringHealth"]["score"]
        expected = round(0.5 * hw + 0.5 * mon)
        assert hw < 100, f"Expected VRAM pressure to lower hw score below 100, got {hw}"
        assert payload["healthScore"] == expected
        assert payload["profiles"]["z440"]["healthScore"] == expected
        assert payload["profiles"]["minipc"]["healthScore"] == expected
    finally:
        with col.state_lock:
            col.latest_state.clear()
            col.latest_state.update(saved)


def test_service_health_critical_vs_optional_breakdown():
    with col.state_lock:
        saved = dict(col.latest_state)
    try:
        with col.state_lock:
            col.latest_state["workstation_online"] = True
            col.latest_state["workstation_stale"] = False
            col.latest_state["last_ws_ingest_mono"] = time.monotonic()
            col.latest_state["workstation"] = {
                "services": {
                    "llama_cpp": {"online": True, "critical": True},
                    "mcp_memory": {"online": False, "critical": True},
                    "media_harvester": {"online": False, "critical": False},
                }
            }
        z = col.build_ui_payload()["profiles"]["z440"]
        assert z["servicesUp"] == 1
        assert z["servicesTotal"] == 3
        assert z["servicesCriticalUp"] == 1
        assert z["servicesCriticalTotal"] == 2
        assert z["servicesOptionalUp"] == 0
        assert z["servicesOptionalTotal"] == 1
        assert z["offlineCriticalServices"] == ["mcp_memory"]
        assert z["offlineOptionalServices"] == ["media_harvester"]
    finally:
        with col.state_lock:
            col.latest_state.clear()
            col.latest_state.update(saved)


def test_lhm_tjmax_extraction_and_fan_provenance():
    sample_lhm = {
        "Text": "Sensor",
        "Children": [
            {
                "Text": "Intel Xeon E5-1650 v4",
                "Children": [
                    {
                        "Text": "Temperatures",
                        "Children": [
                            {"Text": "CPU Core #1", "SensorId": "/intelcpu/0/temperature/1", "Value": "46.0 °C"},
                            {"Text": "CPU Core #1 Distance to TjMax", "SensorId": "/intelcpu/0/temperature/9", "Value": "55.0 °C"},
                            {"Text": "CPU Core #3", "SensorId": "/intelcpu/0/temperature/3", "Value": "49.0 °C"},
                            {"Text": "CPU Core #3 Distance to TjMax", "SensorId": "/intelcpu/0/temperature/11", "Value": "52.0 °C"},
                            {"Text": "Core Max", "SensorId": "/intelcpu/0/temperature/7", "Value": "49.0 °C"},
                        ],
                    }
                ],
            }
        ],
    }

    class _FakeResp:
        def __enter__(self):
            return self
        def __exit__(self, *args):
            return False
        def read(self):
            return json.dumps(sample_lhm).encode("utf-8")

    orig = urllib.request.urlopen
    urllib.request.urlopen = lambda *_a, **_kw: _FakeResp()
    try:
        res = pusher.LibreHardwareMonitorReader().read()
    finally:
        urllib.request.urlopen = orig

    assert res["tjmax_c"] == 101.0
    assert res["cpu_temp_c"] == 49.0

    # Verify collector uses active LHM provenance and NPCD379H reason for missing fans
    with col.state_lock:
        saved = dict(col.latest_state)
    try:
        with col.state_lock:
            col.latest_state["workstation_online"] = True
            col.latest_state["workstation_stale"] = False
            col.latest_state["last_ws_ingest_mono"] = time.monotonic()
            col.latest_state["workstation"] = {
                "cpu": {"usage_pct": 10.0, "temp_c": 49.0},
                "sensors": {"cpu_temp_c": 49.0, "tjmax_c": 101.0},
                "sensor_sources": {
                    "lhm_available": True,
                    "hwinfo_available": False,
                    "sensor_provider": "LHM",
                    "field_sources": {"cpu_temp_c": "LHM"},
                },
            }
        payload = col.build_ui_payload()
        assert payload["metrics"]["z440.cpu_temperature"]["source"] == "LHM"
        assert payload["profiles"]["z440"]["cpuTjMaxC"] == 101.0
        assert payload["profiles"]["z440"]["contract"]["cpu_fan_rpm"]["source"] == "LHM"
        assert "NPCD379H" in payload["profiles"]["z440"]["contract"]["cpu_fan_rpm"]["reason"]
        assert payload["profiles"]["z440"]["contract"]["cpu_temp"]["quality"] == "LIVE"
    finally:
        with col.state_lock:
            col.latest_state.clear()
            col.latest_state.update(saved)


def test_pearson_pvalue_precision_never_rounds_to_zero():
    p_val, ci_low, ci_high = col._pearson_stats(0.93, 21)
    assert p_val > 0.0, "Tiny positive p-value must never round to 0.0"
    assert p_val < 0.001
    assert col._format_p_value(p_val) == "p<0.001"
    assert col._format_p_value(0.00793) == "p=0.008"
    assert ci_low < ci_high


def test_forecast_endpoint_returns_honest_501():
    srv = ThreadingHTTPServer(("127.0.0.1", 0), col.HubAPIHandler)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        conn = http.client.HTTPConnection("127.0.0.1", port, timeout=3)
        conn.request("POST", "/api/forecast", body=b"{}", headers={"Content-Type": "application/json"})
        resp = conn.getresponse()
        body = json.loads(resp.read().decode("utf-8"))
        assert resp.status == 501
        assert body["available"] is False
        assert "/api/diagnostics" in body["error"]
    finally:
        srv.shutdown()
        srv.server_close()
