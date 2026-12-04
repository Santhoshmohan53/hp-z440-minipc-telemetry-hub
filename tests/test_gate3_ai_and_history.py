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


class TestGate3AiAndHistory(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="gate3_test_")
        self.db_path = os.path.join(self.tmpdir, "test_hub.db")
        self.orig_db_path = collector.DB_PATH
        collector.DB_PATH = self.db_path
        collector._cached_baselines = None
        collector._cached_baselines_mono = 0.0
        collector.init_db()

    def tearDown(self):
        collector.DB_PATH = self.orig_db_path
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_history_coverage_and_window_validation(self):
        # Insert 100 samples spanning 25 minutes (15s apart) -> ~42% coverage of 1h window
        now = datetime.datetime.now(datetime.timezone.utc)
        conn = sqlite3.connect(self.db_path)
        for i in range(100):
            ts = (now - datetime.timedelta(seconds=(100 - i) * 15)).isoformat()
            cpu_temp = None if i % 2 == 0 else 55.0
            conn.execute(
                "INSERT INTO snapshots (sample_id, timestamp, quality, cpu_pct, cpu_temp) VALUES (?, ?, 'LIVE', ?, ?)",
                (f"id-{i}", ts, 20.0 + (i % 10), cpu_temp),
            )
        conn.commit()
        conn.close()

        server = collector.ThreadedHubServer(("127.0.0.1", 0), collector.HubAPIHandler)
        port = server.server_address[1]
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            # Valid window=1h
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/history?window=1h&limit=50", timeout=2) as r:
                data = json.loads(r.read().decode("utf-8"))
                self.assertEqual(data["window"], "1h")
                self.assertEqual(data["requested_window_sec"], 3600)
                self.assertEqual(data["sample_count"], 100)
                self.assertEqual(len(data["records"]), 50)
                self.assertGreater(data["coverage_pct"], 35.0)
                self.assertLess(data["coverage_pct"], 50.0)
                self.assertEqual(data["stats"]["cpu_temp"]["count"], 50)
                self.assertEqual(data["stats"]["cpu_temp"]["avg"], 55.0)

            # Invalid window -> 400
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(f"http://127.0.0.1:{port}/api/history?window=99d", timeout=2)
            self.assertEqual(ctx.exception.code, 400)
        finally:
            server.shutdown()
            server.server_close()

    def test_baseline_readiness_gating(self):
        # 150 samples in 37.5 mins is NOT ready for 1h baseline (needs >= 80% of 240 = 192 samples & >= 48m)
        now = datetime.datetime.now(datetime.timezone.utc)
        conn = sqlite3.connect(self.db_path)
        for i in range(150):
            ts = (now - datetime.timedelta(seconds=(150 - i) * 15)).isoformat()
            conn.execute(
                "INSERT INTO snapshots (sample_id, timestamp, quality, cpu_pct, ram_pct) VALUES (?, ?, 'LIVE', 25.0, 40.0)",
                (f"b-{i}", ts),
            )
        conn.commit()
        conn.close()

        res_not_ready = collector.compute_baselines("1h")
        self.assertFalse(res_not_ready["ready"])
        self.assertEqual(res_not_ready["sample_count"], 150)

        # Add 80 earlier samples spanning back to 57.5 mins -> now >= 80% span, >= 192 samples, >= 80% coverage
        conn = sqlite3.connect(self.db_path)
        for i in range(150, 230):
            ts = (now - datetime.timedelta(seconds=(i + 1) * 15)).isoformat()
            conn.execute(
                "INSERT OR IGNORE INTO snapshots (sample_id, timestamp, quality, cpu_pct, ram_pct) VALUES (?, ?, 'LIVE', 25.0, 40.0)",
                (f"b2-{i}", ts),
            )
        conn.commit()
        conn.close()

        res_ready = collector.compute_baselines("1h")
        self.assertTrue(res_ready["ready"])
        self.assertGreaterEqual(res_ready["coverage_pct"], 80.0)


if __name__ == "__main__":
    unittest.main()
