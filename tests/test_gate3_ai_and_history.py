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
import z440_telemetry_pusher as pusher
from http.server import BaseHTTPRequestHandler, HTTPServer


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

    def test_llamacpp_states_stopped_idle_sleeping_inferring(self):
        mock_state = {
            "model": None,
            "slots": [{"id": 0, "is_processing": False, "state": 0}, {"id": 1, "is_processing": False, "state": 0}],
            "pred_tok": 1000.0,
            "pred_sec": 50.0,
            "prompt_tok": 500.0,
            "prompt_sec": 10.0,
            "lifetime_gen": 20.0,
            "lifetime_prompt": 50.0,
        }

        class MockLlamaHandler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path == "/health":
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(b'{"status":"ok"}')
                elif self.path == "/props":
                    self.send_response(200)
                    self.end_headers()
                    payload = {"model_path": f"C:/models/{mock_state['model']}"} if mock_state["model"] else {}
                    self.wfile.write(json.dumps(payload).encode("utf-8"))
                elif self.path == "/slots":
                    self.send_response(200)
                    self.end_headers()
                    self.wfile.write(json.dumps(mock_state["slots"]).encode("utf-8"))
                elif self.path == "/metrics":
                    self.send_response(200)
                    self.end_headers()
                    txt = (
                        f"llamacpp:predicted_tokens_seconds {mock_state['lifetime_gen']}\n"
                        f"llamacpp:prompt_tokens_seconds {mock_state['lifetime_prompt']}\n"
                        f"llamacpp:tokens_predicted_total {mock_state['pred_tok']}\n"
                        f"llamacpp:tokens_predicted_seconds_total {mock_state['pred_sec']}\n"
                        f"llamacpp:prompt_tokens_total {mock_state['prompt_tok']}\n"
                        f"llamacpp:prompt_seconds_total {mock_state['prompt_sec']}\n"
                    )
                    self.wfile.write(txt.encode("utf-8"))
                else:
                    self.send_response(404)
                    self.end_headers()

            def log_message(self, *_args):
                return

        srv = HTTPServer(("127.0.0.1", 0), MockLlamaHandler)
        port = srv.server_address[1]
        t = threading.Thread(target=srv.serve_forever, daemon=True)
        t.start()

        orig_url = pusher.LLAMA_URL
        orig_ports = dict(pusher.SERVICE_PORTS)
        sampler = pusher.WorkstationSampler()
        try:
            # 1. STOPPED (unreachable port)
            pusher.LLAMA_URL = "http://127.0.0.1:1"
            pusher.SERVICE_PORTS["llama_cpp"] = {"port": 1, "health_path": "/health", "critical": True}
            sampler._cached_slow_mono = 0.0
            sampler._refresh_slow_probes()
            self.assertEqual(sampler._cached_llama["state"], "STOPPED")

            # 2. IDLE (online, no model)
            pusher.LLAMA_URL = f"http://127.0.0.1:{port}"
            pusher.SERVICE_PORTS["llama_cpp"] = {"port": port, "health_path": "/health", "critical": True}
            sampler._cached_slow_mono = 0.0
            sampler._refresh_slow_probes()
            self.assertEqual(sampler._cached_llama["state"], "IDLE")
            self.assertEqual(sampler._cached_llama["gen_tok_s"], 0.0)

            # 3. SLEEPING (model loaded, slots idle, lifetime avg non-zero -> live must be 0.0)
            mock_state["model"] = "minicpm-v4.6.gguf"
            sampler._cached_slow_mono = 0.0
            sampler._refresh_slow_probes()
            self.assertEqual(sampler._cached_llama["state"], "SLEEPING")
            self.assertEqual(sampler._cached_llama["gen_tok_s"], 0.0)
            self.assertEqual(sampler._cached_llama["lifetime_gen_tok_s"], 20.0)

            # 4. INFERRING (2 concurrent slots active + counter delta)
            mock_state["slots"] = [
                {"id": 0, "is_processing": True, "state": 1},
                {"id": 1, "is_processing": True, "state": 1},
            ]
            mock_state["pred_tok"] = 1040.0
            mock_state["pred_sec"] = 52.0
            mock_state["prompt_tok"] = 600.0
            mock_state["prompt_sec"] = 12.0
            sampler._cached_slow_mono = 0.0
            sampler._refresh_slow_probes()
            self.assertEqual(sampler._cached_llama["state"], "INFERRING")
            self.assertEqual(sampler._cached_llama["slots_active"], 2)
            self.assertEqual(sampler._cached_llama["gen_tok_s"], 20.0)
            self.assertEqual(sampler._cached_llama["prompt_tok_s"], 50.0)

            # 5. Completion emits inference_requests record
            mock_state["slots"] = [
                {"id": 0, "is_processing": False, "state": 0},
                {"id": 1, "is_processing": False, "state": 0},
            ]
            sampler._cached_slow_mono = 0.0
            sampler._refresh_slow_probes()
            self.assertEqual(len(sampler._pending_inf_requests), 1)
            self.assertEqual(sampler._pending_inf_requests[0]["gen_tokens"], 40)
        finally:
            pusher.LLAMA_URL = orig_url
            pusher.SERVICE_PORTS.clear()
            pusher.SERVICE_PORTS.update(orig_ports)
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
