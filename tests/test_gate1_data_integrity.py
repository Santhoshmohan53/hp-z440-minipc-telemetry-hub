import datetime
import json
import os
import shutil
import sqlite3
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request

import sys
ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT_DIR, "core"))

import minipc_telemetry_collector as collector


class TestGate1DataIntegrity(unittest.TestCase):
    def setUp(self):
        self.tmpdir = tempfile.mkdtemp(prefix="gate1_test_")
        self.db_path = os.path.join(self.tmpdir, "test_hub.db")
        self.orig_db_path = collector.DB_PATH
        collector.DB_PATH = self.db_path

        # Reset in-memory state
        with collector.state_lock:
            collector.latest_state["workstation"] = {}
            collector.latest_state["minipc"] = {}
            collector.latest_state["alerts"] = []
            collector.latest_state["last_ws_ingest_mono"] = None
            collector.latest_state["last_ws_ingest_iso"] = None
            collector.latest_state["workstation_online"] = False
            collector.latest_state["workstation_stale"] = True
            collector.latest_state["clock_skew_sec"] = None
            collector.latest_state["persisted_clock_skew_sec"] = None
            collector.latest_state["ws_mono_offset"] = None
            collector._seen_sample_ids.clear()
            collector._seen_sample_set.clear()

    def tearDown(self):
        collector.DB_PATH = self.orig_db_path
        shutil.rmtree(self.tmpdir, ignore_errors=True)

    def test_non_destructive_migration_and_rollback(self):
        # Create legacy DB with 1 pre-existing row
        conn = sqlite3.connect(self.db_path)
        conn.execute(
            "CREATE TABLE snapshots (id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, cpu_pct REAL, cpu_temp REAL);"
        )
        conn.execute("INSERT INTO snapshots (timestamp, cpu_pct, cpu_temp) VALUES ('2026-12-01T00:00:00Z', 12.5, NULL);")
        conn.execute(
            "CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, timestamp TEXT NOT NULL, event_type TEXT NOT NULL, summary TEXT NOT NULL, details TEXT);"
        )
        conn.commit()
        conn.close()

        # Backup before migration (AT-19)
        bak_path = self.db_path + ".bak"
        src = sqlite3.connect(self.db_path)
        dst = sqlite3.connect(bak_path)
        src.backup(dst)
        dst.close()
        src.close()

        collector.init_db()

        conn = sqlite3.connect(self.db_path)
        cnt = conn.execute("SELECT COUNT(*) FROM snapshots").fetchone()[0]
        self.assertEqual(cnt, 1)
        row = conn.execute("SELECT cpu_pct, cpu_temp, sample_id FROM snapshots").fetchone()
        self.assertEqual(row[0], 12.5)
        self.assertIsNone(row[1])
        self.assertIsNone(row[2])
        mig = conn.execute("SELECT version FROM schema_migrations").fetchall()
        self.assertIn((1,), mig)
        conn.close()

        # Simulate rollback (AT-19)
        shutil.copyfile(bak_path, self.db_path)
        rb_conn = sqlite3.connect(self.db_path)
        self.assertEqual(rb_conn.execute("PRAGMA integrity_check").fetchone()[0], "ok")
        self.assertEqual(rb_conn.execute("SELECT COUNT(*) FROM snapshots").fetchone()[0], 1)
        rb_conn.close()

    def test_null_preservation_and_idempotency(self):
        collector.init_db()
        snap = {
            "sample_id": "test-uuid-001",
            "source_timestamp": "2026-12-04T14:00:00+00:00",
            "cpu": {"usage_pct": 15.0, "temp_c": None, "freq_mhz": 3600},
            "memory": {"used_pct": 40.0, "used_gb": 12.8},
            "gpu": {},
            "storage": {},
            "llama": {},
        }
        tup = collector._build_snapshot_tuple(snap, "2026-12-04T14:00:01+00:00", 1.0, "LIVE")
        # cpu_temp (index 7) and io_total_mbs (index 14) must be None, not 0
        self.assertIsNone(tup[7])
        self.assertIsNone(tup[14])

        conn = sqlite3.connect(self.db_path)
        sql = """
            INSERT OR IGNORE INTO snapshots (
                sample_id, timestamp, source_ts_utc, collector_ts_utc, clock_skew_sec, quality,
                cpu_pct, cpu_temp, cpu_clock_mhz, ram_pct, ram_used_gb,
                gpu_util_pct, gpu_vram_mb, gpu_temp, io_total_mbs,
                ollama_loaded, ollama_model, prompt_eval_speed, eval_speed
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """
        conn.execute(sql, tup)
        conn.execute(sql, tup)  # duplicate sample_id must be ignored
        conn.commit()
        cnt = conn.execute("SELECT COUNT(*) FROM snapshots WHERE sample_id='test-uuid-001'").fetchone()[0]
        self.assertEqual(cnt, 1)
        conn.close()

    def test_http_ingest_stale_rejection_and_clock_skew(self):
        collector.init_db()
        server = collector.ThreadedHubServer(("127.0.0.1", 0), collector.HubAPIHandler)
        port = server.server_address[1]
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            # 1. Stale frame rejected (422)
            stale_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps({"sample_id": "s-stale", "quality": "STALE"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(stale_req, timeout=2)
            self.assertEqual(ctx.exception.code, 422)

            # 2. Skewed clock frame accepted as LIVE, skew recorded (AT-20), baseline monotonic offset established
            skewed_src = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=120)).isoformat()
            frame = {
                "sample_id": "s-skew-1",
                "collector_seq": 42,
                "monotonic_ts": 1000.0,
                "source_timestamp": skewed_src,
                "cpu": {"usage_pct": 22.0, "temp_c": None, "source_timestamp": skewed_src},
                "memory": {"used_pct": 35.0, "source_timestamp": skewed_src},
                "gpu": {},
                "storage": {},
                "llama": {},
            }
            req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps(frame).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req, timeout=2) as resp:
                body = json.loads(resp.read().decode("utf-8"))
                self.assertTrue(body["ok"])

            # Duplicate sample_id returns duplicate=True
            with urllib.request.urlopen(req, timeout=2) as resp2:
                body2 = json.loads(resp2.read().decode("utf-8"))
                self.assertTrue(body2.get("duplicate"))

            # Verify /api/status has separated connectivity, clockSkewSec ~120, and null cpuTemp
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=2) as sresp:
                status = json.loads(sresp.read().decode("utf-8"))
                self.assertEqual(status["connectivity"]["z440Connectivity"], "ONLINE")
                self.assertEqual(status["connectivity"]["minipcConnectivity"], "ONLINE")
                self.assertGreater(status["connectivity"]["clockSkewSec"], 115.0)
                self.assertEqual(status["metrics"]["z440.cpu_utilization"]["quality"], "LIVE")
                self.assertIsNone(status["profiles"]["z440"]["cpuTemp"])
                self.assertEqual(status["metrics"]["z440.cpu_temperature"]["quality"], "UNAVAILABLE")
                self.assertFalse(status["metrics"]["z440.cpu_temperature"]["valid"])

            # 2b. Delayed entire frame via monotonic transit_delay > STALE_AFTER_SEC (e.g. collector slept 10s while monotonic_ts stayed at 1000.0)
            with collector.state_lock:
                orig_mono_offset = collector.latest_state["ws_mono_offset"]
                collector.latest_state["ws_mono_offset"] = orig_mono_offset - 10.0
                collector.latest_state["workstation_online"] = False
            delayed_mono_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps({
                    "sample_id": "s-delayed-mono",
                    "monotonic_ts": 1000.0,
                    "source_timestamp": skewed_src,
                    "cpu": {"usage_pct": 25.0},
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx_dm:
                urllib.request.urlopen(delayed_mono_req, timeout=2)
            self.assertEqual(ctx_dm.exception.code, 422)
            self.assertNotIn("s-delayed-mono", collector._seen_sample_set)
            # Delayed frame must NOT refresh workstation_online
            self.assertFalse(collector.latest_state["workstation_online"])
            # Restore baseline offset for subsequent valid frame tests
            with collector.state_lock:
                collector.latest_state["ws_mono_offset"] = orig_mono_offset

            # 3. Invalid timestamp (400) must NOT cache sample_id
            bad_ts_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps({"sample_id": "s-retry-ok", "source_timestamp": "not-a-timestamp"}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx_bad:
                urllib.request.urlopen(bad_ts_req, timeout=2)
            self.assertEqual(ctx_bad.exception.code, 400)
            self.assertNotIn("s-retry-ok", collector._seen_sample_set)

            # 4. Delayed frame (frame_age_sec > 4.0) rejected (422) and does not cache sample_id
            delayed_req = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps({"sample_id": "s-delayed", "frame_age_sec": 9.5, "source_timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat()}).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx_del:
                urllib.request.urlopen(delayed_req, timeout=2)
            self.assertEqual(ctx_del.exception.code, 422)
            self.assertNotIn("s-delayed", collector._seen_sample_set)

            # 5. Per-metric source_timestamp freshness: old gpu.source_timestamp -> STALE while cpu remains LIVE
            now_utc = datetime.datetime.now(datetime.timezone.utc)
            old_gpu_iso = (now_utc - datetime.timedelta(seconds=25)).isoformat()
            mixed_frame = {
                "sample_id": "s-retry-ok",
                "collector_seq": 43,
                "source_timestamp": now_utc.isoformat(),
                "cpu": {"usage_pct": 18.0, "source_timestamp": now_utc.isoformat()},
                "memory": {"used_pct": 35.0, "source_timestamp": now_utc.isoformat()},
                "gpu": {"util_pct": 12.0, "temp_c": 38.0, "source_timestamp": old_gpu_iso},
                "storage": {},
                "llama": {},
            }
            req_mixed = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps(mixed_frame).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req_mixed, timeout=2) as mr:
                self.assertFalse(json.loads(mr.read().decode("utf-8")).get("duplicate", False))

            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=2) as sresp2:
                st2 = json.loads(sresp2.read().decode("utf-8"))
                self.assertEqual(st2["metrics"]["z440.cpu_utilization"]["quality"], "LIVE")
                self.assertEqual(st2["metrics"]["z440.gpu_utilization"]["quality"], "STALE")
                self.assertFalse(st2["metrics"]["z440.gpu_utilization"]["valid"])

            # 6. Retry of s-delayed after 422 with fresh timestamp succeeds (was not poisoned into _seen_sample_set)
            # Also test old metric timestamp under clock skew (skewed frame ts, even older gpu ts)
            skewed_now = now_utc - datetime.timedelta(seconds=90)
            skewed_old_gpu = skewed_now - datetime.timedelta(seconds=20)
            retry_frame = {
                "sample_id": "s-delayed",
                "collector_seq": 44,
                "source_timestamp": skewed_now.isoformat(),
                "cpu": {"usage_pct": 19.0, "source_timestamp": skewed_now.isoformat()},
                "memory": {"used_pct": 36.0, "source_timestamp": skewed_now.isoformat()},
                "gpu": {"util_pct": 15.0, "temp_c": 39.0, "source_timestamp": skewed_old_gpu.isoformat()},
                "storage": {},
                "llama": {},
            }
            req_retry = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps(retry_frame).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req_retry, timeout=2) as rr:
                rbody = json.loads(rr.read().decode("utf-8"))
                self.assertTrue(rbody["ok"])
                self.assertFalse(rbody.get("duplicate", False))

            with urllib.request.urlopen(f"http://127.0.0.1:{port}/api/status", timeout=2) as sresp3:
                st3 = json.loads(sresp3.read().decode("utf-8"))
                self.assertEqual(st3["metrics"]["z440.cpu_utilization"]["quality"], "LIVE")
                self.assertEqual(st3["metrics"]["z440.gpu_utilization"]["quality"], "STALE")
                self.assertGreaterEqual(st3["metrics"]["z440.gpu_utilization"]["age_seconds"], 20.0)
        finally:
            server.shutdown()
            server.server_close()

    def test_delayed_first_frame_after_collector_restart(self):
        # Pre-restart DB has a persisted clock_skew_sec = 0.0
        collector.init_db()
        conn = sqlite3.connect(self.db_path)
        conn.execute(
            "INSERT INTO snapshots (sample_id, timestamp, clock_skew_sec, quality, cpu_pct) VALUES (?, ?, ?, 'LIVE', ?)",
            ("pre-restart-1", datetime.datetime.now(datetime.timezone.utc).isoformat(), 0.0, 10.0),
        )
        conn.commit()
        conn.close()

        # Simulate collector restart: reset in-memory state and call init_db()
        with collector.state_lock:
            collector.latest_state["ws_mono_offset"] = None
            collector.latest_state["workstation_online"] = False
            collector.latest_state["workstation_stale"] = True
            collector.latest_state["persisted_clock_skew_sec"] = None
        collector.init_db()
        self.assertEqual(collector.latest_state["persisted_clock_skew_sec"], 0.0)

        server = collector.ThreadedHubServer(("127.0.0.1", 0), collector.HubAPIHandler)
        port = server.server_address[1]
        t = threading.Thread(target=server.serve_forever, daemon=True)
        t.start()
        try:
            # First frame after restart is delayed 20s (no frame_age_sec, fresh monotonic_ts)
            delayed_first_ts = (datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=20)).isoformat()
            req_delayed = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps({
                    "sample_id": "first-delayed-1",
                    "monotonic_ts": 5000.0,
                    "source_timestamp": delayed_first_ts,
                    "cpu": {"usage_pct": 33.0, "source_timestamp": delayed_first_ts},
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with self.assertRaises(urllib.error.HTTPError) as ctx:
                urllib.request.urlopen(req_delayed, timeout=2)
            self.assertEqual(ctx.exception.code, 422)
            self.assertIsNone(collector.latest_state["ws_mono_offset"])
            self.assertFalse(collector.latest_state["workstation_online"])
            self.assertNotIn("first-delayed-1", collector._seen_sample_set)

            # Subsequent genuinely fresh first frame succeeds and establishes ws_mono_offset
            fresh_ts = datetime.datetime.now(datetime.timezone.utc).isoformat()
            req_fresh = urllib.request.Request(
                f"http://127.0.0.1:{port}/api/ingest/workstation",
                data=json.dumps({
                    "sample_id": "first-fresh-1",
                    "monotonic_ts": 5002.0,
                    "source_timestamp": fresh_ts,
                    "cpu": {"usage_pct": 14.0, "source_timestamp": fresh_ts},
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
                method="POST",
            )
            with urllib.request.urlopen(req_fresh, timeout=2) as resp:
                self.assertTrue(json.loads(resp.read().decode("utf-8"))["ok"])
            self.assertIsNotNone(collector.latest_state["ws_mono_offset"])
            self.assertTrue(collector.latest_state["workstation_online"])
        finally:
            server.shutdown()
            server.server_close()


if __name__ == "__main__":
    unittest.main()
