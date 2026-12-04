#!/usr/bin/env python3
"""
HP Z440 Ultra-Lightweight 1 Hz Telemetry Pusher
-----------------------------------------------
Collects workstation hardware, GPU (NVML), 64-bit network (GetIfTable2),
storage, llama.cpp (:8089), service health, and optional HWiNFO shared-memory
sensors with minimal CPU/RAM overhead, and pushes 1 Hz JSON frames over a
persistent HTTP keep-alive connection to the Mini PC collector.
"""

import argparse
import ctypes
from ctypes import wintypes
import datetime
import http.client
import json
import os
import signal
import socket
import struct
import subprocess
import sys
import threading
import time
import urllib.request
import uuid

MINIPC_HOST = os.environ.get("MINIPC_HOST", "192.168.137.50")
MINIPC_PORT = int(os.environ.get("MINIPC_PORT", "8085"))
INGEST_PATH = "/api/ingest/workstation"
INGEST_TOKEN = os.environ.get("TELEMETRY_INGEST_TOKEN", "")
PUSH_INTERVAL_SEC = 1.0
LLAMA_URL = os.environ.get("LLAMA_URL", "http://127.0.0.1:8089")

SERVICE_PORTS = {
    "llama_cpp": {"port": 8089, "health_path": "/health", "critical": True},
    "z440_inference": {"port": 8099, "health_path": "/health", "critical": True},
    "z440_monitor": {"port": 8110, "health_path": "/health", "critical": False},
    "media_harvester": {"port": 8120, "health_path": "/health", "critical": False},
}

shutdown_event = threading.Event()


# ============================================================================
# WIN32 CTYPES STRUCTURES (CPU, RAM, DISK, NETWORK)
# ============================================================================
class FILETIME(ctypes.Structure):
    _fields_ = [("dwLowDateTime", wintypes.DWORD), ("dwHighDateTime", wintypes.DWORD)]


class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ("dwLength", wintypes.DWORD),
        ("dwMemoryLoad", wintypes.DWORD),
        ("ullTotalPhys", ctypes.c_uint64),
        ("ullAvailPhys", ctypes.c_uint64),
        ("ullTotalPageFile", ctypes.c_uint64),
        ("ullAvailPageFile", ctypes.c_uint64),
        ("ullTotalVirtual", ctypes.c_uint64),
        ("ullAvailVirtual", ctypes.c_uint64),
        ("ullAvailExtendedVirtual", ctypes.c_uint64),
    ]


class SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("IdleTime", ctypes.c_int64),
        ("KernelTime", ctypes.c_int64),
        ("UserTime", ctypes.c_int64),
        ("DpcTime", ctypes.c_int64),
        ("InterruptTime", ctypes.c_int64),
        ("InterruptCount", ctypes.c_ulong),
    ]


class GUID(ctypes.Structure):
    _fields_ = [
        ("Data1", ctypes.c_uint32),
        ("Data2", ctypes.c_uint16),
        ("Data3", ctypes.c_uint16),
        ("Data4", ctypes.c_uint8 * 8),
    ]


class MIB_IF_ROW2(ctypes.Structure):
    _fields_ = [
        ("InterfaceLuid", ctypes.c_uint64),
        ("InterfaceIndex", ctypes.c_uint32),
        ("InterfaceGuid", GUID),
        ("Alias", ctypes.c_wchar * 257),
        ("Description", ctypes.c_wchar * 257),
        ("PhysicalAddressLength", ctypes.c_uint32),
        ("PhysicalAddress", ctypes.c_uint8 * 32),
        ("PermanentPhysicalAddress", ctypes.c_uint8 * 32),
        ("Mtu", ctypes.c_uint32),
        ("Type", ctypes.c_uint32),
        ("TunnelType", ctypes.c_uint32),
        ("MediaType", ctypes.c_uint32),
        ("PhysicalMediumType", ctypes.c_uint32),
        ("AccessType", ctypes.c_uint32),
        ("DirectionType", ctypes.c_uint32),
        ("InterfaceAndOperStatusFlags", ctypes.c_uint8),
        ("OperStatus", ctypes.c_uint32),
        ("AdminStatus", ctypes.c_uint32),
        ("MediaConnectState", ctypes.c_uint32),
        ("NetworkGuid", GUID),
        ("ConnectionType", ctypes.c_uint32),
        ("TransmitLinkSpeed", ctypes.c_uint64),
        ("ReceiveLinkSpeed", ctypes.c_uint64),
        ("InOctets", ctypes.c_uint64),
        ("InUcastPkts", ctypes.c_uint64),
        ("InNUcastPkts", ctypes.c_uint64),
        ("InDiscards", ctypes.c_uint64),
        ("InErrors", ctypes.c_uint64),
        ("InUnknownProtos", ctypes.c_uint64),
        ("InUcastOctets", ctypes.c_uint64),
        ("InMulticastOctets", ctypes.c_uint64),
        ("InBroadcastOctets", ctypes.c_uint64),
        ("OutOctets", ctypes.c_uint64),
        ("OutUcastPkts", ctypes.c_uint64),
        ("OutNUcastPkts", ctypes.c_uint64),
        ("OutDiscards", ctypes.c_uint64),
        ("OutErrors", ctypes.c_uint64),
        ("OutUcastOctets", ctypes.c_uint64),
        ("OutMulticastOctets", ctypes.c_uint64),
        ("OutBroadcastOctets", ctypes.c_uint64),
        ("OutQLen", ctypes.c_uint64),
    ]


class MIB_IF_TABLE2(ctypes.Structure):
    _fields_ = [
        ("NumEntries", ctypes.c_uint32),
        ("Reserved", ctypes.c_uint32),
        ("Table", MIB_IF_ROW2 * 1),
    ]


class DISK_PERFORMANCE(ctypes.Structure):
    _fields_ = [
        ("BytesRead", ctypes.c_int64),
        ("BytesWritten", ctypes.c_int64),
        ("ReadTime", ctypes.c_int64),
        ("WriteTime", ctypes.c_int64),
        ("IdleTime", ctypes.c_int64),
        ("ReadCount", ctypes.c_uint32),
        ("WriteCount", ctypes.c_uint32),
        ("QueueDepth", ctypes.c_uint32),
        ("SplitCount", ctypes.c_uint32),
        ("QueryTime", ctypes.c_int64),
        ("StorageDeviceNumber", ctypes.c_uint32),
        ("StorageManagerName", ctypes.c_wchar * 8),
    ]


class PROCESSOR_POWER_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("Number", ctypes.c_ulong),
        ("MaxMhz", ctypes.c_ulong),
        ("CurrentMhz", ctypes.c_ulong),
        ("MhzLimit", ctypes.c_ulong),
        ("MaxIdleState", ctypes.c_ulong),
        ("CurrentIdleState", ctypes.c_ulong),
    ]


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
ntdll = ctypes.WinDLL("ntdll")
iphlpapi = ctypes.WinDLL("iphlpapi")
try:
    powrprof = ctypes.WinDLL("powrprof")
except Exception:
    powrprof = None

iphlpapi.GetIfTable2.argtypes = [ctypes.POINTER(ctypes.POINTER(MIB_IF_TABLE2))]
iphlpapi.GetIfTable2.restype = ctypes.c_uint32
iphlpapi.FreeMibTable.argtypes = [ctypes.c_void_p]
iphlpapi.FreeMibTable.restype = None


def _ft_to_int(ft: FILETIME) -> int:
    return (ft.dwHighDateTime << 32) | ft.dwLowDateTime


# ============================================================================
# NVML (NVIDIA QUADRO P400) CTYPES
# ============================================================================
class nvmlUtilization_t(ctypes.Structure):
    _fields_ = [("gpu", ctypes.c_uint), ("memory", ctypes.c_uint)]


class nvmlMemory_t(ctypes.Structure):
    _fields_ = [
        ("total", ctypes.c_uint64),
        ("free", ctypes.c_uint64),
        ("used", ctypes.c_uint64),
    ]


class NvmlReader:
    def __init__(self):
        self.lib = None
        self.handle = None
        for path in (
            "nvml.dll",
            r"C:\Windows\System32\nvml.dll",
            r"C:\Program Files\NVIDIA Corporation\NVSMI\nvml.dll",
        ):
            try:
                lib = ctypes.CDLL(path)
                if lib.nvmlInit_v2() == 0:
                    handle = ctypes.c_void_p()
                    if lib.nvmlDeviceGetHandleByIndex_v2(0, ctypes.byref(handle)) == 0:
                        self.lib = lib
                        self.handle = handle
                        break
            except Exception:
                continue

    def read(self):
        if not self.lib or not self.handle:
            return {}
        out = {}
        util = nvmlUtilization_t()
        if self.lib.nvmlDeviceGetUtilizationRates(self.handle, ctypes.byref(util)) == 0:
            out["util_pct"] = float(util.gpu)
        temp = ctypes.c_uint()
        if self.lib.nvmlDeviceGetTemperature(self.handle, 0, ctypes.byref(temp)) == 0:
            out["temp_c"] = float(temp.value)
        mem = nvmlMemory_t()
        if self.lib.nvmlDeviceGetMemoryInfo(self.handle, ctypes.byref(mem)) == 0:
            out["vram_total_mb"] = round(mem.total / (1024 * 1024), 1)
            out["vram_used_mb"] = round(mem.used / (1024 * 1024), 1)
        power_mw = ctypes.c_uint()
        if self.lib.nvmlDeviceGetPowerUsage(self.handle, ctypes.byref(power_mw)) == 0:
            out["power_w"] = round(power_mw.value / 1000.0, 2)
        return out


# ============================================================================
# OPTIONAL HWiNFO SHARED MEMORY READER (Global\HWiNFO_SENS_SM2)
# ============================================================================
class HwinfoReader:
    """Reads HWiNFO64 shared memory if active; returns empty dict otherwise."""

    SM_NAME = "Global\\HWiNFO_SENS_SM2"
    FILE_MAP_READ = 0x0004

    def read(self):
        h_map = kernel32.OpenFileMappingW(self.FILE_MAP_READ, False, self.SM_NAME)
        if not h_map:
            return {}
        p_buf = kernel32.MapViewOfFile(h_map, self.FILE_MAP_READ, 0, 0, 0)
        if not p_buf:
            kernel32.CloseHandle(h_map)
            return {}
        try:
            # Header: magic(4), version(4), revision(4), poll_time(8),
            # offset_sensor(4), size_sensor(4), num_sensor(4),
            # offset_reading(4), size_reading(4), num_reading(4)
            hdr = ctypes.string_at(p_buf, 44)
            magic, _ver, _rev, _poll, _off_s, _sz_s, _num_s, off_r, sz_r, num_r = struct.unpack(
                "<IIIqIIIIII", hdr
            )
            if magic != 0x53695748 or num_r == 0 or sz_r < 312 or num_r > 2048:
                return {}

            cpu_temp = None
            vcore_v = None
            psu_w = None
            fan_rpms = []

            for i in range(num_r):
                rec = ctypes.string_at(p_buf + off_r + i * sz_r, 312)
                r_type = struct.unpack_from("<I", rec, 0)[0]
                label = rec[12:140].split(b"\x00", 1)[0].decode("latin-1", errors="ignore").lower()
                val = struct.unpack_from("<d", rec, 284)[0]

                if r_type == 1 and cpu_temp is None and ("package" in label or "cpu" in label) and "distance" not in label:
                    cpu_temp = round(val, 1)
                elif r_type == 2 and vcore_v is None and ("vcore" in label or "core vid" in label):
                    vcore_v = round(val, 3)
                elif r_type == 3:
                    fan_rpms.append(round(val))
                elif r_type == 5 and psu_w is None and ("cpu package power" in label or "total" in label):
                    psu_w = round(val, 1)

            result = {}
            if cpu_temp is not None:
                result["cpu_temp_c"] = cpu_temp
            if vcore_v is not None:
                result["vcore_v"] = vcore_v
            if psu_w is not None:
                result["package_power_w"] = psu_w
            if fan_rpms:
                result["fan_rpms"] = fan_rpms[:4]
            return result
        except Exception:
            return {}
        finally:
            kernel32.UnmapViewOfFile(p_buf)
            kernel32.CloseHandle(h_map)


# ============================================================================
# WORKSTATION METRICS COLLECTOR (STATEFUL DELTA TRACKING)
# ============================================================================
class WorkstationSampler:
    def __init__(self):
        self.logical_cpus = os.cpu_count() or 12
        self.nvml = NvmlReader()
        self.hwinfo = HwinfoReader()

        self.prev_cpu_times = None
        self.prev_per_core = None
        self.prev_net = {}
        self.prev_net_mono = None
        self.prev_disk = None
        self.prev_disk_mono = None

        self._cache_lock = threading.Lock()
        self._cached_llama = {}
        self._cached_ollama = {"online": False, "state": "STOPPED", "models": []}
        self._prev_llama_counters = None
        self._prev_llama_mono = None
        self._slot_active_start_mono = None
        self._slot_start_counters = None
        self._pending_inf_requests = []
        self._cached_services = {}
        self._cached_disks = []
        self._cached_volumes = []
        self._cached_processes = []
        self._cached_win_services = {}
        self._cached_tasks = []
        self._cached_wddm = {}
        self._cached_slow_mono = 0.0
        self._cached_deep_mono = 0.0
        self._last_slow_ok_mono = None
        self._last_deep_ok_mono = None
        self._probe_errors = {"slow": None, "deep": None}
        self._bg_started = False

    def _start_bg_probes(self):
        if self._bg_started:
            return
        self._bg_started = True
        t = threading.Thread(target=self._bg_probe_loop, daemon=True, name="Z440-SlowProbes")
        t.start()

    def _bg_probe_loop(self):
        while not shutdown_event.is_set():
            try:
                self._refresh_slow_probes()
            except Exception:
                pass
            now = time.monotonic()
            if (now - self._cached_deep_mono) >= 20.0:
                self._cached_deep_mono = now
                try:
                    self._refresh_deep_windows_probes()
                except Exception:
                    pass
            shutdown_event.wait(timeout=3.0)

    def _sample_dynamic_freq_mhz(self):
        if powrprof is None:
            return None, []
        try:
            buf = (PROCESSOR_POWER_INFORMATION * self.logical_cpus)()
            status = powrprof.CallNtPowerInformation(11, None, 0, ctypes.byref(buf), ctypes.sizeof(buf))
            if status == 0:
                mhz_list = [int(buf[i].CurrentMhz) for i in range(self.logical_cpus) if buf[i].CurrentMhz > 0]
                if mhz_list:
                    return round(sum(mhz_list) / len(mhz_list), 1), mhz_list
        except Exception:
            pass
        return None, []

    def _sample_cpu(self):
        idle, kernel, user = FILETIME(), FILETIME(), FILETIME()
        usage_pct = None
        if kernel32.GetSystemTimes(ctypes.byref(idle), ctypes.byref(kernel), ctypes.byref(user)):
            cur = (_ft_to_int(idle), _ft_to_int(kernel), _ft_to_int(user))
            if self.prev_cpu_times is not None:
                d_idle = cur[0] - self.prev_cpu_times[0]
                d_total = (cur[1] - self.prev_cpu_times[1]) + (cur[2] - self.prev_cpu_times[2])
                if d_total > 0:
                    usage_pct = round(max(0.0, min(100.0, (d_total - d_idle) * 100.0 / d_total)), 1)
            self.prev_cpu_times = cur

        per_core = []
        buf = (SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION * self.logical_cpus)()
        ret_len = ctypes.c_ulong()
        status = ntdll.NtQuerySystemInformation(8, ctypes.byref(buf), ctypes.sizeof(buf), ctypes.byref(ret_len))
        if status == 0:
            cur_cores = [(buf[i].IdleTime, buf[i].KernelTime, buf[i].UserTime) for i in range(self.logical_cpus)]
            if self.prev_per_core is not None:
                for i in range(self.logical_cpus):
                    d_i = cur_cores[i][0] - self.prev_per_core[i][0]
                    d_t = (cur_cores[i][1] - self.prev_per_core[i][1]) + (cur_cores[i][2] - self.prev_per_core[i][2])
                    pct = round(max(0.0, min(100.0, (d_t - d_i) * 100.0 / d_t)), 1) if d_t > 0 else None
                    per_core.append(pct)
            self.prev_per_core = cur_cores

        freq_mhz, per_core_mhz = self._sample_dynamic_freq_mhz()

        return {
            "usage_pct": usage_pct,
            "freq_mhz": freq_mhz,
            "per_core_pct": per_core,
            "per_core_mhz": per_core_mhz,
            "source_timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
            "quality": "LIVE" if usage_pct is not None else "UNKNOWN",
        }

    def _sample_memory(self):
        ms = MEMORYSTATUSEX()
        ms.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
        if not kernel32.GlobalMemoryStatusEx(ctypes.byref(ms)):
            return {}
        total_gb = ms.ullTotalPhys / (1024 ** 3)
        avail_gb = ms.ullAvailPhys / (1024 ** 3)
        used_gb = total_gb - avail_gb
        return {
            "total_gb": round(total_gb, 2),
            "used_gb": round(used_gb, 2),
            "available_gb": round(avail_gb, 2),
            "used_pct": round(used_gb * 100.0 / total_gb, 1) if total_gb > 0 else 0.0,
        }

    def _sample_storage(self):
        free_avail = ctypes.c_uint64()
        total_bytes = ctypes.c_uint64()
        total_free = ctypes.c_uint64()
        out = {}
        if kernel32.GetDiskFreeSpaceExW(
            ctypes.c_wchar_p("C:\\"),
            ctypes.byref(free_avail),
            ctypes.byref(total_bytes),
            ctypes.byref(total_free),
        ):
            t_gb = total_bytes.value / (1024 ** 3)
            f_gb = total_free.value / (1024 ** 3)
            out["c_total_gb"] = round(t_gb, 1)
            out["c_free_gb"] = round(f_gb, 1)
            out["c_used_pct"] = round((t_gb - f_gb) * 100.0 / t_gb, 1) if t_gb > 0 else 0.0

        # PhysicalDrive0 IOCTL_DISK_PERFORMANCE (0x00070020)
        now_mono = time.monotonic()
        h_dev = kernel32.CreateFileW(
            r"\\.\PhysicalDrive0", 0, 3, None, 3, 0, None
        )
        if h_dev and h_dev != wintypes.HANDLE(-1).value:
            try:
                dp = DISK_PERFORMANCE()
                ret_bytes = wintypes.DWORD()
                ok = kernel32.DeviceIoControl(
                    h_dev, 0x00070020, None, 0, ctypes.byref(dp), ctypes.sizeof(dp), ctypes.byref(ret_bytes), None
                )
                if ok:
                    cur = (dp.BytesRead, dp.BytesWritten)
                    if self.prev_disk is not None and self.prev_disk_mono is not None:
                        dt = now_mono - self.prev_disk_mono
                        if dt > 0.05:
                            out["read_mbps"] = round(max(0, cur[0] - self.prev_disk[0]) / (dt * 1024 * 1024), 2)
                            out["write_mbps"] = round(max(0, cur[1] - self.prev_disk[1]) / (dt * 1024 * 1024), 2)
                    self.prev_disk = cur
                    self.prev_disk_mono = now_mono
            finally:
                kernel32.CloseHandle(h_dev)
        return out

    def _sample_network(self):
        table_ptr = ctypes.POINTER(MIB_IF_TABLE2)()
        if iphlpapi.GetIfTable2(ctypes.byref(table_ptr)) != 0 or not table_ptr:
            return {}

        now_mono = time.monotonic()
        net_out = {}
        try:
            count = table_ptr.contents.NumEntries
            rows_ptr = ctypes.cast(
                ctypes.addressof(table_ptr.contents.Table),
                ctypes.POINTER(MIB_IF_ROW2),
            )
            cur_counters = {}
            for i in range(count):
                row = rows_ptr[i]
                # IfOperStatusUp == 1; exclude Loopback (24) and Tunnel (131)
                if row.OperStatus != 1 or row.Type in (24, 131):
                    continue
                desc = row.Description.strip()
                desc_lower = desc.lower()
                if any(
                    skip in desc_lower
                    for skip in (
                        "virtual",
                        "hyper-v",
                        "loopback",
                        "filter",
                        "qos",
                        "wfp",
                        "npcap",
                        "wan miniport",
                        "native wifi",
                        "scheduler",
                    )
                ):
                    continue
                if row.Type not in (6, 71):  # Ethernet (6) or IEEE 802.11 Wi-Fi (71)
                    continue

                key = f"{row.InterfaceIndex}:{desc}"
                in_oct = row.InOctets
                out_oct = row.OutOctets
                cur_counters[key] = (in_oct, out_oct)

                down_mbps = None
                up_mbps = None
                nic_quality = "UNKNOWN"
                if key in self.prev_net and self.prev_net_mono is not None:
                    dt = now_mono - self.prev_net_mono
                    prev_in, prev_out = self.prev_net[key]
                    if dt > 0.05 and in_oct >= prev_in and out_oct >= prev_out:
                        down_mbps = round(((in_oct - prev_in) * 8.0) / (dt * 1_000_000.0), 3)
                        up_mbps = round(((out_oct - prev_out) * 8.0) / (dt * 1_000_000.0), 3)
                        nic_quality = "LIVE"

                iface_type = "ethernet" if row.Type == 6 else "wifi"
                label = "LAN_1G" if row.Type == 6 else "WIFI"
                if label in net_out:
                    label = f"{label}_{row.InterfaceIndex}"
                link_mbps = round(row.TransmitLinkSpeed / 1_000_000.0, 1) if row.TransmitLinkSpeed > 0 else None
                net_out[label] = {
                    "name": desc,
                    "interface_type": iface_type,
                    "link_speed_mbps": link_mbps,
                    "down_mbps": down_mbps,
                    "up_mbps": up_mbps,
                    "rx_errors": int(row.InErrors),
                    "tx_errors": int(row.OutErrors),
                    "quality": nic_quality,
                    "source_timestamp": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                }
            self.prev_net = cur_counters
            self.prev_net_mono = now_mono
        finally:
            iphlpapi.FreeMibTable(table_ptr)
        return net_out

    def _run_ps_json(self, script: str, timeout: float = 8.0):
        flags = getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000)
        res = subprocess.run(
            ["powershell", "-NoProfile", "-NonInteractive", "-Command", script],
            capture_output=True,
            text=True,
            timeout=timeout,
            creationflags=flags,
        )
        if res.returncode != 0 or not res.stdout.strip():
            return None
        return json.loads(res.stdout.strip())

    def _refresh_deep_windows_probes(self):
        ts_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        ps_script = r"""
$ErrorActionPreference = 'SilentlyContinue'
$disks = @(Get-PhysicalDisk | Select-Object DeviceId, FriendlyName, MediaType, BusType, Size, HealthStatus, OperationalStatus)
$smart = @{}
try {
  Get-CimInstance -Namespace root\wmi -ClassName MSStorageDriver_FailurePredictStatus -OperationTimeoutSec 2 | ForEach-Object {
    $smart[$_.InstanceName] = $_.PredictFailure
  }
} catch {}
$vols = @(Get-Volume | Where-Object { $_.DriveLetter } | Select-Object DriveLetter, FileSystemLabel, Size, SizeRemaining)
$procs = @(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 10 Id, ProcessName, @{N='CpuSec';E={[math]::Round($_.CPU,2)}}, @{N='RamMb';E={[math]::Round($_.WorkingSet64/1MB,1)}})
$svcs = Get-Service
$svcSummary = @{
  total = @($svcs).Count
  running = @($svcs | Where-Object { $_.Status -eq 'Running' }).Count
  stopped = @($svcs | Where-Object { $_.Status -eq 'Stopped' }).Count
}
$tasks = @(Get-ScheduledTask -TaskPath '\' | Select-Object -First 8 TaskName, State | ForEach-Object {
  $info = Get-ScheduledTaskInfo -TaskName $_.TaskName -ErrorAction SilentlyContinue
  @{ name = $_.TaskName; state = [string]$_.State; last_run = if ($info.LastRunTime) { $info.LastRunTime.ToString('o') } else { $null }; last_result = $info.LastTaskResult }
})
$tcp = @(Get-NetTCPConnection -State Listen -LocalPort 8089,8099,8110,8120 | Select-Object LocalPort, OwningProcess)
$wddm = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -OperationTimeoutSec 2 | Select-Object -First 1 DedicatedUsage, SharedUsage)
@{ disks=$disks; smart=$smart; volumes=$vols; procs=$procs; svcSummary=$svcSummary; tasks=$tasks; tcp=$tcp; wddm=$wddm } | ConvertTo-Json -Depth 4 -Compress
"""
        try:
            data = self._run_ps_json(ps_script, timeout=18.0)
        except Exception as exc:
            with self._cache_lock:
                self._probe_errors["deep"] = str(exc)
            return
        if not isinstance(data, dict):
            with self._cache_lock:
                self._probe_errors["deep"] = "Deep Windows probe returned no data"
            return

        disks_out = []
        smart_map = data.get("smart") or {}
        for d in (data.get("disks") or []):
            dev_id = d.get("DeviceId")
            model = str(d.get("FriendlyName") or f"Disk {dev_id}")
            cap_gb = round(float(d["Size"]) / (1024 ** 3), 1) if isinstance(d.get("Size"), (int, float)) else None
            # Check if any WMI SMART entry matches model or device
            matched_smart = None
            for k, v in smart_map.items():
                if model.split()[0].lower() in k.lower():
                    matched_smart = bool(v)
                    break
            disks_out.append({
                "device_id": str(dev_id),
                "model": model,
                "media_type": str(d.get("MediaType") or "UNKNOWN"),
                "bus_type": str(d.get("BusType") or "UNKNOWN"),
                "capacity_gb": cap_gb,
                "health_status": str(d.get("HealthStatus") or "UNKNOWN"),
                "smart_supported": matched_smart is not None,
                "smart_status": ("PREDICT_FAIL" if matched_smart else "OK") if matched_smart is not None else "UNSUPPORTED",
                "source_timestamp": ts_iso,
            })

        vols_out = []
        for v in (data.get("volumes") or []):
            tot = v.get("Size")
            rem = v.get("SizeRemaining")
            if isinstance(tot, (int, float)) and tot > 0:
                tot_gb = round(tot / (1024 ** 3), 1)
                free_gb = round((rem or 0) / (1024 ** 3), 1)
                vols_out.append({
                    "drive": f"{v.get('DriveLetter')}:",
                    "label": str(v.get("FileSystemLabel") or ""),
                    "total_gb": tot_gb,
                    "free_gb": free_gb,
                    "used_pct": round((tot_gb - free_gb) * 100.0 / tot_gb, 1),
                    "source_timestamp": ts_iso,
                })

        procs_out = [
            {
                "pid": p.get("Id"),
                "name": p.get("ProcessName"),
                "cpu_sec": p.get("CpuSec"),
                "ram_mb": p.get("RamMb"),
            }
            for p in (data.get("procs") or [])
        ]

        wddm_out = {}
        wddm_list = data.get("wddm") or []
        if wddm_list and isinstance(wddm_list[0], dict):
            ded = wddm_list[0].get("DedicatedUsage")
            shr = wddm_list[0].get("SharedUsage")
            if isinstance(ded, (int, float)):
                wddm_out["wddm_dedicated_mb"] = round(ded / (1024 * 1024), 1)
            if isinstance(shr, (int, float)):
                wddm_out["wddm_shared_mb"] = round(shr / (1024 * 1024), 1)
            wddm_out["source_timestamp"] = ts_iso

        tcp_pid_map = {int(t["LocalPort"]): int(t["OwningProcess"]) for t in (data.get("tcp") or []) if t.get("LocalPort") and t.get("OwningProcess")}

        with self._cache_lock:
            self._cached_disks = disks_out
            self._cached_volumes = vols_out
            self._cached_processes = procs_out
            self._cached_win_services = data.get("svcSummary") or {}
            self._cached_tasks = data.get("tasks") or []
            self._cached_wddm = wddm_out
            self._cached_port_pids = tcp_pid_map
            self._last_deep_ok_mono = time.monotonic()
            self._probe_errors["deep"] = None

    def _refresh_slow_probes(self):
        # Refresh llama.cpp and local service port health every 3 seconds
        now = time.monotonic()
        if (now - self._cached_slow_mono) < 3.0:
            return
        self._cached_slow_mono = now
        ts_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()

        with self._cache_lock:
            port_pids = dict(getattr(self, "_cached_port_pids", {}))
            procs_by_pid = {p["pid"]: p["name"] for p in self._cached_processes if p.get("pid")}

        services = {}
        for name, cfg in SERVICE_PORTS.items():
            port = cfg["port"]
            health_path = cfg["health_path"]
            listening = False
            http_status = None
            online = False
            try:
                with socket.create_connection(("127.0.0.1", port), timeout=0.25):
                    listening = True
            except OSError:
                listening = False

            if listening and health_path:
                try:
                    with urllib.request.urlopen(f"http://127.0.0.1:{port}{health_path}", timeout=0.4) as r:
                        http_status = r.status
                        online = 200 <= r.status < 400
                except Exception:
                    online = False
            else:
                online = listening

            pid = port_pids.get(port)
            services[name] = {
                "online": online,
                "listening": listening,
                "port": port,
                "pid": pid,
                "process_name": procs_by_pid.get(pid) if pid else None,
                "http_status": http_status,
                "critical": cfg["critical"],
                "source_timestamp": ts_iso,
            }

        llama = {
            "online": services["llama_cpp"]["online"],
            "state": "STOPPED" if not services["llama_cpp"]["listening"] else ("ERROR" if not services["llama_cpp"]["online"] else "SLEEPING"),
            "source_timestamp": ts_iso,
        }
        completed_reqs = []
        if llama["online"]:
            try:
                with urllib.request.urlopen(f"{LLAMA_URL}/props", timeout=0.4) as r:
                    props = json.loads(r.read().decode("utf-8"))
                    model_path = props.get("model_path") or props.get("default_generation_settings", {}).get("model")
                    if model_path:
                        llama["model"] = os.path.basename(str(model_path))
            except Exception:
                pass
            slots_active = 0
            try:
                with urllib.request.urlopen(f"{LLAMA_URL}/slots", timeout=0.4) as r:
                    slots = json.loads(r.read().decode("utf-8"))
                    if isinstance(slots, list):
                        slots_active = sum(1 for s in slots if s.get("is_processing") or s.get("state", 0) != 0)
                        llama["slots_active"] = slots_active
                        llama["slots_total"] = len(slots)
            except Exception:
                pass

            pred_tok_total = None
            pred_sec_total = None
            prompt_tok_total = None
            prompt_sec_total = None
            try:
                with urllib.request.urlopen(f"{LLAMA_URL}/metrics", timeout=0.4) as r:
                    metrics_txt = r.read().decode("utf-8", errors="ignore")
                    for line in metrics_txt.splitlines():
                        if line.startswith("llamacpp:predicted_tokens_seconds "):
                            llama["lifetime_gen_tok_s"] = round(float(line.split()[-1]), 2)
                        elif line.startswith("llamacpp:prompt_tokens_seconds "):
                            llama["lifetime_prompt_tok_s"] = round(float(line.split()[-1]), 2)
                        elif line.startswith("llamacpp:tokens_predicted_total "):
                            pred_tok_total = float(line.split()[-1])
                        elif line.startswith("llamacpp:tokens_predicted_seconds_total "):
                            pred_sec_total = float(line.split()[-1])
                        elif line.startswith("llamacpp:prompt_tokens_total "):
                            prompt_tok_total = float(line.split()[-1])
                        elif line.startswith("llamacpp:prompt_seconds_total "):
                            prompt_sec_total = float(line.split()[-1])
            except Exception:
                pass

            # Compute active-window throughput from counter deltas (never report lifetime avg as live)
            live_gen = 0.0
            live_prompt = 0.0
            now_mono = time.monotonic()
            if pred_tok_total is not None and prompt_tok_total is not None:
                cur_c = (pred_tok_total, pred_sec_total or 0.0, prompt_tok_total, prompt_sec_total or 0.0)
                if self._prev_llama_counters is not None:
                    d_pt = cur_c[0] - self._prev_llama_counters[0]
                    d_ps = cur_c[1] - self._prev_llama_counters[1]
                    d_prt = cur_c[2] - self._prev_llama_counters[2]
                    d_prs = cur_c[3] - self._prev_llama_counters[3]
                    if d_pt > 0 and d_ps > 0:
                        live_gen = round(d_pt / d_ps, 2)
                    if d_prt > 0 and d_prs > 0:
                        live_prompt = round(d_prt / d_prs, 2)

                # Track slot active -> idle transitions for request-level instrumentation
                if slots_active > 0 and self._slot_active_start_mono is None:
                    self._slot_active_start_mono = now_mono
                    self._slot_start_counters = self._prev_llama_counters or cur_c
                elif slots_active == 0 and self._slot_active_start_mono is not None:
                    sc = self._slot_start_counters or cur_c
                    req_gen = max(0, int(round(cur_c[0] - sc[0])))
                    req_prompt = max(0, int(round(cur_c[2] - sc[2])))
                    req_dur_ms = round((now_mono - self._slot_active_start_mono) * 1000.0, 1)
                    if req_gen > 0 or req_prompt > 0:
                        d_gs = max(0.001, cur_c[1] - sc[1])
                        d_prs = max(0.001, cur_c[3] - sc[3])
                        completed_reqs.append({
                            "request_id": str(uuid.uuid4()),
                            "ts_utc": ts_iso,
                            "engine": "llama.cpp",
                            "model": llama.get("model") or "unknown",
                            "prompt_tokens": req_prompt,
                            "gen_tokens": req_gen,
                            "prompt_tok_s": round(req_prompt / d_prs, 2) if req_prompt > 0 else 0.0,
                            "gen_tok_s": round(req_gen / d_gs, 2) if req_gen > 0 else 0.0,
                            "duration_ms": req_dur_ms,
                        })
                    self._slot_active_start_mono = None
                    self._slot_start_counters = None

                self._prev_llama_counters = cur_c
                self._prev_llama_mono = now_mono

            llama["gen_tok_s"] = live_gen
            llama["prompt_tok_s"] = live_prompt
            if slots_active > 0 or live_gen > 0 or live_prompt > 0:
                llama["state"] = "INFERRING"
            elif llama.get("model"):
                llama["state"] = "SLEEPING"
            else:
                llama["state"] = "IDLE"

        # Probe Ollama (:11434) if active
        ollama = {"online": False, "state": "STOPPED", "models": [], "source_timestamp": ts_iso}
        try:
            with urllib.request.urlopen("http://127.0.0.1:11434/api/ps", timeout=0.3) as r:
                ps_data = json.loads(r.read().decode("utf-8"))
                models = ps_data.get("models") or []
                ollama["online"] = True
                ollama["models"] = [
                    {
                        "name": m.get("name"),
                        "size_mb": round(m.get("size", 0) / (1024 * 1024), 1),
                        "vram_mb": round(m.get("size_vram", 0) / (1024 * 1024), 1),
                    }
                    for m in models
                ]
                ollama["state"] = "LOADED" if models else "IDLE"
        except Exception:
            pass

        with self._cache_lock:
            self._cached_services = services
            self._cached_llama = llama
            self._cached_ollama = ollama
            self._last_slow_ok_mono = time.monotonic()
            self._probe_errors["slow"] = None
            if completed_reqs:
                self._pending_inf_requests.extend(completed_reqs)

    def collect(self, seq: int) -> dict:
        self._start_bg_probes()
        hwinfo_data = self.hwinfo.read()
        cpu_data = self._sample_cpu()
        if "cpu_temp_c" in hwinfo_data:
            cpu_data["temp_c"] = hwinfo_data["cpu_temp_c"]

        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        mem_data = self._sample_memory()
        if mem_data:
            mem_data["source_timestamp"] = now_iso
            mem_data["quality"] = "LIVE"
        gpu_data = self.nvml.read()
        if gpu_data:
            gpu_data["source_timestamp"] = now_iso
            gpu_data["quality"] = "LIVE"
        stor_data = self._sample_storage()

        with self._cache_lock:
            disks = list(self._cached_disks)
            volumes = list(self._cached_volumes)
            processes = list(self._cached_processes)
            win_services = dict(self._cached_win_services)
            tasks = list(self._cached_tasks)
            wddm = dict(self._cached_wddm)
            llama = dict(self._cached_llama)
            ollama = dict(self._cached_ollama)
            inf_reqs = list(self._pending_inf_requests)
            self._pending_inf_requests.clear()
            services = dict(self._cached_services)
            now_mono_c = time.monotonic()
            probe_cache = {
                "slow_age_sec": round(now_mono_c - self._last_slow_ok_mono, 2) if self._last_slow_ok_mono is not None else None,
                "deep_age_sec": round(now_mono_c - self._last_deep_ok_mono, 2) if self._last_deep_ok_mono is not None else None,
                "errors": dict(self._probe_errors),
            }

        if wddm:
            gpu_data.update(wddm)
        if stor_data or disks or volumes:
            stor_data["disks"] = disks
            stor_data["volumes"] = volumes
            stor_data["source_timestamp"] = now_iso
            stor_data["quality"] = "LIVE"

        sensor_sources = {
            "hwinfo_available": bool(hwinfo_data),
            "nvml_available": bool(gpu_data.get("util_pct") is not None),
            "ram_temp_supported": False,
            "vrm_temp_supported": False,
            "chipset_temp_supported": False,
            "psu_telemetry_supported": False,
        }

        return {
            "sample_id": str(uuid.uuid4()),
            "collector_seq": seq,
            "monotonic_ts": round(time.monotonic(), 3),
            "timestamp": time.time(),
            "iso_timestamp": now_iso,
            "source_timestamp": now_iso,
            "uptime_sec": round(kernel32.GetTickCount64() / 1000.0, 1),
            "cpu": cpu_data,
            "memory": mem_data,
            "gpu": gpu_data,
            "storage": stor_data,
            "network": self._sample_network(),
            "llama": llama,
            "ollama": ollama,
            "inference_requests": inf_reqs,
            "services": services,
            "win_services": win_services,
            "processes": processes,
            "scheduled_tasks": tasks,
            "sensors": hwinfo_data,
            "sensor_sources": sensor_sources,
            "probe_cache": probe_cache,
        }


# ============================================================================
# PERSISTENT HTTP KEEP-ALIVE PUSHER
# ============================================================================
class PersistentPusher:
    def __init__(self, host: str, port: int, path: str):
        self.host = host
        self.port = port
        self.path = path
        self.conn = None

    def _connect(self):
        self.close()
        self.conn = http.client.HTTPConnection(self.host, self.port, timeout=1.5)

    def close(self):
        if self.conn is not None:
            try:
                self.conn.close()
            except Exception:
                pass
            self.conn = None

    def push(self, payload: dict) -> int:
        body = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        headers = {
            "Content-Type": "application/json",
            "Connection": "keep-alive",
        }
        if INGEST_TOKEN:
            headers["Authorization"] = f"Bearer {INGEST_TOKEN}"
        for attempt in range(2):
            try:
                if self.conn is None:
                    self._connect()
                self.conn.request("POST", self.path, body=body, headers=headers)
                resp = self.conn.getresponse()
                resp.read()
                if resp.status >= 400:
                    raise RuntimeError(f"Ingest HTTP {resp.status}")
                return resp.status
            except Exception:
                self.close()
                if attempt == 1:
                    raise


def _handle_sig(sig, _frame):
    shutdown_event.set()


def main():
    parser = argparse.ArgumentParser(description="HP Z440 1 Hz Telemetry Pusher")
    parser.add_argument("--once", action="store_true", help="Collect one sample, print JSON, and exit")
    parser.add_argument("--dry-run", action="store_true", help="Do not push over HTTP")
    args = parser.parse_args()

    signal.signal(signal.SIGINT, _handle_sig)
    signal.signal(signal.SIGTERM, _handle_sig)

    sampler = WorkstationSampler()
    if args.once:
        sampler._refresh_deep_windows_probes()
        sampler._refresh_slow_probes()
    # Warm up delta counters once before first real sample
    sampler.collect(0)
    time.sleep(0.25)

    if args.once:
        frame = sampler.collect(1)
        if args.dry_run:
            print(json.dumps(frame, indent=2))
            return

    pusher = PersistentPusher(MINIPC_HOST, MINIPC_PORT, INGEST_PATH)
    seq = 1
    next_tick = time.monotonic()

    try:
        while not shutdown_event.is_set():
            frame = sampler.collect(seq)
            seq += 1

            if args.dry_run:
                print(json.dumps(frame))
            else:
                try:
                    pusher.push(frame)
                except Exception as exc:
                    if sys.stderr:
                        sys.stderr.write(f"[push error] {exc}\n")

            if args.once:
                break

            next_tick += PUSH_INTERVAL_SEC
            now = time.monotonic()
            if next_tick < now:
                next_tick = now + PUSH_INTERVAL_SEC
            shutdown_event.wait(timeout=max(0.0, next_tick - now))
    finally:
        pusher.close()


if __name__ == "__main__":
    main()
