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

async function startServer() {
  const app = express();
  const port = Number(process.env.PORT) || 3000;

  app.use(express.json({ limit: '32kb' }));

  app.post('/api/forecast', async (req: Request, res: Response) => {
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

      const parsed = JSON.parse(rawText);
      res.json({
        generatedAt: new Date().toISOString(),
        model: 'gemini-4-hydrogen',
        horizon,
        machine,
        ...parsed,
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
