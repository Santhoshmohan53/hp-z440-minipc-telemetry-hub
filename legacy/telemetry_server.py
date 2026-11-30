import os
import sys
import time
import json
import socket
import threading
import subprocess
import ctypes
from ctypes import wintypes
from http.server import HTTPServer, BaseHTTPRequestHandler

# ---------------------------------------------------------------------------
# Windows C API Declarations
# ---------------------------------------------------------------------------
class MEMORYSTATUSEX(ctypes.Structure):
    _fields_ = [
        ('dwLength', wintypes.DWORD),
        ('dwMemoryLoad', wintypes.DWORD),
        ('ullTotalPhys', ctypes.c_uint64),
        ('ullAvailPhys', ctypes.c_uint64),
        ('ullTotalPageFile', ctypes.c_uint64),
        ('ullAvailPageFile', ctypes.c_uint64),
        ('ullTotalVirtual', ctypes.c_uint64),
        ('ullAvailVirtual', ctypes.c_uint64),
        ('ullAvailExtendedVirtual', ctypes.c_uint64),
    ]

class SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION(ctypes.Structure):
    _fields_ = [
        ('IdleTime', ctypes.c_int64),
        ('KernelTime', ctypes.c_int64),
        ('UserTime', ctypes.c_int64),
        ('DpcTime', ctypes.c_int64),
        ('InterruptTime', ctypes.c_int64),
        ('InterruptCount', wintypes.ULONG),
    ]

class NVML_UTILIZATION(ctypes.Structure):
    _fields_ = [('gpu', ctypes.c_uint32), ('memory', ctypes.c_uint32)]

class NVML_MEMORY(ctypes.Structure):
    _fields_ = [('total', ctypes.c_uint64), ('free', ctypes.c_uint64), ('used', ctypes.c_uint64)]

class MIB_IF_ROW2(ctypes.Structure):
    _fields_ = [
        ('InterfaceLuid', ctypes.c_uint64),
        ('InterfaceIndex', wintypes.DWORD),
        ('InterfaceGuid', ctypes.c_byte * 16),
        ('Alias', ctypes.c_wchar * 257),
        ('Description', ctypes.c_wchar * 257),
        ('PhysicalAddressLength', wintypes.ULONG),
        ('PhysicalAddress', ctypes.c_byte * 32),
        ('PermanentPhysicalAddress', ctypes.c_byte * 32),
        ('Mtu', wintypes.ULONG),
        ('Type', wintypes.ULONG),
        ('TunnelType', wintypes.DWORD),
        ('MediaType', wintypes.DWORD),
        ('PhysicalMediumType', wintypes.DWORD),
        ('AccessType', wintypes.DWORD),
        ('DirectionType', wintypes.DWORD),
        ('InterfaceAndOperStatusFlags', ctypes.c_byte * 4),
        ('OperStatus', wintypes.DWORD),
        ('AdminStatus', wintypes.DWORD),
        ('MediaConnectState', wintypes.DWORD),
        ('NetworkGuid', ctypes.c_byte * 16),
        ('ConnectionType', wintypes.DWORD),
        ('InOctets', ctypes.c_uint64),
        ('InUcastPkts', ctypes.c_uint64),
        ('InNUcastPkts', ctypes.c_uint64),
        ('InDiscards', ctypes.c_uint64),
        ('InErrors', ctypes.c_uint64),
        ('InUnknownProtos', ctypes.c_uint64),
        ('InUcastOctets', ctypes.c_uint64),
        ('InMulticastOctets', ctypes.c_uint64),
        ('InBroadcastOctets', ctypes.c_uint64),
        ('OutOctets', ctypes.c_uint64),
    ]

class MIB_IF_TABLE2(ctypes.Structure):
    _fields_ = [('NumEntries', wintypes.ULONG), ('Table', MIB_IF_ROW2 * 32)]

# Try load NVML
_nvml = None
_nvml_handle = None
try:
    _nvml = ctypes.windll.LoadLibrary('nvml.dll')
    if _nvml.nvmlInit_v2() == 0:
        h = ctypes.c_void_p()
        if _nvml.nvmlDeviceGetHandleByIndex_v2(0, ctypes.byref(h)) == 0:
            _nvml_handle = h
except Exception:
    _nvml = None

num_cores = 12
arr_type = SYSTEM_PROCESSOR_PERFORMANCE_INFORMATION * num_cores
prev_cpu = None
prev_net = None
prev_time = 0

latest_stats = {}
stats_lock = threading.Lock()

def telemetry_worker():
    global prev_cpu, prev_net, prev_time, latest_stats
    while True:
        try:
            now = time.time()
            dt = max(0.001, now - prev_time) if prev_time > 0 else 1.0

            # 1. RAM
            mem = MEMORYSTATUSEX()
            mem.dwLength = ctypes.sizeof(MEMORYSTATUSEX)
            ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(mem))
            total_ram_gb = round(mem.ullTotalPhys / (1024**3), 2)
            free_ram_gb = round(mem.ullAvailPhys / (1024**3), 2)
            used_ram_gb = round(total_ram_gb - free_ram_gb, 2)
            ram_pct = int(mem.dwMemoryLoad)

            # 2. CPU
            cur_cpu = arr_type()
            ctypes.windll.ntdll.NtQuerySystemInformation(8, ctypes.byref(cur_cpu), ctypes.sizeof(cur_cpu), None)
            per_core = []
            total_cpu_pct = 0.0

            if prev_cpu is not None:
                total_idle = 0
                total_all = 0
                for i in range(num_cores):
                    idle = cur_cpu[i].IdleTime - prev_cpu[i].IdleTime
                    kernel = cur_cpu[i].KernelTime - prev_cpu[i].KernelTime
                    user = cur_cpu[i].UserTime - prev_cpu[i].UserTime
                    tot = kernel + user
                    c_pct = round(100.0 * (tot - idle) / tot, 1) if tot > 0 else 0.0
                    c_pct = max(0.0, min(100.0, c_pct))
                    per_core.append(c_pct)
                    total_idle += idle
                    total_all += tot
                if total_all > 0:
                    total_cpu_pct = round(100.0 * (total_all - total_idle) / total_all, 1)
                    total_cpu_pct = max(0.0, min(100.0, total_cpu_pct))
            else:
                per_core = [0.0] * num_cores

            prev_cpu = cur_cpu

            # 3. GPU (NVIDIA Quadro P400)
            gpu_data = {
                "name": "NVIDIA Quadro P400",
                "temp_c": 0,
                "core_util_pct": 0,
                "mem_util_pct": 0,
                "vram_used_mb": 0,
                "vram_total_mb": 2048,
                "fan_pct": 0,
                "power_w": 0.0,
                "active": False
            }

            if _nvml and _nvml_handle:
                try:
                    temp = ctypes.c_uint32()
                    if _nvml.nvmlDeviceGetTemperature(_nvml_handle, 0, ctypes.byref(temp)) == 0:
                        gpu_data["temp_c"] = temp.value
                    
                    util = NVML_UTILIZATION()
                    if _nvml.nvmlDeviceGetUtilizationRates(_nvml_handle, ctypes.byref(util)) == 0:
                        gpu_data["core_util_pct"] = util.gpu
                        gpu_data["mem_util_pct"] = util.memory

                    mem_gpu = NVML_MEMORY()
                    if _nvml.nvmlDeviceGetMemoryInfo(_nvml_handle, ctypes.byref(mem_gpu)) == 0:
                        gpu_data["vram_used_mb"] = int(mem_gpu.used // (1024*1024))
                        gpu_data["vram_total_mb"] = int(mem_gpu.total // (1024*1024))

                    fan = ctypes.c_uint32()
                    if _nvml.nvmlDeviceGetFanSpeed(_nvml_handle, ctypes.byref(fan)) == 0:
                        gpu_data["fan_pct"] = fan.value

                    pwr = ctypes.c_uint32()
                    if _nvml.nvmlDeviceGetPowerUsage(_nvml_handle, ctypes.byref(pwr)) == 0:
                        gpu_data["power_w"] = round(pwr.value / 1000.0, 1)

                    gpu_data["active"] = True
                except Exception:
                    pass

            # 4. Storage (C: Drive)
            free_b = ctypes.c_uint64()
            tot_b = ctypes.c_uint64()
            ctypes.windll.kernel32.GetDiskFreeSpaceExW('C:\\', ctypes.byref(free_b), ctypes.byref(tot_b), None)
            c_tot_gb = round(tot_b.value / (1024**3), 1)
            c_free_gb = round(free_b.value / (1024**3), 1)
            c_used_gb = round(c_tot_gb - c_free_gb, 1)
            c_pct = int(100.0 * c_used_gb / c_tot_gb) if c_tot_gb > 0 else 0

            # 5. Network Throughput
            net_down_mbps = 0.0
            net_up_mbps = 0.0
            cur_in = 0
            cur_out = 0
            p_table = ctypes.POINTER(MIB_IF_TABLE2)()
            if ctypes.windll.iphlpapi.GetIfTable2(ctypes.byref(p_table)) == 0:
                table = p_table.contents
                for i in range(min(table.NumEntries, 32)):
                    row = table.Table[i]
                    alias = row.Alias
                    if "Wi-Fi" in alias or "Ethernet" in alias:
                        cur_in += row.InOctets
                        cur_out += row.OutOctets
                ctypes.windll.iphlpapi.FreeMibTable(p_table)

            if prev_net is not None:
                din = max(0, cur_in - prev_net[0])
                dout = max(0, cur_out - prev_net[1])
                net_down_mbps = round((din * 8) / (dt * 1_000_000), 2)
                net_up_mbps = round((dout * 8) / (dt * 1_000_000), 2)

            prev_net = (cur_in, cur_out)
            prev_time = now

            # Top processes (refresh every 2s)
            top_procs = []
            try:
                p = subprocess.run(["tasklist", "/FO", "CSV", "/NH"], capture_output=True, text=True, creationflags=subprocess.CREATE_NO_WINDOW)
                procs = []
                for line in p.stdout.splitlines():
                    parts = line.strip().split('","')
                    if len(parts) >= 5:
                        p_name = parts[0].strip('"')
                        p_pid = parts[1].strip('"')
                        mem_str = parts[4].replace('"', '').replace(' K', '').replace(',', '').replace('.', '')
                        try:
                            mem_kb = int(mem_str)
                            procs.append({"name": p_name, "pid": p_pid, "mem_mb": round(mem_kb / 1024, 1)})
                        except ValueError:
                            pass
                procs.sort(key=lambda x: x["mem_mb"], reverse=True)
                top_procs = procs[:6]
            except Exception:
                pass

            stat_bundle = {
                "timestamp": time.strftime("%H:%M:%S"),
                "cpu": {
                    "model": "Intel(R) Xeon(R) CPU E5-1650 v4 @ 3.60GHz",
                    "cores": 6,
                    "threads": 12,
                    "total_pct": total_cpu_pct,
                    "per_thread": per_core
                },
                "ram": {
                    "total_gb": total_ram_gb,
                    "used_gb": used_ram_gb,
                    "free_gb": free_ram_gb,
                    "pct": ram_pct
                },
                "gpu": gpu_data,
                "disk": {
                    "drive": "C:",
                    "total_gb": c_tot_gb,
                    "used_gb": c_used_gb,
                    "free_gb": c_free_gb,
                    "pct": c_pct
                },
                "network": {
                    "down_mbps": net_down_mbps,
                    "up_mbps": net_up_mbps
                },
                "top_processes": top_procs
            }

            with stats_lock:
                latest_stats = stat_bundle

        except Exception as e:
            pass
        
        time.sleep(1.0)

# ---------------------------------------------------------------------------
# HTML Dashboard Templates
# ---------------------------------------------------------------------------

HUD_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Workstation Real-Time Telemetry HUD</title>
<style>
  :root {
    --bg: #0d1117;
    --card: #161b22;
    --border: #30363d;
    --text: #c9d1d9;
    --text-bright: #f0f6fc;
    --accent: #58a6ff;
    --accent2: #238636;
    --accent-warn: #d29922;
    --accent-crit: #f85149;
    --bar-bg: #21262d;
  }
  body.light-mode {
    --bg: #f6f8fa;
    --card: #ffffff;
    --border: #d0d7de;
    --text: #57606a;
    --text-bright: #24292f;
    --accent: #0969da;
    --accent2: #1a7f37;
    --accent-warn: #9a6700;
    --accent-crit: #cf222e;
    --bar-bg: #eaeef2;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  body { background: var(--bg); color: var(--text); padding: 16px; transition: background 0.3s, color 0.3s; }
  
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 12px; margin-bottom: 16px; }
  .title-group h1 { font-size: 20px; color: var(--text-bright); display: flex; align-items: center; gap: 8px; }
  .title-group p { font-size: 13px; color: var(--text); opacity: 0.8; }
  .controls { display: flex; gap: 10px; align-items: center; }
  .btn { background: var(--card); border: 1px solid var(--border); color: var(--text-bright); padding: 6px 14px; border-radius: 6px; cursor: pointer; font-size: 12px; font-weight: 600; text-decoration: none; }
  .btn:hover { border-color: var(--accent); }
  .pulse-dot { width: 10px; height: 10px; border-radius: 50%; background: #2ea043; display: inline-block; animation: pulse 1.5s infinite; }
  @keyframes pulse { 0% { opacity: 1; transform: scale(1); } 50% { opacity: 0.4; transform: scale(1.2); } 100% { opacity: 1; transform: scale(1); } }

  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 16px; box-shadow: 0 2px 4px rgba(0,0,0,0.1); }
  .card-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px; border-bottom: 1px dashed var(--border); padding-bottom: 8px; }
  .card-header h2 { font-size: 14px; color: var(--text-bright); text-transform: uppercase; letter-spacing: 0.5px; }
  .card-header .metric-val { font-size: 20px; font-weight: 700; color: var(--accent); }

  .bar-container { background: var(--bar-bg); height: 14px; border-radius: 4px; overflow: hidden; margin-bottom: 6px; position: relative; }
  .bar-fill { height: 100%; background: linear-gradient(90deg, var(--accent), #2ea043); transition: width 0.4s ease; width: 0%; }
  .bar-fill.warn { background: linear-gradient(90deg, #d29922, #f85149); }
  .bar-fill.crit { background: #f85149; }

  /* 12 Threads Grid */
  .threads-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; margin-top: 10px; }
  .thread-box { background: var(--bar-bg); border-radius: 4px; padding: 4px; font-size: 10px; text-align: center; }
  .thread-bar { background: var(--border); height: 4px; border-radius: 2px; margin-top: 4px; overflow: hidden; }
  .thread-bar-fill { height: 100%; background: var(--accent); width: 0%; transition: width 0.3s; }

  /* Info Rows */
  .stat-row { display: flex; justify-content: space-between; font-size: 13px; margin-bottom: 6px; }
  .stat-label { color: var(--text); }
  .stat-val { font-weight: 600; color: var(--text-bright); }

  /* Top Procs Table */
  table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 6px; }
  th { text-align: left; padding: 6px 4px; color: var(--text); border-bottom: 1px solid var(--border); }
  td { padding: 6px 4px; border-bottom: 1px solid var(--bar-bg); color: var(--text-bright); }
  
  .badge { padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: 600; background: var(--bar-bg); }
</style>
</head>
<body>

<header>
  <div class="title-group">
    <h1><span class="pulse-dot"></span> HP Z440 WORKSTATION MONITOR</h1>
    <p>Live Direct 1 Gbps LAN Telemetry &bull; Intel Xeon &bull; NVIDIA Quadro P400</p>
  </div>
  <div class="controls">
    <button class="btn" onclick="toggleTheme()" id="themeBtn">&#9788; Light Mode</button>
    <a href="/hardware" class="btn">&#9881; Hardware Specs</a>
    <span class="badge" id="liveClock">--:--:--</span>
  </div>
</header>

<div class="grid">
  <!-- CPU CARD -->
  <div class="card">
    <div class="card-header">
      <h2>CPU (Xeon E5-1650 v4)</h2>
      <span class="metric-val" id="cpuTotal">0%</span>
    </div>
    <div class="bar-container">
      <div class="bar-fill" id="cpuTotalBar"></div>
    </div>
    <div class="stat-row">
      <span class="stat-label">Cores / Threads:</span>
      <span class="stat-val">6 Cores / 12 Threads @ 3.60 GHz</span>
    </div>
    <div class="threads-grid" id="threadsContainer">
      <!-- 12 Threads rendered via JS -->
    </div>
  </div>

  <!-- GPU CARD -->
  <div class="card">
    <div class="card-header">
      <h2>GPU (Quadro P400)</h2>
      <span class="metric-val" id="gpuTemp">0 &deg;C</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">GPU Core Load:</span>
      <span class="stat-val" id="gpuUtil">0%</span>
    </div>
    <div class="bar-container">
      <div class="bar-fill" id="gpuUtilBar"></div>
    </div>
    <div class="stat-row">
      <span class="stat-label">VRAM Usage:</span>
      <span class="stat-val" id="vramText">0 MB / 2048 MB</span>
    </div>
    <div class="bar-container">
      <div class="bar-fill" id="vramBar"></div>
    </div>
    <div class="stat-row" style="margin-top: 8px;">
      <span class="stat-label">Fan Speed:</span>
      <span class="stat-val" id="gpuFan">0%</span>
    </div>
  </div>

  <!-- RAM CARD -->
  <div class="card">
    <div class="card-header">
      <h2>Memory (DDR4 ECC)</h2>
      <span class="metric-val" id="ramPct">0%</span>
    </div>
    <div class="bar-container">
      <div class="bar-fill" id="ramBar"></div>
    </div>
    <div class="stat-row">
      <span class="stat-label">Used Memory:</span>
      <span class="stat-val" id="ramUsed">0 GB</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">Available Free:</span>
      <span class="stat-val" id="ramFree">0 GB</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">Total Installed:</span>
      <span class="stat-val" id="ramTotal">16.0 GB</span>
    </div>
  </div>

  <!-- STORAGE & NETWORK CARD -->
  <div class="card">
    <div class="card-header">
      <h2>Storage &amp; Network</h2>
      <span class="metric-val" id="diskPct">0%</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">C: Drive Free:</span>
      <span class="stat-val" id="diskFreeText">0 GB</span>
    </div>
    <div class="bar-container">
      <div class="bar-fill" id="diskBar"></div>
    </div>
    <div class="stat-row" style="margin-top: 12px;">
      <span class="stat-label">&#8595; Download Rate:</span>
      <span class="stat-val" id="netDown" style="color: #2ea043;">0.0 Mbps</span>
    </div>
    <div class="stat-row">
      <span class="stat-label">&#8593; Upload Rate:</span>
      <span class="stat-val" id="netUp" style="color: var(--accent);">0.0 Mbps</span>
    </div>
  </div>

  <!-- TOP PROCESSES CARD -->
  <div class="card" style="grid-column: 1 / -1;">
    <div class="card-header">
      <h2>Workstation Heavy Processes</h2>
      <span class="badge">Live Active</span>
    </div>
    <table>
      <thead>
        <tr>
          <th>Process Name</th>
          <th>PID</th>
          <th>Memory Usage</th>
        </tr>
      </thead>
      <tbody id="procTableBody">
        <tr><td colspan="3">Scanning processes...</td></tr>
      </tbody>
    </table>
  </div>
</div>

<script>
  let isLight = false;
  function toggleTheme() {
    isLight = !isLight;
    document.body.classList.toggle('light-mode', isLight);
    document.getElementById('themeBtn').innerHTML = isLight ? '&#9790; Dark Mode' : '&#9788; Light Mode';
  }

  // Pre-generate 12 thread boxes
  const threadsContainer = document.getElementById('threadsContainer');
  for (let i = 0; i < 12; i++) {
    const box = document.createElement('div');
    box.className = 'thread-box';
    box.innerHTML = 'T' + i + ': <span id="t_val_' + i + '">0%</span><div class="thread-bar"><div class="thread-bar-fill" id="t_bar_' + i + '"></div></div>';
    threadsContainer.appendChild(box);
  }

  async function updateStats() {
    try {
      const res = await fetch('/api/stats');
      if (!res.ok) return;
      const data = await res.json();

      document.getElementById('liveClock').textContent = data.timestamp;

      // CPU
      const cpuTot = data.cpu.total_pct;
      document.getElementById('cpuTotal').textContent = cpuTot + '%';
      const cBar = document.getElementById('cpuTotalBar');
      cBar.style.width = cpuTot + '%';
      cBar.className = 'bar-fill' + (cpuTot > 85 ? ' crit' : (cpuTot > 65 ? ' warn' : ''));

      // Threads
      if (data.cpu.per_thread) {
        data.cpu.per_thread.forEach((pct, idx) => {
          const v = document.getElementById('t_val_' + idx);
          const b = document.getElementById('t_bar_' + idx);
          if (v && b) {
            v.textContent = Math.round(pct) + '%';
            b.style.width = pct + '%';
          }
        });
      }

      // GPU
      document.getElementById('gpuTemp').innerHTML = data.gpu.temp_c + ' &deg;C';
      document.getElementById('gpuUtil').textContent = data.gpu.core_util_pct + '%';
      document.getElementById('gpuUtilBar').style.width = data.gpu.core_util_pct + '%';
      document.getElementById('vramText').textContent = data.gpu.vram_used_mb + ' MB / ' + data.gpu.vram_total_mb + ' MB';
      const vramPct = Math.round(100 * data.gpu.vram_used_mb / data.gpu.vram_total_mb);
      document.getElementById('vramBar').style.width = vramPct + '%';
      document.getElementById('gpuFan').textContent = data.gpu.fan_pct + '%';

      // RAM
      document.getElementById('ramPct').textContent = data.ram.pct + '%';
      document.getElementById('ramBar').style.width = data.ram.pct + '%';
      document.getElementById('ramUsed').textContent = data.ram.used_gb + ' GB';
      document.getElementById('ramFree').textContent = data.ram.free_gb + ' GB';
      document.getElementById('ramTotal').textContent = data.ram.total_gb + ' GB';

      // Disk & Net
      document.getElementById('diskPct').textContent = data.disk.pct + '%';
      document.getElementById('diskBar').style.width = data.disk.pct + '%';
      document.getElementById('diskFreeText').textContent = data.disk.free_gb + ' GB free of ' + data.disk.total_gb + ' GB';
      document.getElementById('netDown').textContent = data.network.down_mbps + ' Mbps';
      document.getElementById('netUp').textContent = data.network.up_mbps + ' Mbps';

      // Top Procs
      const tbody = document.getElementById('procTableBody');
      if (data.top_processes && data.top_processes.length > 0) {
        let rows = '';
        data.top_processes.forEach(p => {
          rows += '<tr><td><strong>' + p.name + '</strong></td><td>' + p.pid + '</td><td>' + p.mem_mb + ' MB</td></tr>';
        });
        tbody.innerHTML = rows;
      }
    } catch (e) {
      console.error(e);
    }
  }

  setInterval(updateStats, 1000);
  updateStats();
</script>
</body>
</html>
"""

HARDWARE_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Workstation Hardware Blueprint & Sensors</title>
<style>
  :root {
    --bg: #0d1117;
    --card: #161b22;
    --border: #30363d;
    --text: #c9d1d9;
    --text-bright: #f0f6fc;
    --accent: #58a6ff;
    --accent-green: #238636;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
  body { background: var(--bg); color: var(--text); padding: 20px; }
  header { display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid var(--border); padding-bottom: 16px; margin-bottom: 20px; }
  h1 { font-size: 22px; color: var(--text-bright); }
  .btn { background: var(--card); border: 1px solid var(--border); color: var(--text-bright); padding: 8px 16px; border-radius: 6px; text-decoration: none; font-size: 13px; font-weight: 600; }
  .btn:hover { border-color: var(--accent); }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 20px; }
  .card { background: var(--card); border: 1px solid var(--border); border-radius: 8px; padding: 20px; }
  .card h2 { font-size: 16px; color: var(--accent); margin-bottom: 14px; border-bottom: 1px dashed var(--border); padding-bottom: 8px; }
  .item { display: flex; justify-content: space-between; padding: 8px 0; border-bottom: 1px solid #21262d; font-size: 13px; }
  .label { color: #8b949e; }
  .val { font-weight: 600; color: var(--text-bright); text-align: right; }
  .tag { background: #238636; color: #fff; padding: 2px 6px; border-radius: 4px; font-size: 11px; font-weight: 700; }
</style>
</head>
<body>
<header>
  <div>
    <h1>HP Z440 Workstation &bull; Hardware Blueprint & Sensors</h1>
    <p style="font-size: 13px; color: #8b949e; margin-top: 4px;">Hardware Diagnostics, Topology & Thermal Telemetry</p>
  </div>
  <div>
    <a href="/" class="btn">&#8592; Back to Real-Time HUD</a>
  </div>
</header>

<div class="grid">
  <!-- MOTHERBOARD & SYSTEM -->
  <div class="card">
    <h2>Motherboard &amp; Platform</h2>
    <div class="item"><span class="label">Chassis / System:</span><span class="val">HP Z440 Workstation</span></div>
    <div class="item"><span class="label">Motherboard:</span><span class="val">HP 212B (LGA2011-v3)</span></div>
    <div class="item"><span class="label">Chipset:</span><span class="val">Intel C612 Wellsburg PCH</span></div>
    <div class="item"><span class="label">BIOS Revision:</span><span class="val">M60 v02.56</span></div>
    <div class="item"><span class="label">Form Factor:</span><span class="val">Convertible Minitower</span></div>
    <div class="item"><span class="label">Power Supply:</span><span class="val">700W 90% Efficient Custom PSU</span></div>
    <div class="item"><span class="label">HWiNFO64 Integration:</span><span class="val"><span class="tag">ACTIVE</span></span></div>
  </div>

  <!-- CPU DEEP DIVE -->
  <div class="card">
    <h2>Processor Architecture</h2>
    <div class="item"><span class="label">Model:</span><span class="val">Intel Xeon E5-1650 v4</span></div>
    <div class="item"><span class="label">Microarchitecture:</span><span class="val">Broadwell-EP (14nm)</span></div>
    <div class="item"><span class="label">Core Topology:</span><span class="val">6 Physical Cores / 12 Logical Threads</span></div>
    <div class="item"><span class="label">Base Clock:</span><span class="val">3.60 GHz</span></div>
    <div class="item"><span class="label">Max Turbo Boost:</span><span class="val">4.00 GHz</span></div>
    <div class="item"><span class="label">L3 Smart Cache:</span><span class="val">15 MB Shared</span></div>
    <div class="item"><span class="label">TDP:</span><span class="val">140 Watts</span></div>
    <div class="item"><span class="label">Virtualization:</span><span class="val">VT-x, VT-d, EPT Supported</span></div>
  </div>

  <!-- GPU SPECS -->
  <div class="card">
    <h2>Graphics &amp; Compute</h2>
    <div class="item"><span class="label">GPU Processor:</span><span class="val">NVIDIA Quadro P400</span></div>
    <div class="item"><span class="label">Silicon Architecture:</span><span class="val">Pascal (GP107-825)</span></div>
    <div class="item"><span class="label">CUDA Cores:</span><span class="val">256 Cores</span></div>
    <div class="item"><span class="label">VRAM Capacity:</span><span class="val">2048 MB (2 GB) GDDR5</span></div>
    <div class="item"><span class="label">Memory Interface:</span><span class="val">64-bit @ 32.0 GB/s</span></div>
    <div class="item"><span class="label">Bus Interface:</span><span class="val">PCI Express 3.0 x16</span></div>
    <div class="item"><span class="label">Hardware Acceleration:</span><span class="val">NVENC / NVDEC H.264 / HEVC</span></div>
    <div class="item"><span class="label">Cooling:</span><span class="val">Active Single-Slot Blower Fan</span></div>
  </div>

  <!-- MEMORY & STORAGE -->
  <div class="card">
    <h2>Memory &amp; Storage Topology</h2>
    <div class="item"><span class="label">Total System RAM:</span><span class="val">32 GB DDR4 Registered ECC</span></div>
    <div class="item"><span class="label">Memory Bus:</span><span class="val">Quad-Channel (2133 MHz)</span></div>
    <div class="item"><span class="label">Memory Bandwidth:</span><span class="val">~68.3 GB/s</span></div>
    <div class="item"><span class="label">ECC Error Detection:</span><span class="val">Multi-bit detect, Single-bit fix</span></div>
    <div class="item"><span class="label">Primary System Disk:</span><span class="val">C: Drive (High-Speed SSD)</span></div>
    <div class="item"><span class="label">Storage Capacity:</span><span class="val">475.9 GB Total</span></div>
    <div class="item"><span class="label">LAN Uplink:</span><span class="val">Intel I218-LM Gigabit Ethernet (1 Gbps)</span></div>
  </div>
</div>
</body>
</html>
"""

# ---------------------------------------------------------------------------
# HTTP Request Handler
# ---------------------------------------------------------------------------
class TelemetryHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        # Silence standard HTTP access logging to keep terminal/logs clean
        return

    def do_GET(self):
        global latest_stats
        path = self.path.split('?')[0]

        if path in ('/', '/hud', '/index.html'):
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            self.wfile.write(HUD_HTML.encode('utf-8'))

        elif path == '/hardware':
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            self.wfile.write(HARDWARE_HTML.encode('utf-8'))

        elif path == '/api/stats':
            with stats_lock:
                data = dict(latest_stats)
            self.send_response(200)
            self.send_header('Content-Type', 'application/json')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.send_header('Cache-Control', 'no-cache')
            self.end_headers()
            self.wfile.write(json.dumps(data).encode('utf-8'))

        else:
            self.send_response(404)
            self.end_headers()

def run_telemetry_server(port=5050):
    server = HTTPServer(('0.0.0.0', port), TelemetryHandler)
    server.serve_forever()

if __name__ == '__main__':
    t_worker = threading.Thread(target=telemetry_worker, daemon=True)
    t_worker.start()
    time.sleep(0.5)
    run_telemetry_server(5050)
