import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ALLOWED_MACHINES = new Set(['z440', 'minipc']);
const ALLOWED_WINDOWS = new Set(['15m', '1h', '6h', '24h', '7d']);
const ALLOWED_HORIZONS = new Set(['1h', '6h', '24h']);
const TELEMETRY_COLLECTOR_URL = (process.env.TELEMETRY_COLLECTOR_URL || 'http://127.0.0.1:8085').replace(/\/$/, '');
const TELEMETRY_ADMIN_TOKEN = process.env.TELEMETRY_ADMIN_TOKEN || '';
const FORECAST_RATE_LIMIT_WINDOW_MS = 60_000;
const FORECAST_RATE_LIMIT_MAX = 10;
const forecastRateMap = new Map<string, { count: number; resetAt: number }>();

function buildAllowedQuery(query: Request['query'], allowedKeys: string[]): string {
  const params = new URLSearchParams();
  for (const key of allowedKeys) {
    const val = query[key];
    if (typeof val === 'string' && val.trim().length > 0 && val.length <= 64) {
      params.set(key, val.trim());
    }
  }
  return params.toString();
}

function checkForecastRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = forecastRateMap.get(ip);
  if (!entry || now > entry.resetAt) {
    forecastRateMap.set(ip, { count: 1, resetAt: now + FORECAST_RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= FORECAST_RATE_LIMIT_MAX) {
    return false;
  }
  entry.count += 1;
  return true;
}

function formatUptime(uptimeSec: unknown): string {
  if (typeof uptimeSec !== 'number' || !Number.isFinite(uptimeSec) || uptimeSec < 0) return 'UNAVAILABLE';
  const totalMins = Math.floor(uptimeSec / 60);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  return `${hours}h ${mins}m`;
}

async function fetchCollectorJson(pathname: string, timeoutMs = 2500): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(`${TELEMETRY_COLLECTOR_URL}${pathname}`, {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!resp.ok) {
      throw new Error(`Collector HTTP ${resp.status}`);
    }
    return await resp.json();
  } finally {
    clearTimeout(timer);
  }
}

interface SanitizedMetrics {
  cpuUtil: number;
  cpuTemp: number;
  cpuPower: number;
  gpuLoad: number;
  gpuVramPct: number;
  gpuTemp: number;
  gpuPower: number;
  ramPct: number;
  storagePct: number;
  storageLatMs: number;
  tokensPerSec: number;
  ttftMs: number;
  queryLatMs: number;
  netRxMbps: number;
  activeCriticalCount: number;
}

function clampFinite(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  if (value < min || value > max) return null;
  return Number(value.toFixed(2));
}

function validateMetrics(raw: unknown): SanitizedMetrics | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;

  const cpuUtil = clampFinite(obj.cpuUtil, 0, 100);
  const cpuTemp = clampFinite(obj.cpuTemp, 0, 130);
  const cpuPower = clampFinite(obj.cpuPower, 0, 600);
  const gpuLoad = clampFinite(obj.gpuLoad, 0, 100);
  const gpuVramPct = clampFinite(obj.gpuVramPct, 0, 100);
  const gpuTemp = clampFinite(obj.gpuTemp, 0, 130);
  const gpuPower = clampFinite(obj.gpuPower, 0, 800);
  const ramPct = clampFinite(obj.ramPct, 0, 100);
  const storagePct = clampFinite(obj.storagePct, 0, 100);
  const storageLatMs = clampFinite(obj.storageLatMs, 0, 5000);
  const tokensPerSec = clampFinite(obj.tokensPerSec, 0, 2000);
  const ttftMs = clampFinite(obj.ttftMs, 0, 60000);
  const queryLatMs = clampFinite(obj.queryLatMs, 0, 10000);
  const netRxMbps = clampFinite(obj.netRxMbps, 0, 100000);
  const activeCriticalCount = clampFinite(obj.activeCriticalCount, 0, 100);

  if (
    cpuUtil === null ||
    cpuTemp === null ||
    cpuPower === null ||
    gpuLoad === null ||
    gpuVramPct === null ||
    gpuTemp === null ||
    gpuPower === null ||
    ramPct === null ||
    storagePct === null ||
    storageLatMs === null ||
    tokensPerSec === null ||
    ttftMs === null ||
    queryLatMs === null ||
    netRxMbps === null ||
    activeCriticalCount === null
  ) {
    return null;
  }

  return {
    cpuUtil,
    cpuTemp,
    cpuPower,
    gpuLoad,
    gpuVramPct,
    gpuTemp,
    gpuPower,
    ramPct,
    storagePct,
    storageLatMs,
    tokensPerSec,
    ttftMs,
    queryLatMs,
    netRxMbps,
    activeCriticalCount,
  };
}

function createGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function sumNetwork(netObj: Record<string, any> | undefined): { rx: number | null; tx: number | null } {
  if (!netObj || typeof netObj !== 'object') return { rx: null, tx: null };
  let rx = 0;
  let tx = 0;
  let found = false;
  for (const nic of Object.values(netObj)) {
    if (nic && typeof nic === 'object') {
      if (typeof nic.down_mbps === 'number') {
        rx += nic.down_mbps;
        found = true;
      }
      if (typeof nic.up_mbps === 'number') {
        tx += nic.up_mbps;
        found = true;
      }
    }
  }
  return found ? { rx: +rx.toFixed(2), tx: +tx.toFixed(2) } : { rx: null, tx: null };
}

function transformCollectorStatus(status: any) {
  if (status?.profiles?.z440 && status?.profiles?.minipc) {
    return {
      ...status,
      connected: true,
      collectorUrl: TELEMETRY_COLLECTOR_URL,
    };
  }
  const ws = status?.workstation ?? {};
  const mini = status?.minipc ?? {};
  const nowIso = new Date().toISOString();
  const wsSampleIso =
    typeof ws.timestamp === 'number' ? new Date(ws.timestamp * 1000).toISOString() : nowIso;
  const miniSampleIso =
    typeof mini.timestamp === 'number' ? new Date(mini.timestamp * 1000).toISOString() : nowIso;

  const wsQuality = status?.workstation_stale
    ? 'STALE'
    : status?.workstation_online
    ? 'LIVE'
    : 'UNAVAILABLE';

  const wsNet = sumNetwork(ws.network);
  const miniNet = sumNetwork(mini.network);
  const wsServices = ws.services && typeof ws.services === 'object' ? Object.values(ws.services) : [];
  const wsServicesUp = wsServices.filter(
    (s: any) => s && (s.online === true || s.up === true || s.status === 'UP'),
  ).length;

  const z440Patch = {
    quality: wsQuality,
    sourceId: `minipc-collector@${TELEMETRY_COLLECTOR_URL}`,
    sampledAtIso: wsSampleIso,
    uptime: formatUptime(ws.uptime_sec),
    healthScore: typeof status?.health_score === 'number' ? status.health_score : null,
    cpuUtil: typeof ws.cpu?.usage_pct === 'number' ? ws.cpu.usage_pct : null,
    cpuClock: typeof ws.cpu?.freq_mhz === 'number' ? +(ws.cpu.freq_mhz / 1000).toFixed(2) : null,
    gpuLoad: typeof ws.gpu?.util_pct === 'number' ? ws.gpu.util_pct : null,
    gpuTemp: typeof ws.gpu?.temp_c === 'number' ? ws.gpu.temp_c : null,
    gpuVramUsed:
      typeof ws.gpu?.vram_used_mb === 'number' ? +(ws.gpu.vram_used_mb / 1024).toFixed(2) : null,
    gpuVramTotal:
      typeof ws.gpu?.vram_total_mb === 'number' ? +(ws.gpu.vram_total_mb / 1024).toFixed(2) : null,
    gpuPower: typeof ws.gpu?.power_w === 'number' ? ws.gpu.power_w : null,
    ramPct: typeof ws.memory?.used_pct === 'number' ? ws.memory.used_pct : null,
    ramUsedGb: typeof ws.memory?.used_gb === 'number' ? +ws.memory.used_gb.toFixed(2) : null,
    ramFreeGb: typeof ws.memory?.available_gb === 'number' ? +ws.memory.available_gb.toFixed(2) : null,
    ramTotalGb: typeof ws.memory?.total_gb === 'number' ? +ws.memory.total_gb.toFixed(1) : null,
    storagePct: typeof ws.storage?.c_used_pct === 'number' ? ws.storage.c_used_pct : null,
    storageTotalGb: typeof ws.storage?.c_total_gb === 'number' ? Math.round(ws.storage.c_total_gb) : null,
    storageUsedGb:
      typeof ws.storage?.c_total_gb === 'number' && typeof ws.storage?.c_free_gb === 'number'
        ? Math.round(ws.storage.c_total_gb - ws.storage.c_free_gb)
        : null,
    storageReadMbps: typeof ws.storage?.read_mbps === 'number' ? ws.storage.read_mbps : null,
    storageWriteMbps: typeof ws.storage?.write_mbps === 'number' ? ws.storage.write_mbps : null,
    activeModel: typeof ws.llama?.model === 'string' ? ws.llama.model : 'UNAVAILABLE',
    concurrentReq: typeof ws.llama?.slots_active === 'number' ? ws.llama.slots_active : null,
    tokensPerSec:
      typeof ws.llama?.gen_tok_s === 'number'
        ? ws.llama.gen_tok_s
        : typeof ws.llama?.live_gen_tok_s === 'number'
        ? ws.llama.live_gen_tok_s
        : null,
    promptEvalTps:
      typeof ws.llama?.prompt_tok_s === 'number'
        ? ws.llama.prompt_tok_s
        : typeof ws.llama?.live_prompt_tok_s === 'number'
        ? ws.llama.live_prompt_tok_s
        : null,
    netRxMbps: wsNet.rx,
    netTxMbps: wsNet.tx,
    servicesUp: wsServices.length > 0 ? wsServicesUp : null,
    servicesTotal: wsServices.length > 0 ? wsServices.length : null,
  };

  const miniMemTotal = typeof mini.memory?.total_gb === 'number' ? +mini.memory.total_gb.toFixed(2) : null;
  const miniMemUsed = typeof mini.memory?.used_gb === 'number' ? +mini.memory.used_gb.toFixed(2) : null;
  const miniStorageTotal = typeof mini.storage?.total_gb === 'number' ? +mini.storage.total_gb.toFixed(1) : null;
  const miniStorageFree = typeof mini.storage?.free_gb === 'number' ? +mini.storage.free_gb.toFixed(1) : null;

  const minipcPatch = {
    verifiedInventory: true,
    quality: typeof mini.timestamp === 'number' ? 'LIVE' : 'UNAVAILABLE',
    sourceId: `minipc-collector@${TELEMETRY_COLLECTOR_URL}`,
    sampledAtIso: miniSampleIso,
    healthScore: typeof status?.health_score === 'number' ? status.health_score : null,
    cpuUtil: typeof mini.cpu_pct === 'number' ? mini.cpu_pct : null,
    cpuTemp: typeof mini.cpu_temp_c === 'number' ? mini.cpu_temp_c : null,
    ramPct: typeof mini.memory?.used_pct === 'number' ? mini.memory.used_pct : null,
    ramUsedGb: miniMemUsed,
    ramTotalGb: miniMemTotal,
    ramFreeGb:
      miniMemTotal !== null && miniMemUsed !== null ? +(miniMemTotal - miniMemUsed).toFixed(2) : null,
    storagePct: typeof mini.storage?.used_pct === 'number' ? mini.storage.used_pct : null,
    storageTotalGb: miniStorageTotal,
    storageUsedGb:
      miniStorageTotal !== null && miniStorageFree !== null
        ? +(miniStorageTotal - miniStorageFree).toFixed(1)
        : null,
    netRxMbps: miniNet.rx,
    netTxMbps: miniNet.tx,
    osLabel: 'Debian 13 (Minipc)',
  };

  const rawAlerts = Array.isArray(status?.alerts) ? status.alerts : [];
  const liveIncidents = rawAlerts.map((a: any, idx: number) => ({
    id: String(a.id || a.rule_id || `LIVE-ALERT-${idx + 1}`),
    title: String(a.title || a.rule_id || 'Active Telemetry Alert'),
    severity: a.severity === 'critical' ? 'critical' : a.severity === 'warning' ? 'warning' : 'info',
    status: a.status === 'resolved' || a.state === 'resolved' ? 'resolved' : 'active',
    freshness: a.freshness || 'LIVE',
    sourceId: `minipc-collector@${TELEMETRY_COLLECTOR_URL}`,
    isDemoFixture: false,
    subsystem: String(a.subsystem || 'Telemetry'),
    timestamp: a.timestamp || (typeof a.ts === 'number' ? new Date(a.ts * 1000).toISOString() : nowIso),
    acknowledged: Boolean(a.acknowledged),
    silenced: Boolean(a.silenced),
    metrics: Array.isArray(a.metrics) ? a.metrics : a.details ? [{ label: 'Details', value: String(a.details) }] : [],
    rca: String(a.rca || a.details || 'Reported by Mini PC AlertEngine'),
    notes: Array.isArray(a.notes) ? a.notes : [],
  }));

  return {
    connected: true,
    collectorUrl: TELEMETRY_COLLECTOR_URL,
    mode: status?.mode ?? 'minipc_consolidated',
    pollCadenceSec: status?.poll_cadence_sec ?? null,
    pollLatencyMs: status?.poll_latency_ms ?? null,
    workstationOnline: Boolean(status?.workstation_online),
    workstationStale: Boolean(status?.workstation_stale),
    workstationAgeSec: status?.workstation_age_sec ?? null,
    healthScore: status?.health_score ?? null,
    hardwareHealth: status?.hardware_health ?? null,
    monitoringHealth: status?.monitoring_health ?? null,
    profiles: { z440: z440Patch, minipc: minipcPatch },
    incidents: liveIncidents,
  };
}

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '32kb' }));

  app.get('/api/telemetry', async (_req: Request, res: Response) => {
    try {
      const status = await fetchCollectorJson('/api/status');
      res.json(transformCollectorStatus(status));
    } catch (err: unknown) {
      res.status(503).json({
        connected: false,
        collectorUrl: TELEMETRY_COLLECTOR_URL,
        error: err instanceof Error ? err.message : 'Mini PC collector unreachable',
      });
    }
  });

  app.get('/api/telemetry/stream', async (req: Request, res: Response) => {
    const controller = new AbortController();
    req.on('close', () => controller.abort());

    try {
      const upstream = await fetch(`${TELEMETRY_COLLECTOR_URL}/api/telemetry/stream`, {
        signal: controller.signal,
        headers: { Accept: 'text/event-stream' },
      });

      if (!upstream.ok || !upstream.body) {
        res.status(503).json({ connected: false, error: `Collector stream HTTP ${upstream.status}` });
        return;
      }

      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      res.flushHeaders?.();

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!controller.signal.aborted) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';
        for (const frame of frames) {
          const dataLine = frame
            .split('\n')
            .find((line) => line.startsWith('data:'));
          if (dataLine) {
            try {
              const rawJson = JSON.parse(dataLine.slice(5).trim());
              const transformed = transformCollectorStatus(rawJson);
              res.write(`event: telemetry\ndata: ${JSON.stringify(transformed)}\n\n`);
            } catch {
              // Skip malformed upstream frame
            }
          } else if (frame.startsWith(':')) {
            res.write(`${frame}\n\n`);
          }
        }
      }
      res.end();
    } catch (err: unknown) {
      if (!res.headersSent) {
        res.status(503).json({
          connected: false,
          error: err instanceof Error ? err.message : 'Collector SSE stream unreachable',
        });
      } else {
        res.end();
      }
    }
  });

  app.get('/api/telemetry/history', async (req: Request, res: Response) => {
    try {
      const qs = buildAllowedQuery(req.query, ['range', 'limit', 'hours', 'machine', 'window']);
      const data = await fetchCollectorJson(`/api/history${qs ? `?${qs}` : ''}`);
      res.json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'History unavailable' });
    }
  });

  app.get('/api/telemetry/correlations', async (req: Request, res: Response) => {
    try {
      const qs = buildAllowedQuery(req.query, ['machine', 'window', 'hours']);
      const data = await fetchCollectorJson(`/api/correlations${qs ? `?${qs}` : ''}`);
      res.json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Correlations unavailable' });
    }
  });

  app.get('/api/baselines', async (req: Request, res: Response) => {
    try {
      const qs = buildAllowedQuery(req.query, ['machine', 'window', 'hours']);
      const data = await fetchCollectorJson(`/api/baselines${qs ? `?${qs}` : ''}`);
      res.json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Baselines unavailable' });
    }
  });

  app.get('/api/telemetry/alerts', async (req: Request, res: Response) => {
    try {
      const qs = buildAllowedQuery(req.query, ['status', 'severity']);
      const data = await fetchCollectorJson(`/api/alerts${qs ? `?${qs}` : ''}`);
      res.json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Alerts unavailable' });
    }
  });

  app.get('/api/contracts', async (_req: Request, res: Response) => {
    try {
      const data = await fetchCollectorJson('/api/contracts');
      res.json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Contracts unavailable' });
    }
  });

  app.get('/api/inference/requests', async (req: Request, res: Response) => {
    try {
      const qs = buildAllowedQuery(req.query, ['limit', 'model', 'engine', 'status']);
      const data = await fetchCollectorJson(`/api/inference/requests${qs ? `?${qs}` : ''}`);
      res.json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Inference requests unavailable' });
    }
  });

  app.patch('/api/incidents/:id', async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 128) {
      res.status(400).json({ error: 'Invalid incident ID.' });
      return;
    }
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (TELEMETRY_ADMIN_TOKEN) {
        headers['Authorization'] = `Bearer ${TELEMETRY_ADMIN_TOKEN}`;
      }
      const upstream = await fetch(`${TELEMETRY_COLLECTOR_URL}/api/incidents/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers,
        body: JSON.stringify(req.body ?? {}),
      });
      const data = await upstream.json();
      res.status(upstream.status).json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Collector unreachable' });
    }
  });

  app.post('/api/incidents/silence-all-info', async (req: Request, res: Response) => {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (TELEMETRY_ADMIN_TOKEN) {
        headers['Authorization'] = `Bearer ${TELEMETRY_ADMIN_TOKEN}`;
      }
      const upstream = await fetch(`${TELEMETRY_COLLECTOR_URL}/api/incidents/silence-all-info`, {
        method: 'POST',
        headers,
        body: JSON.stringify(req.body ?? {}),
      });
      const data = await upstream.json();
      res.status(upstream.status).json(data);
    } catch (err: unknown) {
      res.status(503).json({ error: err instanceof Error ? err.message : 'Collector unreachable' });
    }
  });

  app.post('/api/forecast', async (req: Request, res: Response) => {
    const clientIp = req.ip || 'local';
    if (!checkForecastRateLimit(clientIp)) {
      res.status(429).json({ error: 'Forecast rate limit exceeded (max 10 req/min).' });
      return;
    }

    const body = req.body as Record<string, unknown> | undefined;
    if (!body || typeof body !== 'object') {
      res.status(400).json({ error: 'Invalid forecast request payload.' });
      return;
    }

    const machine = typeof body.machine === 'string' && ALLOWED_MACHINES.has(body.machine) ? body.machine : null;
    const timeWindow =
      typeof body.timeWindow === 'string' && ALLOWED_WINDOWS.has(body.timeWindow) ? body.timeWindow : null;
    const horizon = typeof body.horizon === 'string' && ALLOWED_HORIZONS.has(body.horizon) ? body.horizon : null;
    const metrics = validateMetrics(body.metrics);

    if (!machine || !timeWindow || !horizon || !metrics) {
      res.status(400).json({ error: 'Telemetry parameters failed server validation.' });
      return;
    }

    const ai = createGeminiClient();
    if (!ai) {
      res.status(503).json({
        error:
          'Optional Gemini forecasting is not configured (GEMINI_API_KEY missing). Core telemetry UI runs without an API key.',
      });
      return;
    }

    const machineName =
      machine === 'z440'
        ? 'HP Z440 Workstation (Intel Xeon E5-1650 v4 6C/12T + NVIDIA Quadro P400 2GB + 32GB ECC DDR4-2133, Windows 11 Pro)'
        : 'MiniPC Hub (UNVERIFIED HARDWARE)';

    const prompt = [
      `Analyze the live & historical telemetry snapshot for ${machineName} over the recent ${timeWindow} window and forecast potential resource bottlenecks over the next +${horizon}.`,
      `Current telemetry:`,
      `- CPU Utilization: ${metrics.cpuUtil}%, Package Temp: ${metrics.cpuTemp}°C, Power: ${metrics.cpuPower}W`,
      `- GPU Compute Load: ${metrics.gpuLoad}%, VRAM Pressure: ${metrics.gpuVramPct}%, Temp: ${metrics.gpuTemp}°C, Power: ${metrics.gpuPower}W`,
      `- System RAM Utilization: ${metrics.ramPct}%`,
      `- NVMe Storage Used: ${metrics.storagePct}%, Disk Latency: ${metrics.storageLatMs}ms`,
      `- LLM Inference Throughput: ${metrics.tokensPerSec} tok/s, TTFT: ${metrics.ttftMs}ms`,
      `- Vector Retrieval Latency: ${metrics.queryLatMs}ms`,
      `- Network RX: ${metrics.netRxMbps} Mbps`,
      `- Active Critical Alerts: ${metrics.activeCriticalCount}`,
      `Return exactly 3 prioritized bottleneck predictions before they occur, plus an 8-point projected composite saturation trajectory (numbers 0 to 100 representing historical-to-forecasted peak saturation across the +${horizon} horizon) and a concise executive summary.`,
      `For targetTab, only choose from: "cpu-&-gpu", "hardware-&-thermal", "storage-&-disk", "ai-inference", "runtime-&-api", "agents-&-workflows", "memory-b0-b5", "network-&-os".`,
    ].join('\n');

    try {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction:
            'You are a senior NOC capacity planning and telemetry forecasting engine. Output strictly calibrated, concise hardware/AI-runtime bottleneck forecasts grounded in the supplied metrics. Keep all strings brief, concrete, and operational.',
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: {
                type: Type.STRING,
                description: 'Concise 1-2 sentence operational forecast summary.',
              },
              overallRisk: {
                type: Type.STRING,
                description: 'One of CRITICAL, ELEVATED, or WATCH.',
              },
              primaryCrossoverEta: {
                type: Type.STRING,
                description: 'Short ETA string until earliest critical threshold breach, e.g. "~38m" or "~2.4h" or "No breach".',
              },
              projectedTrajectory: {
                type: Type.ARRAY,
                description: '8 numeric values (0-100) showing projected composite saturation curve across the forecast horizon.',
                items: { type: Type.NUMBER },
              },
              bottlenecks: {
                type: Type.ARRAY,
                description: 'Exactly 3 ranked upcoming resource bottleneck predictions.',
                items: {
                  type: Type.OBJECT,
                  properties: {
                    subsystem: { type: Type.STRING },
                    severity: { type: Type.STRING, description: 'CRITICAL, ELEVATED, or WATCH' },
                    confidencePct: { type: Type.INTEGER },
                    eta: { type: Type.STRING },
                    currentValue: { type: Type.STRING },
                    projectedPeak: { type: Type.STRING },
                    trendReason: { type: Type.STRING },
                    mitigation: { type: Type.STRING },
                    targetTab: { type: Type.STRING },
                  },
                },
              },
            },
          },
        },
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        res.status(502).json({ error: 'Forecast model returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(rawText) as Record<string, unknown>;
      const validRisk =
        parsed.overallRisk === 'CRITICAL' || parsed.overallRisk === 'ELEVATED' || parsed.overallRisk === 'WATCH'
          ? parsed.overallRisk
          : 'WATCH';
      const validTrajectory = Array.isArray(parsed.projectedTrajectory)
        ? parsed.projectedTrajectory.filter((v): v is number => typeof v === 'number' && Number.isFinite(v)).slice(0, 8)
        : [];
      const validBottlenecks = Array.isArray(parsed.bottlenecks) ? parsed.bottlenecks.slice(0, 3) : [];

      res.json({
        generatedAt: new Date().toISOString(),
        model: 'gemini-4-hydrogen',
        horizon,
        machine,
        summary: typeof parsed.summary === 'string' ? parsed.summary : 'Forecast generated.',
        overallRisk: validRisk,
        primaryCrossoverEta:
          typeof parsed.primaryCrossoverEta === 'string' ? parsed.primaryCrossoverEta : 'Unknown',
        projectedTrajectory: validTrajectory,
        bottlenecks: validBottlenecks,
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Upstream forecast service error.';
      const status =
        message.includes('429') || message.includes('RESOURCE_EXHAUSTED')
          ? 429
          : message.includes('403') || message.includes('PERMISSION_DENIED') || message.includes('API_KEY_INVALID')
          ? 403
          : 502;
      res.status(status).json({
        error:
          status === 403
            ? 'Gemini API authentication failed. Please verify your API key in Settings > Secrets.'
            : status === 429
            ? 'Forecast rate limit reached. Retry in a moment or check quota in Settings > Secrets.'
            : 'Unable to generate AI forecast right now. Please retry.',
      });
    }
  });

  app.get('/favicon.ico', (_req: Request, res: Response) => {
    res.status(204).end();
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(port, '0.0.0.0', () => {
    console.log(`Z440 Unified Telemetry Command Centre listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
