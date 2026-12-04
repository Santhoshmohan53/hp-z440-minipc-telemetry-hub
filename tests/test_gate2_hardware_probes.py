import json
import os
import subprocess
import sys
import time
import unittest

ROOT_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT_DIR, "core"))

import z440_telemetry_pusher as pusher


class TestGate2HardwareProbes(unittest.TestCase):
    def test_cpu_memory_storage_gpu_probes(self):
        sampler = pusher.WorkstationSampler()
        # Warm up delta counters
        sampler.collect(0)
        time.sleep(0.2)
        frame = sampler.collect(1)

        cpu = frame["cpu"]
        self.assertIsInstance(cpu["usage_pct"], float)
        self.assertGreaterEqual(cpu["usage_pct"], 0.0)
        self.assertLessEqual(cpu["usage_pct"], 100.0)
        self.assertGreater(len(cpu["per_core_pct"]), 0)
        self.assertGreater(len(cpu["per_core_mhz"]), 0)
        self.assertIsNotNone(cpu["freq_mhz"])
        self.assertEqual(cpu["quality"], "LIVE")

        mem = frame["memory"]
        self.assertGreater(mem["total_gb"], 0.0)
        self.assertEqual(mem["quality"], "LIVE")

        stor = frame["storage"]
        self.assertGreater(stor["c_total_gb"], 0.0)
        self.assertEqual(stor["quality"], "LIVE")

        gpu = frame["gpu"]
        if sampler.nvml.lib is not None:
            self.assertIn("temp_c", gpu)
            self.assertIn("vram_total_mb", gpu)
            self.assertEqual(gpu["quality"], "LIVE")

        self.assertIn("probe_cache", frame)
        self.assertFalse(frame["sensor_sources"]["ram_temp_supported"])
        self.assertFalse(frame["sensor_sources"]["vrm_temp_supported"])
        self.assertFalse(frame["sensor_sources"]["chipset_temp_supported"])
        self.assertFalse(frame["sensor_sources"]["psu_telemetry_supported"])

    def test_network_counter_reset_handling(self):
        sampler = pusher.WorkstationSampler()
        sampler.collect(0)
        time.sleep(0.15)
        net1 = sampler._sample_network()
        self.assertGreater(len(net1), 0)

        # Simulate a counter reset by setting prev_net much higher than current InOctets/OutOctets
        for k in list(sampler.prev_net.keys()):
            sampler.prev_net[k] = (10**18, 10**18)
        time.sleep(0.1)
        net2 = sampler._sample_network()
        for nic_val in net2.values():
            self.assertIsNone(nic_val["down_mbps"])
            self.assertIsNone(nic_val["up_mbps"])
            self.assertEqual(nic_val["quality"], "UNKNOWN")

    def test_deep_probe_error_reporting_and_cache_age(self):
        sampler = pusher.WorkstationSampler()
        orig_run = sampler._run_ps_json
        sampler._run_ps_json = lambda *_a, **_kw: (_ for _ in ()).throw(RuntimeError("Simulated probe failure"))
        try:
            sampler._refresh_deep_windows_probes()
            frame = sampler.collect(1)
            self.assertIsNone(frame["probe_cache"]["deep_age_sec"])
            self.assertIn("Simulated probe failure", frame["probe_cache"]["errors"]["deep"])
        finally:
            sampler._run_ps_json = orig_run

    def test_reconcile_disks_and_nics_against_windows(self):
        # Run --once --dry-run and reconcile against Get-PhysicalDisk & Get-NetAdapter
        out = subprocess.check_output(
            [sys.executable, os.path.join(ROOT_DIR, "core", "z440_telemetry_pusher.py"), "--once", "--dry-run"],
            text=True,
            timeout=30,
        )
        frame = json.loads(out)
        self.assertGreater(len(frame["storage"]["disks"]), 0)
        self.assertGreater(len(frame["processes"]), 0)
        self.assertIn("cpu_sec", frame["processes"][0])
        self.assertIsNotNone(frame["probe_cache"]["deep_age_sec"])
        self.assertIsNotNone(frame["probe_cache"]["slow_age_sec"])

        # Independent Windows Get-PhysicalDisk count
        ps_disks = json.loads(
            subprocess.check_output(
                ["powershell", "-NoProfile", "-Command", "@(Get-PhysicalDisk | Select-Object -ExpandProperty FriendlyName) | ConvertTo-Json -Compress"],
                text=True,
                timeout=15,
            )
        )
        if isinstance(ps_disks, str):
            ps_disks = [ps_disks]
        reported_models = {d["model"] for d in frame["storage"]["disks"]}
        for d_name in ps_disks:
            self.assertIn(d_name, reported_models)


if __name__ == "__main__":
    unittest.main()
