import datetime
import json
import os
import shutil
import sqlite3
import tempfile
import threading
import unittest
import urllib.error
import urllib.request

import sys
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT_DIR, "core"))

import minipc_telemetry_collector as collector


class TestGate4IncidentsRcaSecurity(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="gate4_test_")
        self.db_path = os.path.join(self.tmpdir, "test_hub.db")
        self.orig_db_path = collector.DB_PATH
        self.orig_ingest = collector.INGEST_TOKEN
        self.orig_admin = collector.ADMIN_TOKEN
        collector.DB_PATH = self.db_path
        collector.INGEST_TOKEN = "secret-ingest-tok"
        collector.ADMIN_TOKEN = "secret-admin-tok"
        collector._cached_corr = None
        collector._cached_corr_mono = 0.0
        with collector._api_metrics_lock:
            collector._api_latencies_ms.clear()
            collector._api_timestamps_mono.clear()
            collector._api_counts.update({"total": 0, "2xx": 0, "4xx": 0, "5xx": 0})
            collector._api_route_stats.clear()
        collector.init_db()
        collector.alert_engine = collector.AlertEngine()

    def tearDown(self):
        collector.DB_PATH = self.orig_db_path
        collector.INGEST_TOKEN = self.orig_ingest
        collector.ADMIN_TOKEN = self.orig_admin
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_three_health_scores_missing_sensors(self):
        hs_offline = collector.compute_health_scores({}, {}, ws_online=False, ws_stale=True, db_ok=True)
        self.assertIsNone(hs_offline["hardwareHealth"]["score"])
        self.assertEqual(hs_offline["hardwareHealth"]["coveragePct"], 0.0)
        self.assertLess(hs_offline["monitoringHealth"]["score"], 50)

        ws_partial = {"cpu": {"usage_pct": 10.0, "temp_c": None}, "memory": {"used_pct": 40.0}, "gpu": {}}
        hs_partial = collector.compute_health_scores(ws_partial, {}, ws_online=True, ws_stale=False, db_ok=True)
        self.assertEqual(hs_partial["hardwareHealth"]["coveragePct"], 40.0)
        self.assertIn("cpu_temp", hs_partial["hardwareHealth"]["missingMetrics"])

    def test_correlation_stats_and_non_causality(self):
        now = datetime.datetime.now(datetime.timezone.utc)
        conn = sqlite3.connect(self.db_path)
        for i in range(25):
            ts = (now - datetime.timedelta(seconds=(25 - i) * 15)).isoformat()
            conn.execute(
                "INSERT INTO snapshots (sample_id, timestamp, quality, cpu_pct, ram_pct, gpu_util_pct, gpu_temp, io_total_mbs) VALUES (?, ?, 'LIVE', ?, ?, ?, ?, ?)",
                (f"c-{i}", ts, 10.0 + i * 2.0, 30.0 + i * 1.5, 20.0 + i, 40.0 + i * 0.5, 1.0 + i * 0.2),
            )
        conn.commit()
        conn.close()

        corr = collector.compute_correlations()
        self.assertGreater(len(corr["pairs"]), 0)
        self.assertIn("autocorrelation_note", corr)
        p0 = corr["pairs"][0]
        self.assertEqual(p0["n"], 25)
        self.assertIn("p_value", p0)
        self.assertIn("ci_low", p0)
        self.assertIn("ci_high", p0)
        self.assertFalse(p0["causal_claim"])
        self.assertEqual(p0["evidence_tier"], "L2")

        # Validate _pearson_stats math against Fisher-z reference for r=0.5, n=25
        p_val, ci_lo, ci_hi = collector._pearson_stats(0.5, 25)
        self.assertAlmostEqual(ci_lo, 0.130, places=2)
        self.assertAlmostEqual(ci_hi, 0.748, places=2)
        self.assertLess(p_val, 0.02)

    def test_network_allowlist_and_unauthorized_origin(self):
        # Verify 127.0.0.1 and 192.168.137.1 allowed; 192.168.1.50 and 8.8.8.8 rejected
        class DummyReq:
            def __init__(self, ip, origin=""):
                self.client_address = (ip, 12345)
                self.headers = {"Origin": origin} if origin else {}
        h_ok = collector.HubAPIHandler.__new__(collector.HubAPIHandler)
        h_ok.client_address = ("192.168.137.1", 12345)
        h_ok.headers = {"Origin": "http://192.168.137.50:8085"}
        self.assertTrue(h_ok._is_ip_allowed())
        self.assertEqual(h_ok._cors_origin(), "http://192.168.137.50:8085")

        h_bad_ip = collector.HubAPIHandler.__new__(collector.HubAPIHandler)
        h_bad_ip.client_address = ("192.168.1.50", 12345)
        h_bad_ip.headers = {"Origin": "https://evil.example"}
        self.assertFalse(h_bad_ip._is_ip_allowed())
        self.assertIsNone(h_bad_ip._cors_origin())

    def test_incident_hysteresis_persistence_and_security(self):
        # Trigger ALERT-CPU-HIGH with 2 consecutive breaches (95.0 >= 90.0)
        ws_high = {"cpu": {"usage_pct": 95.0}, "memory": {"used_pct": 40.0}, "gpu": {}}
        collector.alert_engine.evaluate(ws_high, ws_stale=False, ws_online=True)
        collector.alert_engine.evaluate(ws_high, ws_stale=False, ws_online=True)
        incs = collector.alert_engine.get_ui_incidents()
        self.assertTrue(any(i["id"] == "ALERT-CPU-HIGH" and i["status"] == "active" for i in incs))

        # Missing reading -> marks UNKNOWN, does not clear
        ws_missing = {"cpu": {"usage_pct": None}, "memory": {"used_pct": 40.0}, "gpu": {}}
        collector.alert_engine.evaluate(ws_missing, ws_stale=False, ws_online=True)
        incs2 = collector.alert_engine.get_ui_incidents()
        cpu_inc = next(i for i in incs2 if i["id"] == "ALERT-CPU-HIGH")
        self.assertEqual(cpu_inc["state"], "UNKNOWN")

        # Simulate collector restart: reload from DB (AT-12)
        new_engine = collector.AlertEngine()
        new_engine.load_from_db()
        collector.alert_engine = new_engine
        self.assertTrue(any(i["id"] == "ALERT-CPU-HIGH" for i in collector.alert_engine.get_ui_incidents()))

        server = collector.ThreadedHubServer(("127.0.0.1", 0), collector.HubAPIHandler)
        port = server.server_address[1]
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            # AT-15: Unauthorized telemetry ingest rejected (401)
            unauth_ingest = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps({"sample_id": "x"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx1:
                urllib.request.urlopen(unauth_ingest, timeout=2)
            self.assertEqual(ctx1.exception.code, 401)

            # AT-14: Unauthorized PATCH incident rejected (401)
            unauth_patch = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/incidents/ALERT-CPU-HIGH",
                data=json.dumps({"action": "acknowledge"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="PATCH",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx2:
                urllib.request.urlopen(unauth_patch, timeout=2)
            self.assertEqual(ctx2.exception.code, 401)

            # AT-13: Authorized PATCH acknowledge + idempotent repeat + audit_log check
            auth_patch = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/incidents/ALERT-CPU-HIGH",
                data=json.dumps({"action": "acknowledge", "value": True}).encode("utf-8"),
                headers={
                    "Content-Type": "application/json",
                    "Authorization": "Bearer secret-admin-tok",
                    "Origin": "http://localhost:3000",
                },
                method="PATCH",
            )
            with urllib.request.urlopen(auth_patch, timeout=2) as r1:
                self.assertEqual(r1.headers.get("Access-Control-Allow-Origin"), "http://localhost:3000")
                b1 = json.loads(r1.read().decode("utf-8"))
                self.assertTrue(b1["ok"])
                self.assertTrue(b1["changed"])

            with urllib.request.urlopen(auth_patch, timeout=2) as r2:
                b2 = json.loads(r2.read().decode("utf-8"))
                self.assertFalse(b2["changed"])

            conn = sqlite3.connect(self.db_path)
            audit_cnt = conn.execute("SELECT COUNT(*) FROM audit_log WHERE target='ALERT-CPU-HIGH'").fetchone()[0]
            self.assertEqual(audit_cnt, 1)
            conn.close()

            # Verify /api/status exposes per-route API instrumentation (rps + routes)
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=2) as sresp:
                st = json.loads(sresp.read().decode("utf-8"))
                api_m = st.get("apiMetrics", {})
                self.assertIn("rps", api_m)
                self.assertIsInstance(api_m.get("routes"), list)
                paths = [r["path"] for r in api_m["routes"]]
                self.assertIn("/api/ingest/workstation", paths)
                self.assertIn("/api/incidents/ALERT-CPU-HIGH", paths)
                self.assertGreaterEqual(api_m.get("count_4xx", 0), 2)
                self.assertEqual(api_m.get("count_5xx", -1), 0)
        finally:
            server.shutdown()
            server.server_close()

    def test_api_accounting_4xx_methods_and_over_500_rps(self):
        with collector._api_metrics_lock:
            collector._api_latencies_ms.clear()
            collector._api_timestamps_mono.clear()
            collector._api_counts.update({"total": 0, "2xx": 0, "4xx": 0, "5xx": 0})
            collector._api_route_stats.clear()

        for i in range(540):
            collector._record_api_metric("GET", "/api/status", 200, 1.5 + (i % 10))
        for i in range(10):
            collector._record_api_metric("GET", "/api/status", 404, 2.0)
        collector._record_api_metric("POST", "/api/ingest/workstation", 401, 0.8)
        collector._record_api_metric("PATCH", "/api/incidents/ALERT-CPU-HIGH", 500, 12.0)

        m = collector._get_api_metrics()
        self.assertEqual(m["total_requests"], 552)
        self.assertEqual(m["count_2xx"], 540)
        self.assertEqual(m["count_4xx"], 11)
        self.assertEqual(m["count_5xx"], 1)
        self.assertAlmostEqual(m["rps"], round(552 / 60.0, 3), places=3)

        status_route = next(r for r in m["routes"] if r["method"] == "GET" and r["path"] == "/api/status")
        self.assertEqual(status_route["count"], 550)
        self.assertEqual(status_route["count_2xx"], 540)
        self.assertEqual(status_route["count_4xx"], 10)
        self.assertEqual(status_route["count_5xx"], 0)
        self.assertAlmostEqual(status_route["rps"], round(550 / 60.0, 3), places=3)

        ingest_route = next(r for r in m["routes"] if r["method"] == "POST" and r["path"] == "/api/ingest/workstation")
        self.assertEqual(ingest_route["count_4xx"], 1)
        patch_route = next(r for r in m["routes"] if r["method"] == "PATCH" and r["path"] == "/api/incidents/ALERT-CPU-HIGH")
        self.assertEqual(patch_route["count_5xx"], 1)


if __name__ == "__main__":
    unittest.main()
