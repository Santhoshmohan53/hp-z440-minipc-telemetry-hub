import os
import sys
import tempfile
import sqlite3
import unittest

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CORE_DIR = os.path.join(ROOT_DIR, "core")
if CORE_DIR not in sys.path:
    sys.path.insert(0, CORE_DIR)

import minipc_telemetry_collector as collector
import z440_telemetry_pusher as pusher


class TestGate5ContractAndProbes(unittest.TestCase):
    def setUp(self):
        self._orig_state = dict(collector.latest_state)

    def tearDown(self):
        with collector.state_lock:
            collector.latest_state.clear()
            collector.latest_state.update(self._orig_state)

    def test_contract_fields_and_offline_field_clearing(self):
        with collector.state_lock:
            collector.latest_state["workstation_online"] = True
            collector.latest_state["workstation_stale"] = False
            collector.latest_state["last_ws_ingest_mono"] = 1e12
            collector.latest_state["last_ws_ingest_iso"] = "2026-12-04T18:00:00+00:00"
            collector.latest_state["workstation"] = {
                "iso_timestamp": "2026-12-04T18:00:00+00:00",
                "cpu": {"usage_pct": 22.5, "freq_mhz": 3600, "name": "Xeon E5-1650 v4"},
                "memory": {"used_pct": 41.0, "total_gb": 31.9, "used_gb": 13.1, "available_gb": 18.8},
                "gpu": {
                    "name": "Quadro P400",
                    "driver_version": "582.99",
                    "util_pct": 4.0,
                    "mem_util_pct": 3.0,
                    "temp_c": 35.0,
                    "vram_used_mb": 1024.0,
                    "vram_total_mb": 2048.0,
                    "power_supported": False,
                    "pcie_gen_current": 1,
                    "pcie_width_current": 4,
                    "pcie_gen_max": 3,
                    "pcie_width_max": 16,
                },
                "storage": {
                    "disks": [{"device_id": "1", "model": "SanDisk", "smart_supported": False, "smart_status": "NOT EXPOSED BY DEVICE"}],
                    "volumes": [{"drive": "C:", "total_gb": 475.9, "free_gb": 162.8, "used_pct": 65.8}],
                },
                "llama": {"online": False, "state": "STOPPED", "runtime_state": "STOPPED"},
                "sensors": {},
                "sensor_sources": {"hwinfo_available": False, "hwinfo_error": "OpenFileMappingW failed (WinError 2)"},
            }

        payload = collector.build_ui_payload()
        z = payload["profiles"]["z440"]
        self.assertEqual(z["gpuPcieGenCurrent"], 1)
        self.assertEqual(z["gpuPcieWidthCurrent"], 4)
        self.assertEqual(z["gpuPcieGenMax"], 3)
        self.assertEqual(z["gpuPcieWidthMax"], 16)
        self.assertIsNone(z["gpuPower"])
        self.assertFalse(z["gpuPowerSupported"])
        self.assertEqual(z["contract"]["gpu_power"]["quality"], "UNSUPPORTED")
        self.assertEqual(z["contract"]["cpu_temp"]["quality"], "NOT_RUNNING")
        self.assertEqual(z["contract"]["llama_state"]["quality"], "NOT_RUNNING")
        self.assertEqual(z["contract"]["cpu_util"]["quality"], "LIVE")

        # Simulate workstation going offline -> fields must clear, never retain old values
        with collector.state_lock:
            collector.latest_state["workstation_online"] = False
            collector.latest_state["workstation_stale"] = True

        offline_payload = collector.build_ui_payload()
        z_off = offline_payload["profiles"]["z440"]
        self.assertIsNone(z_off["cpuUtil"])
        self.assertIsNone(z_off["gpuLoad"])
        self.assertEqual(z_off["disks"], [])
        self.assertEqual(z_off["volumes"], [])
        self.assertIsNone(z_off["activeModel"])

    def test_memory_db_readonly_probe(self):
        with tempfile.NamedTemporaryFile(suffix=".db", delete=False) as tmp:
            db_path = tmp.name
        try:
            conn = sqlite3.connect(db_path)
            conn.execute("CREATE TABLE notes_meta (id INTEGER PRIMARY KEY)")
            conn.execute("INSERT INTO notes_meta VALUES (1), (2)")
            conn.execute("CREATE VIRTUAL TABLE notes_fts USING fts5(content)")
            conn.execute("INSERT INTO notes_fts(content) VALUES ('telemetry hub z440'), ('other note')")
            conn.execute("CREATE TABLE note_embeddings (id INTEGER PRIMARY KEY)")
            conn.execute("INSERT INTO note_embeddings VALUES (1)")
            conn.execute("CREATE TABLE passage_chunks_1bit (id INTEGER PRIMARY KEY)")
            conn.execute("INSERT INTO passage_chunks_1bit VALUES (1)")
            conn.execute("CREATE TABLE graph_edges (id INTEGER PRIMARY KEY)")
            conn.execute("INSERT INTO graph_edges VALUES (1)")
            conn.commit()
            conn.close()

            orig_env = os.environ.get("VAULT_CORTEX_DB")
            os.environ["VAULT_CORTEX_DB"] = db_path
            try:
                sampler = pusher.WorkstationSampler()
                res = sampler._probe_memory_db_readonly()
                self.assertTrue(res["available"])
                self.assertEqual(res["document_count"], 2)
                self.assertEqual(res["indexed_record_count"], 2)
                self.assertEqual(res["vector_count"], 1)
                self.assertEqual(res["chunk_1bit_count"], 1)
                self.assertEqual(res["graph_edge_count"], 1)
                self.assertIsNotNone(res["query_latency_ms"])
                self.assertEqual(res["retrieval_results"], 1)
                self.assertEqual(len(res["layers"]), 6)
                self.assertTrue(all(l["implemented"] for l in res["layers"]))
            finally:
                if orig_env is None:
                    os.environ.pop("VAULT_CORTEX_DB", None)
                else:
                    os.environ["VAULT_CORTEX_DB"] = orig_env
        finally:
            if os.path.exists(db_path):
                os.remove(db_path)


if __name__ == "__main__":
    unittest.main()
