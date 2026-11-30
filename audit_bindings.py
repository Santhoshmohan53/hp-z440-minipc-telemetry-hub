import re
import json
import urllib.request

url = 'http://127.0.0.1:8110/api/status'
try:
    with urllib.request.urlopen(url) as resp:
        live_status = json.loads(resp.read().decode('utf-8'))
except Exception as e:
    live_status = {}

snap = live_status.get('snapshot', {})

print("=== SERVICES IN SNAPSHOT ===")
ports = snap.get('services', {}).get('ports', [])
for i, p in enumerate(ports):
    print(f"  Port {i}: {p['name']} ({p['host']}:{p['port']}) -> up={p.get('up')}, latency_ms={p.get('latency_ms')}")

print("\n=== AI TELEMETRY IN SNAPSHOT ===")
ai = snap.get('ai', {})
print(f"  ai.chat.up: {ai.get('chat', {}).get('up')}")
print(f"  ai.chat.gen_tps: {ai.get('chat', {}).get('gen_tps')}")
print(f"  ai.chat.prompt_tps: {ai.get('chat', {}).get('prompt_tps')}")
print(f"  ai.chat.tpot_ms: {ai.get('chat', {}).get('tpot_ms')}")
print(f"  ai.chat.kv_cache_ratio: {ai.get('chat', {}).get('kv_cache_ratio')}")
print(f"  ai.embed.up: {ai.get('embed', {}).get('up')}")
print(f"  ai.embed.embed_tps: {ai.get('embed', {}).get('embed_tps')}")
print(f"  ai.whisper.up: {ai.get('whisper', {}).get('up')}")
print(f"  ai.ollama.up: {ai.get('ollama', {}).get('up')}, status: {ai.get('ollama', {}).get('status')}")
print(f"  ai.bottleneck: {ai.get('bottleneck')}")

print("\n=== NETWORK & STORAGE IN SNAPSHOT ===")
net = snap.get('network', {})
print(f"  minipc: up={net.get('minipc', {}).get('up')}, latency={net.get('minipc', {}).get('latency_ms')} ms, loss={net.get('minipc', {}).get('loss_pct')}%")
print(f"  smb_shares: {net.get('smb_shares')}")
print(f"  smb_z_up: {net.get('smb_z_up')}")
sto = snap.get('storage', {})
print(f"  storage read_mbs: {sto.get('total_read_mbs')}, write_mbs: {sto.get('total_write_mbs')}")

print("\n=== CPU & MEMORY IN SNAPSHOT ===")
cpu = snap.get('cpu', {})
print(f"  cpu total_pct: {cpu.get('total_pct')}, temp_max_c: {cpu.get('temp_max_c')}, freq: {cpu.get('freq_current_mhz')}, eff: {cpu.get('effective_clock_mhz')}")
print(f"  cpu fans: cpu0={cpu.get('cpu_fan_rpm')}, rear={cpu.get('rear_fan_rpm')}, front={cpu.get('front_fan_rpm')}")
print(f"  cpu per_logical: {cpu.get('per_logical_pct')}")
print(f"  cpu per_phys: {cpu.get('per_physical_pct')}")
mem = snap.get('memory', {})
print(f"  memory used_gb: {mem.get('used_gb')}, avail_gb: {mem.get('available_gb')}, total: {mem.get('total_gb')}")
print(f"  commit_gb: {mem.get('commit_gb')}, limit_gb: {mem.get('commit_limit_gb')}, pct: {mem.get('commit_pct')}")
print(f"  pages/sec: {mem.get('pages_per_sec')}, faults/sec: {mem.get('page_faults_per_sec')}, comp: {mem.get('compression_mb')}")

print("\n=== GPU IN SNAPSHOT ===")
gpu = snap.get('gpu', {})
print(f"  gpu: util={gpu.get('util_pct')}%, temp={gpu.get('temp_c')}°C, vram_used={gpu.get('vram_used_mib')}/{gpu.get('vram_total_mib')}")
print(f"  gpu clk: gfx={gpu.get('clock_graphics_mhz')}, mem={gpu.get('clock_mem_mhz')}, fan={gpu.get('fan_pct')}%, spin={gpu.get('fan_rpm')}")
print(f"  pcie tx/rx: tx={gpu.get('pcie_throughput_tx_kbs')} KB/s, rx={gpu.get('pcie_throughput_rx_kbs')} KB/s")
