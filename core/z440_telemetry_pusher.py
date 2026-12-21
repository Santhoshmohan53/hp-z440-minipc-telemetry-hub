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
import collections
import ctypes
from ctypes import wintypes
import datetime
import http.client
import json
import math
import os
import re
import shutil
import signal
import socket
import sqlite3
import struct
import subprocess
import sys
import threading
import time
import urllib.request
import uuid
import winreg

MINIPC_HOST = os.environ.get("MINIPC_HOST", "192.168.137.50")
MINIPC_PORT = int(os.environ.get("MINIPC_PORT", "8085"))
INGEST_PATH = "/api/ingest/workstation"
INGEST_TOKEN = os.environ.get("TELEMETRY_INGEST_TOKEN") or os.environ.get("INGEST_TOKEN", "")
PUSH_INTERVAL_SEC = 1.0
LLAMA_URL = os.environ.get("LLAMA_URL", "http://127.0.0.1:8089")

SERVICE_PORTS = {
    "llama_cpp": {"port": 8089, "health_path": "/health", "critical": True},
    "z440_inference": {"port": 8099, "health_path": "/health", "critical": True},
    "agent_hub": {"port": 8096, "health_path": None, "critical": False},
    "open_webui": {"port": 8097, "health_path": None, "critical": False},
    "whisper_stt": {"port": 8095, "health_path": None, "critical": False},
    "mcp_memory": {"port": 8001, "health_path": "/health", "critical": True},
    "mcp_system": {"host": "127.0.0.2", "port": 8002, "health_path": "/health", "critical": True},
    "chatgpt_gateway": {"port": 8101, "health_path": None, "critical": False},
    "langgraph_2024": {"port": 2024, "health_path": None, "critical": False},
    "langgraph_2025": {"port": 2025, "health_path": None, "critical": False},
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


class PERFORMANCE_INFORMATION(ctypes.Structure):
    _fields_ = [
        ("cb", wintypes.DWORD),
        ("CommitTotal", ctypes.c_size_t),
        ("CommitLimit", ctypes.c_size_t),
        ("CommitPeak", ctypes.c_size_t),
        ("PhysicalTotal", ctypes.c_size_t),
        ("PhysicalAvailable", ctypes.c_size_t),
        ("SystemCache", ctypes.c_size_t),
        ("KernelTotal", ctypes.c_size_t),
        ("KernelPaged", ctypes.c_size_t),
        ("KernelNonpaged", ctypes.c_size_t),
        ("PageSize", ctypes.c_size_t),
        ("HandleCount", wintypes.DWORD),
        ("ProcessCount", wintypes.DWORD),
        ("ThreadCount", wintypes.DWORD),
    ]


kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
ntdll = ctypes.WinDLL("ntdll")
iphlpapi = ctypes.WinDLL("iphlpapi")
try:
    psapi = ctypes.WinDLL("psapi")
except Exception:
    psapi = None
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


class nvmlPciInfo_t(ctypes.Structure):
    _fields_ = [
        ("busIdLegacy", ctypes.c_char * 16),
        ("domain", ctypes.c_uint),
        ("bus", ctypes.c_uint),
        ("device", ctypes.c_uint),
        ("pciDeviceId", ctypes.c_uint),
        ("pciSubSystemId", ctypes.c_uint),
        ("busId", ctypes.c_char * 32),
    ]


class NvmlReader:
    def __init__(self):
        self.lib = None
        self.handle = None
        self.init_error = None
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
                        self.init_error = None
                        break
            except Exception as exc:
                self.init_error = str(exc)
                continue

    def read(self):
        if not self.lib or not self.handle:
            return {}
        out = {}
        util = nvmlUtilization_t()
        if self.lib.nvmlDeviceGetUtilizationRates(self.handle, ctypes.byref(util)) == 0:
            out["util_pct"] = float(util.gpu)
            out["mem_util_pct"] = float(util.memory)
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
            out["power_supported"] = True
        else:
            out["power_supported"] = False

        # Identity, driver, PCI IDs, and independent current vs max PCIe link
        name_buf = ctypes.create_string_buffer(96)
        if hasattr(self.lib, "nvmlDeviceGetName") and self.lib.nvmlDeviceGetName(self.handle, name_buf, 96) == 0:
            out["name"] = name_buf.value.decode("utf-8", errors="ignore").strip()
        drv_buf = ctypes.create_string_buffer(80)
        if hasattr(self.lib, "nvmlSystemGetDriverVersion") and self.lib.nvmlSystemGetDriverVersion(drv_buf, 80) == 0:
            out["driver_version"] = drv_buf.value.decode("utf-8", errors="ignore").strip()
        pci = nvmlPciInfo_t()
        get_pci = getattr(self.lib, "nvmlDeviceGetPciInfo_v3", None) or getattr(self.lib, "nvmlDeviceGetPciInfo_v2", None)
        if get_pci and get_pci(self.handle, ctypes.byref(pci)) == 0:
            out["pci_bus_id"] = pci.busId.decode("utf-8", errors="ignore").strip() or pci.busIdLegacy.decode("utf-8", errors="ignore").strip()
            dev_id = pci.pciDeviceId
            out["pci_vendor_id"] = f"0x{dev_id & 0xFFFF:04x}"
            out["pci_device_id"] = f"0x{(dev_id >> 16) & 0xFFFF:04x}"
        val = ctypes.c_uint()
        if hasattr(self.lib, "nvmlDeviceGetCurrPcieLinkGeneration") and self.lib.nvmlDeviceGetCurrPcieLinkGeneration(self.handle, ctypes.byref(val)) == 0:
            out["pcie_gen_current"] = int(val.value)
        if hasattr(self.lib, "nvmlDeviceGetMaxPcieLinkGeneration") and self.lib.nvmlDeviceGetMaxPcieLinkGeneration(self.handle, ctypes.byref(val)) == 0:
            out["pcie_gen_max"] = int(val.value)
        if hasattr(self.lib, "nvmlDeviceGetCurrPcieLinkWidth") and self.lib.nvmlDeviceGetCurrPcieLinkWidth(self.handle, ctypes.byref(val)) == 0:
            out["pcie_width_current"] = int(val.value)
        if hasattr(self.lib, "nvmlDeviceGetMaxPcieLinkWidth") and self.lib.nvmlDeviceGetMaxPcieLinkWidth(self.handle, ctypes.byref(val)) == 0:
            out["pcie_width_max"] = int(val.value)
        return out


# ============================================================================
# OPTIONAL HWiNFO SHARED MEMORY READER (Global\HWiNFO_SENS_SM2)
# ============================================================================
class HwinfoReader:
    """Reads HWiNFO64 shared memory if active; returns empty dict otherwise."""

    SM_NAME = "Global\\HWiNFO_SENS_SM2"
    FILE_MAP_READ = 0x0004

    def __init__(self):
        self.last_error = None
        self.last_ok_iso = None

    def read(self):
        h_map = kernel32.OpenFileMappingW(self.FILE_MAP_READ, False, self.SM_NAME)
        if not h_map:
            err = ctypes.get_last_error()
            vsb = self._read_vsb_registry()
            if vsb:
                return vsb
            self.last_error = f"OpenFileMappingW failed (WinError {err})"
            return {}
        p_buf = kernel32.MapViewOfFile(h_map, self.FILE_MAP_READ, 0, 0, 0)
        if not p_buf:
            err = ctypes.get_last_error()
            kernel32.CloseHandle(h_map)
            vsb = self._read_vsb_registry()
            if vsb:
                return vsb
            self.last_error = f"MapViewOfFile failed (WinError {err})"
            return {}
        try:
            hdr = ctypes.string_at(p_buf, 44)
            magic, _ver, _rev, _poll, off_s, sz_s, num_s, off_r, sz_r, num_r = struct.unpack(
                "<IIIqIIIIII", hdr
            )
            if magic != 0x53695748 or num_r == 0 or sz_r < 312 or num_r > 2048:
                self.last_error = f"Invalid HWiNFO header (magic={hex(magic)}, num_r={num_r})"
                return {}

            sensor_names = {}
            if sz_s >= 136 and num_s <= 256:
                for si in range(num_s):
                    srec = ctypes.string_at(p_buf + off_s + si * sz_s, 136)
                    s_name = srec[8:136].split(b"\x00", 1)[0].decode("latin-1", errors="ignore").strip()
                    sensor_names[si] = s_name

            cpu_temp = None
            vcore_v = None
            pkg_w = None
            vrm_temp = None
            pch_temp = None
            psu_w = None
            cpu_fan_rpm = None
            sys_fan_rpm = None
            fan_rpms = []
            discovered = []

            for i in range(num_r):
                rec = ctypes.string_at(p_buf + off_r + i * sz_r, 312)
                r_type, s_idx = struct.unpack_from("<II", rec, 0)
                raw_label = rec[12:140].split(b"\x00", 1)[0].decode("latin-1", errors="ignore").strip()
                label = raw_label.lower()
                unit = rec[268:284].split(b"\x00", 1)[0].decode("latin-1", errors="ignore").strip()
                val = struct.unpack_from("<d", rec, 284)[0]
                if not math.isfinite(val):
                    continue

                if len(discovered) < 64:
                    discovered.append({
                        "sensor": sensor_names.get(s_idx, f"Sensor-{s_idx}"),
                        "label": raw_label,
                        "value": round(val, 3),
                        "unit": unit,
                        "type": r_type,
                        "source": "HWiNFO",
                    })

                if r_type == 1:
                    if cpu_temp is None and ("package" in label or "cpu" in label) and "distance" not in label:
                        cpu_temp = round(val, 1)
                    elif vrm_temp is None and ("vrm" in label or "vr mos" in label or "mosfet" in label):
                        vrm_temp = round(val, 1)
                    elif pch_temp is None and ("pch" in label or "chipset" in label):
                        pch_temp = round(val, 1)
                elif r_type == 2 and vcore_v is None and ("vcore" in label or "core vid" in label):
                    vcore_v = round(val, 3)
                elif r_type == 3:
                    rpm = round(val)
                    fan_rpms.append(rpm)
                    if cpu_fan_rpm is None and "cpu" in label:
                        cpu_fan_rpm = rpm
                    elif sys_fan_rpm is None and ("sys" in label or "chassis" in label or "rear" in label or "front" in label):
                        sys_fan_rpm = rpm
                elif r_type == 5:
                    if pkg_w is None and ("cpu package power" in label or "total" in label):
                        pkg_w = round(val, 1)
                    elif psu_w is None and ("psu" in label or "power supply" in label):
                        psu_w = round(val, 1)

            if cpu_fan_rpm is None and fan_rpms:
                cpu_fan_rpm = fan_rpms[0]
            if sys_fan_rpm is None and len(fan_rpms) > 1:
                sys_fan_rpm = fan_rpms[1]

            now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
            self.last_error = None
            self.last_ok_iso = now_iso

            result = {
                "source": "HWiNFO",
                "source_timestamp": now_iso,
                "discovered_sensors": discovered,
            }
            if cpu_temp is not None:
                result["cpu_temp_c"] = cpu_temp
            if vcore_v is not None:
                result["vcore_v"] = vcore_v
            if pkg_w is not None:
                result["package_power_w"] = pkg_w
            if vrm_temp is not None:
                result["vrm_temp_c"] = vrm_temp
            if pch_temp is not None:
                result["pch_temp_c"] = pch_temp
            if psu_w is not None:
                result["psu_power_w"] = psu_w
            if cpu_fan_rpm is not None:
                result["cpu_fan_rpm"] = cpu_fan_rpm
            if sys_fan_rpm is not None:
                result["system_fan_rpm"] = sys_fan_rpm
            if fan_rpms:
                result["fan_rpms"] = fan_rpms[:4]
            return result
        except Exception as exc:
            self.last_error = str(exc)
            return {}
        finally:
            kernel32.UnmapViewOfFile(p_buf)
            kernel32.CloseHandle(h_map)

    def _read_vsb_registry(self):
        """Fallback reader for HWiNFO64 Gadget registry keys (HKCU\\Software\\HWiNFO64\\VSB)."""
        try:
            key = winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Software\HWiNFO64\VSB")
        except OSError:
            return {}
        try:
            values = {}
            idx = 0
            while True:
                try:
                    name, val, _ = winreg.EnumValue(key, idx)
                    values[name] = val
                    idx += 1
                except OSError:
                    break
        finally:
            winreg.CloseKey(key)

        indices = sorted(
            {int(k[5:]) for k in values if k.startswith("Label") and k[5:].isdigit()}
        )
        if not indices:
            return {}

        cpu_temp = None
        vcore_v = None
        pkg_w = None
        vrm_temp = None
        pch_temp = None
        psu_w = None
        cpu_fan_rpm = None
        sys_fan_rpm = None
        fan_rpms = []
        discovered = []

        for i in indices:
            raw_label = str(values.get(f"Label{i}", "")).strip()
            sensor_name = str(values.get(f"Sensor{i}", "HWiNFO-VSB")).strip()
            val_str = str(values.get(f"Value{i}", "")).strip()
            raw_val = values.get(f"ValueRaw{i}")
            try:
                val = float(str(raw_val).replace(",", ""))
            except (TypeError, ValueError):
                continue
            if not math.isfinite(val):
                continue

            label = raw_label.lower()
            parts = val_str.rsplit(" ", 1)
            unit = parts[1] if len(parts) == 2 else ""

            if len(discovered) < 64:
                discovered.append({
                    "sensor": sensor_name,
                    "label": raw_label,
                    "value": round(val, 3),
                    "unit": unit,
                    "type": 0,
                    "source": "HWiNFO_VSB",
                })

            if "°c" in unit.lower() or "c" == unit.lower():
                if cpu_temp is None and ("cpu" in label or "core max" in label) and "distance" not in label:
                    cpu_temp = round(val, 1)
                elif vrm_temp is None and ("vrm" in label or "vr mos" in label or "mosfet" in label):
                    vrm_temp = round(val, 1)
                elif pch_temp is None and ("pch" in label or "chipset" in label):
                    pch_temp = round(val, 1)
            elif unit == "V" and vcore_v is None and ("vcore" in label or "core vid" in label):
                vcore_v = round(val, 3)
            elif unit.upper() == "RPM":
                rpm = round(val)
                fan_rpms.append(rpm)
                if cpu_fan_rpm is None and "cpu" in label:
                    cpu_fan_rpm = rpm
                elif sys_fan_rpm is None and ("sys" in label or "chassis" in label or "rear" in label or "front" in label):
                    sys_fan_rpm = rpm
            elif unit == "W":
                if pkg_w is None and ("cpu package power" in label or "package power" in label):
                    pkg_w = round(val, 1)
                elif psu_w is None and ("psu" in label or "power supply" in label):
                    psu_w = round(val, 1)

        if cpu_fan_rpm is None and fan_rpms:
            cpu_fan_rpm = fan_rpms[0]
        if sys_fan_rpm is None and len(fan_rpms) > 1:
            sys_fan_rpm = fan_rpms[1]

        now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        self.last_error = None
        self.last_ok_iso = now_iso

        result = {
            "source": "HWiNFO_VSB",
            "source_timestamp": now_iso,
            "discovered_sensors": discovered,
        }
        if cpu_temp is not None:
            result["cpu_temp_c"] = cpu_temp
        if vcore_v is not None:
            result["vcore_v"] = vcore_v
        if pkg_w is not None:
            result["package_power_w"] = pkg_w
        if vrm_temp is not None:
            result["vrm_temp_c"] = vrm_temp
        if pch_temp is not None:
            result["pch_temp_c"] = pch_temp
        if psu_w is not None:
            result["psu_power_w"] = psu_w
        if cpu_fan_rpm is not None:
            result["cpu_fan_rpm"] = cpu_fan_rpm
        if sys_fan_rpm is not None:
            result["system_fan_rpm"] = sys_fan_rpm
        if fan_rpms:
            result["fan_rpms"] = fan_rpms[:4]
        return result


class LibreHardwareMonitorReader:
    """Reads sensors from LibreHardwareMonitor local web server (/data.json)."""

    def __init__(self, url: str = "http://127.0.0.1:8086/data.json"):
        self.url = url
        self.last_error: str | None = None
        self.last_ok_iso: str | None = None

    @staticmethod
    def _parse_num(val_str: str) -> float | None:
        m = re.search(r"[-+]?\d+(?:\.\d+)?", str(val_str).replace(",", ""))
        if not m:
            return None
        try:
            return float(m.group(0))
        except ValueError:
            return None

    def read(self) -> dict:
        try:
            with urllib.request.urlopen(self.url, timeout=0.35) as resp:
                tree = json.loads(resp.read().decode("utf-8"))
        except Exception as exc:
            self.last_error = str(exc)
            return {}

        result: dict = {}
        fan_rpms: list[int] = []
        drive_temps: dict[str, dict] = {}
        core_temps: dict[str, float] = {}
        core_tjmax_dists: dict[str, float] = {}
        discovered_sensors: list[str] = []

        def _drive_key_from_sid(sid_str: str) -> str | None:
            m = re.match(r"^/(ssd|nvme|hdd)/(\d+)/", sid_str)
            return f"{m.group(1)}/{m.group(2)}" if m else None

        def walk(node: dict, parent_label: str = ""):
            node_text = str(node.get("Text") or "").strip()
            sid = str(node.get("SensorId") or "").lower()
            text = node_text.lower()
            val_str = str(node.get("Value") or "")
            next_parent = parent_label
            if not sid and node_text and node_text.lower() not in (
                "sensor", "temperatures", "voltages", "powers", "clocks",
                "load", "fans", "controls", "data", "throughput", "levels", "factors",
            ):
                next_parent = node_text

            if sid and val_str:
                num = self._parse_num(val_str)
                if num is not None:
                    if "/power/" in sid and sid.startswith("/intelcpu/") and ("package" in text or sid.endswith("/power/0")):
                        result.setdefault("package_power_w", round(num, 1))
                        discovered_sensors.append(sid)
                    elif "/voltage/" in sid and sid.startswith("/intelcpu/") and (text == "cpu core" or sid.endswith("/voltage/0")):
                        result.setdefault("vcore_v", round(num, 3))
                        discovered_sensors.append(sid)
                    elif "/temperature/" in sid:
                        if sid.startswith("/intelcpu/") and ("core max" in text or "cpu package" in text or text == "package"):
                            result.setdefault("cpu_temp_c", round(num, 1))
                            discovered_sensors.append(sid)
                        elif sid.startswith("/intelcpu/") and "distance to tjmax" in text:
                            m_core = re.search(r"core\s*#\s*(\d+)", text)
                            if m_core:
                                core_tjmax_dists[m_core.group(1)] = num
                                discovered_sensors.append(sid)
                        elif sid.startswith("/intelcpu/") and re.match(r"^cpu core\s*#\s*\d+$", text):
                            m_core = re.search(r"core\s*#\s*(\d+)", text)
                            if m_core:
                                core_temps[m_core.group(1)] = num
                        elif "/gpu-" in sid and "hot spot" in text:
                            result.setdefault("gpu_hot_spot_c", round(num, 1))
                            discovered_sensors.append(sid)
                        elif "ambient" in text or "system" in text:
                            result.setdefault("ambient_temp_c", round(num, 1))
                            discovered_sensors.append(sid)
                        elif "nvme" in sid or "ssd" in sid or "hdd" in sid or "ssd" in text or "drive" in text:
                            dkey = _drive_key_from_sid(sid)
                            if dkey:
                                entry = drive_temps.setdefault(dkey, {"id": dkey, "model": parent_label or dkey})
                                if "temp_c" not in entry:
                                    entry["temp_c"] = round(num, 1)
                                    entry["sensor_id"] = sid
                                    discovered_sensors.append(sid)
                            result.setdefault("drive_temp_c", round(num, 1))
                    elif "/level/" in sid and ("ssd" in sid or "nvme" in sid or "hdd" in sid) and ("life" in text or "health" in text):
                        dkey = _drive_key_from_sid(sid)
                        if dkey:
                            entry = drive_temps.setdefault(dkey, {"id": dkey, "model": parent_label or dkey})
                            entry["life_pct"] = round(num, 1)
                            discovered_sensors.append(sid)
                    elif "/factor/" in sid and ("ssd" in sid or "nvme" in sid or "hdd" in sid) and "power on hours" in text:
                        dkey = _drive_key_from_sid(sid)
                        if dkey:
                            entry = drive_temps.setdefault(dkey, {"id": dkey, "model": parent_label or dkey})
                            entry["power_on_hours"] = int(round(num))
                            discovered_sensors.append(sid)
                    elif "/fan/" in sid and "rpm" in val_str.lower():
                        rpm = int(round(num))
                        if rpm > 0:
                            if "/gpu-" in sid:
                                result.setdefault("gpu_fan_rpm", rpm)
                                discovered_sensors.append(sid)
                            else:
                                fan_rpms.append(rpm)
                                discovered_sensors.append(sid)
                                if "cpu" in text:
                                    result.setdefault("cpu_fan_rpm", rpm)
                                elif "chassis" in text or "rear" in text or "front" in text or "sys" in text:
                                    result.setdefault("system_fan_rpm", rpm)
            for child in node.get("Children") or []:
                if isinstance(child, dict):
                    walk(child, next_parent)

        if isinstance(tree, dict):
            walk(tree)
        tjmax_samples = [
            core_temps[cid] + core_tjmax_dists[cid]
            for cid in core_tjmax_dists
            if cid in core_temps and (core_temps[cid] + core_tjmax_dists[cid]) > 0
        ]
        if tjmax_samples:
            result["tjmax_c"] = round(sum(tjmax_samples) / len(tjmax_samples), 1)
        if drive_temps:
            result["drive_temps"] = drive_temps
        if fan_rpms:
            result["fan_rpms"] = fan_rpms[:4]
            result.setdefault("cpu_fan_rpm", fan_rpms[0])
            if len(fan_rpms) > 1:
                result.setdefault("system_fan_rpm", fan_rpms[1])

        if result:
            now_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
            result["source_timestamp"] = now_iso
            result["source_provider"] = "LHM"
            result["discovered_sensors"] = discovered_sensors
            self.last_error = None
            self.last_ok_iso = now_iso
        return result


# ============================================================================
# WORKSTATION METRICS COLLECTOR (STATEFUL DELTA TRACKING)
# ============================================================================
class WorkstationSampler:
    def __init__(self):
        self.logical_cpus = os.cpu_count() or 12
        self.nvml = NvmlReader()
        self.hwinfo = HwinfoReader()
        self.lhm = LibreHardwareMonitorReader()

        self.prev_cpu_times = None
        self.prev_per_core = None
        self.prev_cpu_mono = None
        self.prev_interrupts = None
        self.prev_net = {}
        self.prev_net_mono = None
        self.prev_disk = {}
        self.prev_disk_mono = None

        self._cpu_name = self._read_cpu_name()
        self._cpu_base_mhz = None
        self._cached_os_info = {}
        self._cached_os_counters = {}
        self._cached_tcp_summary = {}
        self._cached_firewall = {}
        self._cached_dns_ms = None
        self._cached_memory_layers = {}
        self._cached_agents = {}
        self._cached_container_runtime = {"installed": False, "status": "NOT_INSTALLED"}
        self._cached_win_services_list = []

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

    def _read_cpu_name(self):
        try:
            with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as k:
                val, _ = winreg.QueryValueEx(k, "ProcessorNameString")
                return str(val).strip()
        except Exception:
            return None

    def _sample_dynamic_freq_mhz(self):
        if powrprof is None:
            return None, [], None
        try:
            buf = (PROCESSOR_POWER_INFORMATION * self.logical_cpus)()
            status = powrprof.CallNtPowerInformation(11, None, 0, ctypes.byref(buf), ctypes.sizeof(buf))
            if status == 0:
                mhz_list = [int(buf[i].CurrentMhz) for i in range(self.logical_cpus) if buf[i].CurrentMhz > 0]
                max_mhz = int(buf[0].MaxMhz) if buf[0].MaxMhz > 0 else None
                if mhz_list:
                    return round(sum(mhz_list) / len(mhz_list), 1), mhz_list, max_mhz
        except Exception:
            pass
        return None, [], None

    def _sample_cpu(self):
        now_mono = time.monotonic()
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
        interrupt_rate = None
        buf = (SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION * self.logical_cpus)()
        ret_len = ctypes.c_ulong()
        status = ntdll.NtQuerySystemInformation(8, ctypes.byref(buf), ctypes.sizeof(buf), ctypes.byref(ret_len))
        if status == 0:
            cur_cores = [(buf[i].IdleTime, buf[i].KernelTime, buf[i].UserTime) for i in range(self.logical_cpus)]
            total_intr = sum(int(buf[i].InterruptCount) for i in range(self.logical_cpus))
            if self.prev_per_core is not None:
                for i in range(self.logical_cpus):
                    d_i = cur_cores[i][0] - self.prev_per_core[i][0]
                    d_t = (cur_cores[i][1] - self.prev_per_core[i][1]) + (cur_cores[i][2] - self.prev_per_core[i][2])
                    pct = round(max(0.0, min(100.0, (d_t - d_i) * 100.0 / d_t)), 1) if d_t > 0 else None
                    per_core.append(pct)
            if self.prev_interrupts is not None and self.prev_cpu_mono is not None:
                dt = now_mono - self.prev_cpu_mono
                if dt > 0.05 and total_intr >= self.prev_interrupts:
                    interrupt_rate = round((total_intr - self.prev_interrupts) / dt, 1)
            self.prev_per_core = cur_cores
            self.prev_interrupts = total_intr
            self.prev_cpu_mono = now_mono

        freq_mhz, per_core_mhz, max_mhz = self._sample_dynamic_freq_mhz()
        if max_mhz is not None:
            self._cpu_base_mhz = max_mhz

        return {
            "name": self._cpu_name,
            "logical_processors": self.logical_cpus,
            "base_mhz": self._cpu_base_mhz,
            "usage_pct": usage_pct,
            "freq_mhz": freq_mhz,
            "per_core_pct": per_core,
            "per_core_mhz": per_core_mhz,
            "interrupt_rate": interrupt_rate,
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
        out = {
            "total_gb": round(total_gb, 2),
            "used_gb": round(used_gb, 2),
            "available_gb": round(avail_gb, 2),
            "used_pct": round(used_gb * 100.0 / total_gb, 1) if total_gb > 0 else 0.0,
        }
        if psapi is not None:
            pi = PERFORMANCE_INFORMATION()
            pi.cb = ctypes.sizeof(PERFORMANCE_INFORMATION)
            if psapi.GetPerformanceInfo(ctypes.byref(pi), pi.cb):
                page_mb = pi.PageSize / (1024 * 1024)
                out["committed_mb"] = round(pi.CommitTotal * page_mb, 1)
                out["commit_limit_mb"] = round(pi.CommitLimit * page_mb, 1)
                out["handle_count"] = int(pi.HandleCount)
                out["process_count"] = int(pi.ProcessCount)
                out["thread_count"] = int(pi.ThreadCount)
        return out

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

        # Per-physical-drive IOCTL_DISK_PERFORMANCE (0x00070020)
        now_mono = time.monotonic()
        with self._cache_lock:
            disk_ids = [d.get("device_id") for d in self._cached_disks if d.get("device_id") is not None]
        if not disk_ids:
            disk_ids = ["0", "1", "2"]

        per_disk_io = {}
        tot_r_mbps = 0.0
        tot_w_mbps = 0.0
        tot_r_iops = 0.0
        tot_w_iops = 0.0
        tot_qdepth = 0
        any_io_delta = False
        r_lats = []
        w_lats = []

        for did in disk_ids:
            h_dev = kernel32.CreateFileW(rf"\\.\PhysicalDrive{did}", 0, 3, None, 3, 0, None)
            if not h_dev or h_dev == wintypes.HANDLE(-1).value:
                continue
            try:
                dp = DISK_PERFORMANCE()
                ret_bytes = wintypes.DWORD()
                ok = kernel32.DeviceIoControl(
                    h_dev, 0x00070020, None, 0, ctypes.byref(dp), ctypes.sizeof(dp), ctypes.byref(ret_bytes), None
                )
                if ok:
                    cur = (dp.BytesRead, dp.BytesWritten, dp.ReadCount, dp.WriteCount, dp.ReadTime, dp.WriteTime)
                    prev = self.prev_disk.get(str(did)) if isinstance(self.prev_disk, dict) else None
                    if prev is not None and self.prev_disk_mono is not None:
                        dt = now_mono - self.prev_disk_mono
                        if dt > 0.05 and cur[0] >= prev[0] and cur[1] >= prev[1]:
                            any_io_delta = True
                            r_mbps = round((cur[0] - prev[0]) / (dt * 1024 * 1024), 2)
                            w_mbps = round((cur[1] - prev[1]) / (dt * 1024 * 1024), 2)
                            r_iops = round(max(0, cur[2] - prev[2]) / dt, 1)
                            w_iops = round(max(0, cur[3] - prev[3]) / dt, 1)
                            d_rc = max(0, cur[2] - prev[2])
                            d_wc = max(0, cur[3] - prev[3])
                            r_lat = round(((cur[4] - prev[4]) / 10000.0) / d_rc, 2) if d_rc > 0 and cur[4] >= prev[4] else None
                            w_lat = round(((cur[5] - prev[5]) / 10000.0) / d_wc, 2) if d_wc > 0 and cur[5] >= prev[5] else None
                            tot_r_mbps += r_mbps
                            tot_w_mbps += w_mbps
                            tot_r_iops += r_iops
                            tot_w_iops += w_iops
                            tot_qdepth += int(dp.QueueDepth)
                            if r_lat is not None:
                                r_lats.append(r_lat)
                            if w_lat is not None:
                                w_lats.append(w_lat)
                            per_disk_io[str(did)] = {
                                "read_mbps": r_mbps,
                                "write_mbps": w_mbps,
                                "read_iops": r_iops,
                                "write_iops": w_iops,
                                "avg_read_latency_ms": r_lat,
                                "avg_write_latency_ms": w_lat,
                                "queue_depth": int(dp.QueueDepth),
                            }
                    if not isinstance(self.prev_disk, dict):
                        self.prev_disk = {}
                    self.prev_disk[str(did)] = cur
            finally:
                kernel32.CloseHandle(h_dev)

        self.prev_disk_mono = now_mono
        if any_io_delta:
            out["read_mbps"] = round(tot_r_mbps, 2)
            out["write_mbps"] = round(tot_w_mbps, 2)
            out["read_iops"] = round(tot_r_iops, 1)
            out["write_iops"] = round(tot_w_iops, 1)
            out["queue_depth"] = tot_qdepth
            if r_lats:
                out["avg_read_latency_ms"] = round(sum(r_lats) / len(r_lats), 2)
            if w_lats:
                out["avg_write_latency_ms"] = round(sum(w_lats) / len(w_lats), 2)
        out["per_disk_io"] = per_disk_io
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
                counter_reset = False
                if key in self.prev_net and self.prev_net_mono is not None:
                    dt = now_mono - self.prev_net_mono
                    prev_in, prev_out = self.prev_net[key]
                    if in_oct < prev_in or out_oct < prev_out:
                        counter_reset = True
                    elif dt > 0.05:
                        down_mbps = round(((in_oct - prev_in) * 8.0) / (dt * 1_000_000.0), 3)
                        up_mbps = round(((out_oct - prev_out) * 8.0) / (dt * 1_000_000.0), 3)
                        nic_quality = "LIVE"

                mac_len = min(int(row.PhysicalAddressLength), 32)
                mac_addr = ":".join(f"{int(row.PhysicalAddress[j]):02X}" for j in range(mac_len)) if mac_len > 0 else None

                iface_type = "ethernet" if row.Type == 6 else "wifi"
                label = "LAN_1G" if row.Type == 6 else "WIFI"
                if label in net_out:
                    label = f"{label}_{row.InterfaceIndex}"
                link_mbps = round(row.TransmitLinkSpeed / 1_000_000.0, 1) if row.TransmitLinkSpeed > 0 else None
                net_out[label] = {
                    "name": desc,
                    "mac_address": mac_addr,
                    "interface_type": iface_type,
                    "link_speed_mbps": link_mbps,
                    "down_mbps": down_mbps,
                    "up_mbps": up_mbps,
                    "in_octets": int(in_oct),
                    "out_octets": int(out_oct),
                    "counter_reset": counter_reset,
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

    def _probe_memory_db_readonly(self) -> dict:
        ts_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        db_path = os.environ.get(
            "VAULT_CORTEX_DB",
            r"C:\Users\user\.gemini\antigravity\scratch\obsidian-memory-bridge\vault_cortex.db",
        )
        if not os.path.isfile(db_path):
            return {"available": False, "reason": "vault_cortex.db not found", "source_timestamp": ts_iso}
        try:
            size_mb = round(os.path.getsize(db_path) / (1024 * 1024), 2)
            mtime_iso = datetime.datetime.fromtimestamp(os.path.getmtime(db_path), tz=datetime.timezone.utc).isoformat()
            conn = sqlite3.connect(f"file:{db_path}?mode=ro", uri=True, timeout=2.0)
            try:
                cur = conn.cursor()
                tables = {r[0] for r in cur.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()}
                doc_count = cur.execute("SELECT COUNT(*) FROM notes_meta").fetchone()[0] if "notes_meta" in tables else 0
                fts_count = cur.execute("SELECT COUNT(*) FROM notes_fts").fetchone()[0] if "notes_fts" in tables else 0
                vec_count = cur.execute("SELECT COUNT(*) FROM note_embeddings").fetchone()[0] if "note_embeddings" in tables else 0
                bit_count = cur.execute("SELECT COUNT(*) FROM passage_chunks_1bit").fetchone()[0] if "passage_chunks_1bit" in tables else 0
                edge_count = cur.execute("SELECT COUNT(*) FROM graph_edges").fetchone()[0] if "graph_edges" in tables else 0

                # Measure real read-only FTS5 query latency
                fts_lat_ms = None
                fts_results = None
                if "notes_fts" in tables and fts_count > 0:
                    t0 = time.perf_counter()
                    rows = cur.execute("SELECT rowid FROM notes_fts WHERE notes_fts MATCH 'telemetry' LIMIT 10").fetchall()
                    fts_lat_ms = round((time.perf_counter() - t0) * 1000.0, 2)
                    fts_results = len(rows)

                layers = [
                    {
                        "id": "B0",
                        "name": "MARKDOWN BASELINE",
                        "implemented": "notes_meta" in tables,
                        "document_count": doc_count,
                        "indexed_count": doc_count,
                        "indexed_unit": "notes",
                        "indexed_label": "SOURCE NOTES",
                        "vector_count": None,
                        "query_latency_ms": None,
                        "retrieval_results": None,
                        "recall_at_10": None,
                        "status": "LIVE" if "notes_meta" in tables else "NOT_IMPLEMENTED",
                    },
                    {
                        "id": "B1",
                        "name": "SQLITE FTS5 / BM25",
                        "implemented": "notes_fts" in tables and fts_count > 0,
                        "document_count": doc_count,
                        "indexed_count": fts_count,
                        "indexed_unit": "fts_notes",
                        "indexed_label": "FTS5 INDEXED NOTES",
                        "vector_count": None,
                        "query_latency_ms": fts_lat_ms,
                        "retrieval_results": fts_results,
                        "recall_at_10": None,
                        "status": "LIVE" if ("notes_fts" in tables and fts_count > 0) else "NOT_IMPLEMENTED",
                    },
                    {
                        "id": "B2",
                        "name": "DENSE FLOAT32 VECTOR",
                        "implemented": "note_embeddings" in tables and vec_count > 0,
                        "document_count": doc_count,
                        "indexed_count": vec_count,
                        "indexed_unit": "float32_vectors",
                        "indexed_label": "DENSE NOTE VECTORS",
                        "vector_count": vec_count,
                        "query_latency_ms": None,
                        "retrieval_results": None,
                        "recall_at_10": None,
                        "status": "LIVE" if ("note_embeddings" in tables and vec_count > 0) else "NOT_IMPLEMENTED",
                    },
                    {
                        "id": "B3",
                        "name": "1-BIT POPCOUNT VECTOR",
                        "implemented": "passage_chunks_1bit" in tables and bit_count > 0,
                        "document_count": doc_count,
                        "indexed_count": bit_count,
                        "indexed_unit": "1bit_chunks",
                        "indexed_label": "1-BIT PASSAGE CHUNKS",
                        "vector_count": bit_count,
                        "query_latency_ms": None,
                        "retrieval_results": None,
                        "recall_at_10": None,
                        "status": "LIVE" if ("passage_chunks_1bit" in tables and bit_count > 0) else "NOT_IMPLEMENTED",
                    },
                    {
                        "id": "B4",
                        "name": "BM25 + 1-BIT HYBRID",
                        "implemented": ("notes_fts" in tables and fts_count > 0 and "passage_chunks_1bit" in tables and bit_count > 0),
                        "document_count": doc_count,
                        "indexed_count": bit_count,
                        "indexed_unit": "1bit_chunks",
                        "indexed_label": "1-BIT PASSAGE CHUNKS",
                        "vector_count": bit_count,
                        "query_latency_ms": None,
                        "retrieval_results": None,
                        "recall_at_10": None,
                        "status": "LIVE" if ("notes_fts" in tables and fts_count > 0 and "passage_chunks_1bit" in tables and bit_count > 0) else "NOT_IMPLEMENTED",
                    },
                    {
                        "id": "B5",
                        "name": "BM25 + 1-BIT + GRAPH PPR",
                        "implemented": ("graph_edges" in tables and edge_count > 0),
                        "document_count": doc_count,
                        "indexed_count": edge_count,
                        "indexed_unit": "graph_edges",
                        "indexed_label": "GRAPH EDGES",
                        "vector_count": bit_count,
                        "edge_count": edge_count,
                        "query_latency_ms": None,
                        "retrieval_results": None,
                        "recall_at_10": None,
                        "status": "LIVE" if ("graph_edges" in tables and edge_count > 0) else "NOT_IMPLEMENTED",
                    },
                ]
                return {
                    "available": True,
                    "db_path": db_path,
                    "index_size_mb": size_mb,
                    "last_index_run": mtime_iso,
                    "document_count": doc_count,
                    "indexed_record_count": fts_count,
                    "vector_count": vec_count,
                    "chunk_1bit_count": bit_count,
                    "graph_edge_count": edge_count,
                    "query_latency_ms": fts_lat_ms,
                    "retrieval_results": fts_results,
                    "recall_at_10": None,
                    "index_error_count": 0,
                    "layers": layers,
                    "source_timestamp": ts_iso,
                }
            finally:
                conn.close()
        except Exception as exc:
            return {"available": False, "error": str(exc), "source_timestamp": ts_iso}

    def _refresh_deep_windows_probes(self):
        ts_iso = datetime.datetime.now(datetime.timezone.utc).isoformat()
        ps_script = r"""
$ErrorActionPreference = 'SilentlyContinue'
$disks = @(Get-PhysicalDisk | Select-Object DeviceId, FriendlyName, Manufacturer, SerialNumber, MediaType, BusType, Size, HealthStatus, OperationalStatus)
$smart = @{}
try {
  Get-CimInstance -Namespace root\wmi -ClassName MSStorageDriver_FailurePredictStatus -OperationTimeoutSec 2 | ForEach-Object {
    $smart[$_.InstanceName] = $_.PredictFailure
  }
} catch {}
$partMap = @{}
try {
  Get-Partition | Where-Object { $_.DriveLetter } | ForEach-Object {
    $partMap[[string]$_.DriveLetter] = [string]$_.DiskNumber
  }
} catch {}
$vols = @(Get-Volume | Where-Object { $_.DriveLetter } | ForEach-Object {
  $dl = [string]$_.DriveLetter
  @{ DriveLetter=$dl; FileSystemLabel=$_.FileSystemLabel; Size=$_.Size; SizeRemaining=$_.SizeRemaining; DiskNumber=$partMap[$dl] }
})
$procs = @(Get-Process | Sort-Object WorkingSet64 -Descending | Select-Object -First 15 Id, ProcessName, @{N='CpuSec';E={[math]::Round($_.CPU,2)}}, @{N='RamMb';E={[math]::Round($_.WorkingSet64/1MB,1)}})
$svcs = Get-Service
$cimSvcs = @{}
try {
  Get-CimInstance Win32_Service -OperationTimeoutSec 3 | ForEach-Object {
    $cimSvcs[$_.Name] = @{ pid=$_.ProcessId; start=$_.StartMode }
  }
} catch {}
$procStats = @{}
Get-Process | ForEach-Object { $procStats[$_.Id] = @{ cpu=[math]::Round($_.CPU,2); ram=[math]::Round($_.WorkingSet64/1MB,1) } }
$svcList = @($svcs | Where-Object { $_.Name -match 'llama|z440|hermes|nvidia|nvdisplay|w32time|winmgmt|dnscache|mpssvc|lanman|bits|eventlog|schedule' -or $_.Status -eq 'Running' } | Select-Object -First 25 | ForEach-Object {
  $meta = $cimSvcs[$_.Name]
  $spid = if ($meta) { [int]$meta.pid } else { 0 }
  $ps = if ($spid -gt 0) { $procStats[$spid] } else { $null }
  @{ name=$_.Name; display_name=$_.DisplayName; state=[string]$_.Status; startup_type=if($meta){[string]$meta.start}else{'UNKNOWN'}; pid=$spid; cpu_sec=if($ps){$ps.cpu}else{$null}; ram_mb=if($ps){$ps.ram}else{$null} }
})
$svcSummary = @{
  total = @($svcs).Count
  running = @($svcs | Where-Object { $_.Status -eq 'Running' }).Count
  stopped = @($svcs | Where-Object { $_.Status -eq 'Stopped' }).Count
  start_pending = @($svcs | Where-Object { $_.Status -eq 'StartPending' }).Count
  stop_pending = @($svcs | Where-Object { $_.Status -eq 'StopPending' }).Count
}
$tasks = @(Get-ScheduledTask -TaskPath '\' | Select-Object -First 10 TaskName, State | ForEach-Object {
  $info = Get-ScheduledTaskInfo -TaskName $_.TaskName -ErrorAction SilentlyContinue
  @{ name = $_.TaskName; state = [string]$_.State; last_run = if ($info.LastRunTime -and $info.LastRunTime.Year -gt 1990) { $info.LastRunTime.ToString('o') } else { $null }; next_run = if ($info.NextRunTime -and $info.NextRunTime.Year -gt 1990) { $info.NextRunTime.ToString('o') } else { $null }; last_result = $info.LastTaskResult; failure_count = $info.NumberOfMissedRuns }
})
$tcpListen = @(Get-NetTCPConnection -State Listen -LocalPort 8089,8099,8110,8120 | Select-Object LocalPort, OwningProcess)
$tcpCounts = @{
  established = @(Get-NetTCPConnection -State Established).Count
  listening = @(Get-NetTCPConnection -State Listen).Count
}
$osObj = Get-CimInstance Win32_OperatingSystem -OperationTimeoutSec 2
$osInfo = if ($osObj) { @{ caption=$osObj.Caption; version=$osObj.Version; build_number=$osObj.BuildNumber; boot_time=$osObj.LastBootUpTime.ToString('o') } } else { @{} }
$pfUsage = @(Get-CimInstance Win32_PageFileUsage -OperationTimeoutSec 2)
$pfTotalMb = ($pfUsage | Measure-Object -Property AllocatedBaseSize -Sum).Sum
$pfUsedMb = ($pfUsage | Measure-Object -Property CurrentUsage -Sum).Sum
$osCounters = Get-CimInstance Win32_PerfFormattedData_PerfOS_System -OperationTimeoutSec 2
$osCountersMap = if ($osCounters) { @{ context_switches_sec=$osCounters.ContextSwitchesPersec; processor_queue_len=$osCounters.ProcessorQueueLength; pagefile_total_mb=$pfTotalMb; pagefile_used_mb=$pfUsedMb } } else { @{ pagefile_total_mb=$pfTotalMb; pagefile_used_mb=$pfUsedMb } }
$fw = @{}
try {
  Get-NetFirewallProfile | ForEach-Object { $fw[$_.Name] = [bool]$_.Enabled }
} catch {}
$wddm = @(Get-CimInstance Win32_PerfFormattedData_GPUPerformanceCounters_GPUAdapterMemory -OperationTimeoutSec 2 | Select-Object -First 1 DedicatedUsage, SharedUsage)
@{ disks=$disks; smart=$smart; volumes=$vols; procs=$procs; svcSummary=$svcSummary; svcList=$svcList; tasks=$tasks; tcp=$tcpListen; tcpCounts=$tcpCounts; osInfo=$osInfo; osCounters=$osCountersMap; fw=$fw; wddm=$wddm } | ConvertTo-Json -Depth 4 -Compress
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
            matched_smart = None
            for k, v in smart_map.items():
                if model.split()[0].lower() in k.lower():
                    matched_smart = bool(v)
                    break
            disks_out.append({
                "device_id": str(dev_id),
                "model": model,
                "manufacturer": str(d.get("Manufacturer") or "").strip() or None,
                "serial": str(d.get("SerialNumber") or "").strip() or None,
                "media_type": str(d.get("MediaType") or "UNKNOWN"),
                "bus_type": str(d.get("BusType") or "UNKNOWN"),
                "capacity_gb": cap_gb,
                "health_status": str(d.get("HealthStatus") or "UNKNOWN"),
                "smart_supported": matched_smart is not None,
                "smart_status": ("PREDICT_FAIL" if matched_smart else "OK") if matched_smart is not None else "NOT EXPOSED BY DEVICE",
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
                    "physical_disk_id": v.get("DiskNumber"),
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

        # Container runtime check
        docker_bin = shutil.which("docker") or shutil.which("podman")
        container_rt = {"installed": bool(docker_bin), "runtime": os.path.basename(docker_bin) if docker_bin else None, "status": "CONFIGURED" if docker_bin else "NOT_INSTALLED"}

        # DNS probe latency
        dns_ms = None
        try:
            t_dns = time.perf_counter()
            socket.getaddrinfo("localhost", None)
            dns_ms = round((time.perf_counter() - t_dns) * 1000.0, 2)
        except Exception:
            dns_ms = None

        mem_layers = self._probe_memory_db_readonly()

        with self._cache_lock:
            self._cached_disks = disks_out
            self._cached_volumes = vols_out
            self._cached_processes = procs_out
            self._cached_win_services = data.get("svcSummary") or {}
            self._cached_win_services_list = data.get("svcList") or []
            self._cached_tasks = data.get("tasks") or []
            self._cached_wddm = wddm_out
            self._cached_port_pids = tcp_pid_map
            self._cached_os_info = data.get("osInfo") or {}
            self._cached_os_counters = data.get("osCounters") or {}
            self._cached_tcp_summary = data.get("tcpCounts") or {}
            self._cached_firewall = data.get("fw") or {}
            self._cached_dns_ms = dns_ms
            self._cached_container_runtime = container_rt
            self._cached_memory_layers = mem_layers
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
            host = cfg.get("host", "127.0.0.1")
            port = cfg["port"]
            health_path = cfg["health_path"]
            listening = False
            http_status = None
            online = False
            try:
                with socket.create_connection((host, port), timeout=0.25):
                    listening = True
            except OSError:
                listening = False

            if listening and health_path:
                try:
                    with urllib.request.urlopen(f"http://{host}:{port}{health_path}", timeout=0.4) as r:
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
            "runtime_state": "STOPPED" if not services["llama_cpp"]["listening"] else ("ERROR" if not services["llama_cpp"]["online"] else "SLEEPING"),
            "source_timestamp": ts_iso,
        }
        completed_reqs = []
        if llama["online"]:
            try:
                with urllib.request.urlopen(f"{LLAMA_URL}/props", timeout=0.4) as r:
                    props = json.loads(r.read().decode("utf-8"))
                    model_path = props.get("model_path") or props.get("default_generation_settings", {}).get("model")
                    if model_path:
                        llama["model_path"] = str(model_path)
                        llama["model"] = os.path.basename(str(model_path))
                    dgs = props.get("default_generation_settings") or {}
                    if isinstance(dgs.get("n_ctx"), int):
                        llama["context_size"] = dgs["n_ctx"]
                    if isinstance(props.get("n_batch"), int):
                        llama["batch_size"] = props["n_batch"]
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
                        if slots and isinstance(slots[0], dict):
                            if isinstance(slots[0].get("n_ctx"), int):
                                llama["context_size"] = slots[0]["n_ctx"]
                            if isinstance(slots[0].get("n_past"), int):
                                llama["kv_cache_tokens"] = slots[0]["n_past"]
                            elif isinstance(slots[0].get("n_prompt_tokens_cache"), int):
                                llama["kv_cache_tokens"] = slots[0]["n_prompt_tokens_cache"]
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
                llama["runtime_state"] = "INFERRING"
                llama["active_gen_tok_s"] = live_gen
                llama["active_prompt_tok_s"] = live_prompt
            elif llama.get("model"):
                llama["state"] = "SLEEPING"
                llama["runtime_state"] = "READY · IDLE"
                llama["active_gen_tok_s"] = None
                llama["active_prompt_tok_s"] = None
            else:
                llama["state"] = "IDLE"
                llama["runtime_state"] = "READY · IDLE"
                llama["active_gen_tok_s"] = None
                llama["active_prompt_tok_s"] = None
            if completed_reqs:
                llama["last_request"] = completed_reqs[-1]

        # Ollama is retired from the active monitoring stack (replaced by llama.cpp :8089).
        # Preserve static stopped contract payload for backward compatibility with collectors/UI.
        ollama = {"online": False, "state": "STOPPED", "models": [], "source_timestamp": ts_iso}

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
        hwinfo_raw = self.hwinfo.read()
        lhm_data = self.lhm.read()
        hwinfo_data = {**hwinfo_raw, **lhm_data} if lhm_data else hwinfo_raw
        field_sources: dict[str, str] = {}
        for k in hwinfo_raw:
            if k not in ("source_timestamp", "source_provider", "discovered_sensors"):
                field_sources[k] = "HWiNFO"
        for k in lhm_data:
            if k not in ("source_timestamp", "source_provider", "discovered_sensors"):
                field_sources[k] = "LHM"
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
            win_services_list = list(self._cached_win_services_list)
            tasks = list(self._cached_tasks)
            wddm = dict(self._cached_wddm)
            llama = dict(self._cached_llama)
            ollama = dict(self._cached_ollama)
            os_info = dict(self._cached_os_info)
            os_counters = dict(self._cached_os_counters)
            tcp_summary = dict(self._cached_tcp_summary)
            firewall = dict(self._cached_firewall)
            dns_ms = self._cached_dns_ms
            container_runtime = dict(self._cached_container_runtime)
            memory_layers = dict(self._cached_memory_layers)
            inf_reqs = list(self._pending_inf_requests)
            self._pending_inf_requests.clear()
            services = dict(self._cached_services)
            now_mono_c = time.monotonic()
            probe_cache = {
                "slow_age_sec": round(now_mono_c - self._last_slow_ok_mono, 2) if self._last_slow_ok_mono is not None else None,
                "deep_age_sec": round(now_mono_c - self._last_deep_ok_mono, 2) if self._last_deep_ok_mono is not None else None,
                "errors": dict(self._probe_errors),
            }

        if os_counters:
            if isinstance(os_counters.get("context_switches_sec"), (int, float)):
                cpu_data["context_switches_sec"] = int(os_counters["context_switches_sec"])
            if isinstance(os_counters.get("processor_queue_len"), (int, float)):
                cpu_data["processor_queue_len"] = int(os_counters["processor_queue_len"])
            pf_tot = os_counters.get("pagefile_total_mb")
            pf_use = os_counters.get("pagefile_used_mb")
            if isinstance(pf_tot, (int, float)) and pf_tot > 0 and isinstance(pf_use, (int, float)):
                mem_data["pagefile_total_mb"] = round(float(pf_tot), 1)
                mem_data["pagefile_used_mb"] = round(float(pf_use), 1)
                mem_data["pagefile_pct"] = round(float(pf_use) * 100.0 / float(pf_tot), 1)

        if wddm:
            gpu_data.update(wddm)
        if stor_data or disks or volumes:
            stor_data["disks"] = disks
            stor_data["volumes"] = volumes
            stor_data["source_timestamp"] = now_iso
            stor_data["quality"] = "LIVE"

        agent_procs = [p for p in processes if any(k in str(p.get("name", "")).lower() for k in ("hermes", "agy", "antigravity", "langgraph"))]
        lg_ports = [p for k, p in (("langgraph_2024", 2024), ("langgraph_2025", 2025)) if services.get(k, {}).get("online")]
        agents_payload = {
            "configured": bool(lg_ports),
            "orchestrator": f"LangGraph Dev ({', '.join(f':{p}' for p in lg_ports)})" if lg_ports else None,
            "status": "LIVE" if lg_ports else "NOT_CONFIGURED",
            "reason": None if lg_ports else "No agent orchestrator endpoint configured",
            "discovered_processes": agent_procs,
            "source_timestamp": now_iso,
        }

        sensor_sources = {
            "hwinfo_available": bool(hwinfo_data),
            "hwinfo_error": self.hwinfo.last_error,
            "hwinfo_last_ok_iso": self.hwinfo.last_ok_iso,
            "lhm_available": bool(lhm_data),
            "lhm_error": self.lhm.last_error,
            "lhm_last_ok_iso": self.lhm.last_ok_iso,
            "sensor_provider": (
                "LHM+HWiNFO" if (lhm_data and hwinfo_raw)
                else ("LHM" if lhm_data else ("HWiNFO" if hwinfo_raw else "NONE"))
            ),
            "field_sources": field_sources,
            "nvml_available": bool(gpu_data.get("util_pct") is not None),
            "nvml_error": self.nvml.init_error,
            "gpu_power_supported": bool(gpu_data.get("power_supported")),
            "ram_temp_supported": False,
            "vrm_temp_supported": "vrm_temp_c" in hwinfo_data,
            "pch_temp_supported": "pch_temp_c" in hwinfo_data,
            "chipset_temp_supported": "pch_temp_c" in hwinfo_data,
            "psu_telemetry_supported": "psu_power_w" in hwinfo_data,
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
            "os_info": os_info,
            "tcp_summary": tcp_summary,
            "firewall": firewall,
            "dns_probe_ms": dns_ms,
            "llama": llama,
            "ollama": ollama,
            "inference_requests": inf_reqs,
            "services": services,
            "win_services": win_services,
            "win_services_list": win_services_list,
            "container_runtime": container_runtime,
            "processes": processes,
            "scheduled_tasks": tasks,
            "memory_layers": memory_layers,
            "agents": agents_payload,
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
    retry_buffer: collections.deque = collections.deque(maxlen=30)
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
                    # Drain up to 2 still-fresh buffered frames (< 3.5s old) on recovery
                    drained = 0
                    while retry_buffer and drained < 2:
                        buf_ts, buf_frame = retry_buffer[0]
                        if (time.monotonic() - buf_ts) > 3.5:
                            retry_buffer.popleft()
                            continue
                        pusher.push(buf_frame)
                        retry_buffer.popleft()
                        drained += 1
                except Exception as exc:
                    retry_buffer.append((time.monotonic(), frame))
                    if sys.stderr:
                        sys.stderr.write(f"[push error] {exc} (buffered={len(retry_buffer)})\n")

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
