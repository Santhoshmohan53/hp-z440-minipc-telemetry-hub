import React, { useState } from 'react';
import { AiForecastPanel } from '../components/AiForecastPanel';
import { ApiContractDrawer } from '../components/ApiContractDrawer';
import {
  CircularGauge,
  CockpitPanel,
  CompactTimeline,
  HeatmapCellItem,
  HoverDetailPanel,
  MicroKpiCard,
  MiniHeatmap,
  SegmentedStatusBar,
  TimelineNode,
} from '../components/cockpit/CockpitPrimitives';
import {
  computeMetricTrend,
  formatSignedDelta,
  formatSignedPct,
  getTrendPalette,
} from '../components/MetricTrend';
import { TopologyThermalHero } from '../components/TopologyThermalHero';
import type { LiveBaselinesPayload, LiveCorrelationPair } from '../App';
import { MACHINE_PROFILES, TIME_WINDOW_MULTIPLIER } from '../data/telemetryData';
import { IncidentItem, MachineId, NavSectionId, TimeWindow } from '../types/telemetry';

interface MasterCommandCentreViewProps {
  machine: MachineId;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
  liveConnected?: boolean;
  liveCorrelations?: LiveCorrelationPair[];
  liveBaselines?: LiveBaselinesPayload | null;
  activeCriticalCount: number;
  incidents: IncidentItem[];
  onNavigate: (id: NavSectionId) => void;
}

// 6 physical cores (C0–C5) / 12 logical processors on Intel Xeon E5-1650 v4
const BASE_CORES = [48, 39, 44, 36, 52, 34];

const ANOMALY_TIMELINE_SLOTS = [
  { id: 't00', label: '00h', sigma: 0.4, event: 'Baseline nominal' },
  { id: 't01', label: '01h', sigma: 0.5, event: 'Baseline nominal' },
  { id: 't02', label: '02h', sigma: 0.9, event: 'Nightly snapshot' },
  { id: 't03', label: '03h', sigma: 1.4, event: 'Vector compaction' },
  { id: 't04', label: '04h', sigma: 0.6, event: 'Baseline nominal' },
  { id: 't05', label: '05h', sigma: 0.5, event: 'Baseline nominal' },
  { id: 't06', label: '06h', sigma: 1.1, event: 'Warmup batch' },
  { id: 't07', label: '07h', sigma: 1.3, event: 'API traffic rise' },
  { id: 't08', label: '08h', sigma: 1.7, event: 'Model load spike' },
  { id: 't09', label: '09h', sigma: 2.1, event: 'VRAM pressure' },
  { id: 't10', label: '10h', sigma: 1.6, event: 'Balanced inference' },
  { id: 't11', label: '11h', sigma: 2.4, event: 'KV cache peak' },
  { id: 't12', label: '12h', sigma: 1.9, event: 'Agent DAG burst' },
  { id: 't13', label: '13h', sigma: 2.6, event: 'NVMe temp drift' },
  { id: 't14', label: '14h', sigma: 2.2, event: 'Embeddings lag' },
  { id: 't15', label: 'NOW', sigma: 2.9, event: 'Active NVMe/VRAM drift' },
];

export const MasterCommandCentreView: React.FC<MasterCommandCentreViewProps> = ({
  machine,
  timeWindow,
  liveTick,
  isLiveStream,
  liveConnected = false,
  liveCorrelations = [],
  liveBaselines = null,
  activeCriticalCount,
  incidents,
  onNavigate,
}) => {
  const [apiDrawerOpen, setApiDrawerOpen] = useState(false);
  const [forecastModalOpen, setForecastModalOpen] = useState(false);

  const profile = MACHINE_PROFILES[machine];
  const isVerified = profile.verifiedInventory;
  const mult = liveConnected ? 1 : TIME_WINDOW_MULTIPLIER[timeWindow];
  const jitter = !liveConnected && isLiveStream && isVerified ? ((liveTick % 5) - 2) * 0.4 : 0;
  const machineSeedOffset = machine === 'z440' ? 0 : 17;

  // Live telemetry values (exact collector values when liveConnected; 0/null when unavailable)
  const cpuUtil = isVerified && profile.cpuUtil !== null ? +(profile.cpuUtil * mult + jitter).toFixed(1) : 0;
  const cpuTemp = isVerified && profile.cpuTemp !== null ? Math.round(profile.cpuTemp * (liveConnected ? 1 : 0.94 + mult * 0.06) + jitter * 0.6) : null;
  const cpuPower = isVerified && profile.cpuPower !== null ? Math.round(profile.cpuPower * mult + jitter * 1.8) : null;
  const cpuClock = isVerified && profile.cpuClock !== null ? +(profile.cpuClock * (liveConnected ? 1 : 0.98 + mult * 0.02)).toFixed(2) : 0;

  const gpuLoad = isVerified && profile.gpuLoad !== null ? Math.round(profile.gpuLoad * mult + jitter * 1.5) : 0;
  const gpuTemp = isVerified && profile.gpuTemp !== null ? Math.round(profile.gpuTemp * (liveConnected ? 1 : 0.95 + mult * 0.05) + jitter * 0.5) : null;
  const gpuPower = isVerified && profile.gpuPower !== null ? Math.round(profile.gpuPower * mult + jitter * 2.0) : null;
  const vramPct =
    isVerified && profile.gpuVramUsed !== null && profile.gpuVramTotal
      ? Math.round((profile.gpuVramUsed / profile.gpuVramTotal) * 100)
      : 0;

  const ramPct = isVerified && profile.ramPct !== null ? +(profile.ramPct * (liveConnected ? 1 : 0.96 + mult * 0.04) + jitter * 0.25).toFixed(1) : 0;
  const storageRead = isVerified && profile.storageReadMbps !== null ? +(profile.storageReadMbps * mult + jitter).toFixed(2) : 0;
  const storageWrite = isVerified && profile.storageWriteMbps !== null ? +(profile.storageWriteMbps * mult + jitter).toFixed(2) : 0;
  const storageLat = isVerified && profile.storageLatMs !== null ? +(profile.storageLatMs * (liveConnected ? 1 : 2 - mult)).toFixed(2) : 0;

  const tokensPerSec = isVerified && profile.tokensPerSec !== null ? +(profile.tokensPerSec * mult).toFixed(1) : 0;
  const promptEval = isVerified && profile.promptEvalTps !== null ? Math.round(profile.promptEvalTps * mult) : 0;
  const ttftMs = isVerified && profile.ttftMs !== null ? Math.round(profile.ttftMs * (liveConnected ? 1 : 2 - mult)) : 0;
  const e2eLatencyS = isVerified && profile.e2eLatencyS !== null ? +(profile.e2eLatencyS * (liveConnected ? 1 : 2 - mult)).toFixed(2) : 0;
  const kvCachePct = 0;

  const apiRps = 0;
  const apiP95Ms = 0;
  const apiErrPct = 0;
  const activeStreams = 0;

  const activeWorkloads = 0;
  const queueDepth = 0;
  const completionPct = 0;

  const queryLatMs = 0;
  const recallAt10 = 0;

  const netRx = isVerified && profile.netRxMbps !== null ? +(profile.netRxMbps * mult).toFixed(2) : 0;
  const netTx = isVerified && profile.netTxMbps !== null ? +(profile.netTxMbps * mult).toFixed(2) : 0;
  const pagefilePct = isVerified ? 14 : 0;

  // Window-over-window trends & sparklines
  const cpuUtilTrend = computeMetricTrend({ current: cpuUtil, timeWindow, liveTick, isLiveStream, seed: 2 + machineSeedOffset, baseBias: 0.028, volatility: 0.075 });
  const cpuTempTrend = computeMetricTrend({ current: cpuTemp ?? 0, timeWindow, liveTick, isLiveStream, seed: 4 + machineSeedOffset, baseBias: 0.018, volatility: 0.04 });
  const cpuPowerTrend = computeMetricTrend({ current: cpuPower ?? 0, timeWindow, liveTick, isLiveStream, seed: 6 + machineSeedOffset, baseBias: 0.032, volatility: 0.06 });
  const cpuClockTrend = computeMetricTrend({ current: cpuClock, timeWindow, liveTick, isLiveStream, seed: 3 + machineSeedOffset, baseBias: 0.002, volatility: 0.015, flatThresholdPct: 0.8 });

  const gpuTempTrend = computeMetricTrend({ current: gpuTemp ?? 0, timeWindow, liveTick, isLiveStream, seed: 10 + machineSeedOffset, baseBias: 0.02, volatility: 0.035 });
  const gpuPowerTrend = computeMetricTrend({ current: gpuPower ?? 0, timeWindow, liveTick, isLiveStream, seed: 12 + machineSeedOffset, baseBias: 0.04, volatility: 0.065 });

  const storageIoTrend = computeMetricTrend({ current: storageRead + storageWrite, timeWindow, liveTick, isLiveStream, seed: 16 + machineSeedOffset, baseBias: 0.055, volatility: 0.11 });
  const storageLatTrend = computeMetricTrend({ current: storageLat, timeWindow, liveTick, isLiveStream, seed: 7 + machineSeedOffset, baseBias: -0.065, volatility: 0.09 });

  const tokensTrend = computeMetricTrend({ current: tokensPerSec, timeWindow, liveTick, isLiveStream, seed: 18 + machineSeedOffset, baseBias: 0.045, volatility: 0.07 });
  const promptEvalTrend = computeMetricTrend({ current: promptEval, timeWindow, liveTick, isLiveStream, seed: 20 + machineSeedOffset, baseBias: 0.03, volatility: 0.06 });
  const ttftTrend = computeMetricTrend({ current: ttftMs, timeWindow, liveTick, isLiveStream, seed: 9 + machineSeedOffset, baseBias: -0.052, volatility: 0.08 });
  const e2eTrend = computeMetricTrend({ current: e2eLatencyS, timeWindow, liveTick, isLiveStream, seed: 11 + machineSeedOffset, baseBias: -0.038, volatility: 0.07 });

  const apiRpsTrend = computeMetricTrend({ current: apiRps, timeWindow, liveTick, isLiveStream, seed: 34 + machineSeedOffset, baseBias: 0.042, volatility: 0.08 });
  const apiP95Trend = computeMetricTrend({ current: apiP95Ms, timeWindow, liveTick, isLiveStream, seed: 36 + machineSeedOffset, baseBias: -0.04, volatility: 0.07 });
  const apiErrTrend = computeMetricTrend({ current: apiErrPct, timeWindow, liveTick, isLiveStream, seed: 38 + machineSeedOffset, baseBias: -0.08, volatility: 0.14 });

  const queryLatTrend = computeMetricTrend({ current: queryLatMs, timeWindow, liveTick, isLiveStream, seed: 26 + machineSeedOffset, baseBias: -0.048, volatility: 0.09 });
  const recallTrend = computeMetricTrend({ current: recallAt10, timeWindow, liveTick, isLiveStream, seed: 28 + machineSeedOffset, baseBias: 0.014, volatility: 0.025, flatThresholdPct: 0.6 });

  const netRxTrend = computeMetricTrend({ current: netRx, timeWindow, liveTick, isLiveStream, seed: 30 + machineSeedOffset, baseBias: 0.052, volatility: 0.12 });
  const netTxTrend = computeMetricTrend({ current: netTx, timeWindow, liveTick, isLiveStream, seed: 32 + machineSeedOffset, baseBias: 0.03, volatility: 0.09 });

  // Category 03: 6-Core Heatmap C0..C5 (6C/12T Xeon E5-1650 v4; UNAVAILABLE on unverified host)
  const coreHeatmapCells: HeatmapCellItem[] = isVerified
    ? BASE_CORES.map((base, idx) => {
        const val = liveConnected ? Math.round(cpuUtil) : Math.min(99, Math.max(8, Math.round(base * mult + ((liveTick + idx) % 3 - 1) * 2)));
        const coreClk = +(cpuClock - (idx % 3) * 0.05).toFixed(2);
        const coreTmp = cpuTemp !== null ? Math.round(cpuTemp - 4 + (val / 100) * 9) : null;
        const status: HeatmapCellItem['status'] = val >= 88 ? 'crit' : val >= 74 ? 'warn' : 'ok';
        return {
          id: `core-c${idx}`,
          label: `C${idx}`,
          valueText: `${val}%`,
          intensity: val,
          status,
          tooltipRows: [
            { label: 'Host CPU Avg', value: `${val}%`, tone: val >= 88 ? 'error' : 'primary' },
            { label: 'Clock Freq', value: `${coreClk} GHz`, tone: 'muted' },
            { label: 'Die Thermal', value: coreTmp !== null ? `${coreTmp}°C` : 'N/A', tone: coreTmp !== null && coreTmp >= 75 ? 'error' : 'tertiary' },
            { label: 'SMT Threads', value: `T${idx * 2} / T${idx * 2 + 1}`, tone: 'muted' },
          ],
        };
      })
    : [
        {
          id: 'core-unavail',
          label: 'CORES',
          valueText: 'UNAVAIL',
          intensity: 0,
          status: 'ok',
          tooltipRows: [{ label: 'Status', value: 'UNAVAILABLE (UNVERIFIED)', tone: 'muted' }],
        },
      ];

  // Category 05: ECC DIMM Slot Heatmap B0..B3 (32GB = 4 x 8GB ECC DDR4-2133)
  const eccSlotCells: HeatmapCellItem[] = isVerified
    ? [
        { id: 'dimm-b0', label: 'B0', valueText: '8G', intensity: Math.round(ramPct), status: 'ok', tooltipRows: [{ label: 'Spec', value: 'DDR4-2133 ECC', tone: 'primary' }, { label: 'Used', value: `${ramPct}%`, tone: 'muted' }] },
        { id: 'dimm-b1', label: 'B1', valueText: '8G', intensity: Math.round(ramPct), status: 'ok', tooltipRows: [{ label: 'Spec', value: 'DDR4-2133 ECC', tone: 'primary' }, { label: 'Used', value: `${ramPct}%`, tone: 'muted' }] },
        { id: 'dimm-b2', label: 'B2', valueText: '8G', intensity: Math.round(ramPct), status: 'ok', tooltipRows: [{ label: 'Spec', value: 'DDR4-2133 ECC', tone: 'primary' }, { label: 'Used', value: `${ramPct}%`, tone: 'muted' }] },
        { id: 'dimm-b3', label: 'B3', valueText: '8G', intensity: Math.round(ramPct), status: 'ok', tooltipRows: [{ label: 'Spec', value: 'DDR4-2133 ECC', tone: 'primary' }, { label: 'Used', value: `${ramPct}%`, tone: 'muted' }] },
      ]
    : [
        { id: 'dimm-unavail', label: 'RAM', valueText: 'UNAVAIL', intensity: 0, status: 'ok', tooltipRows: [{ label: 'Status', value: 'UNAVAILABLE (UNVERIFIED)', tone: 'muted' }] },
      ];

  // Category 06: Storage Heatmap
  const driveCells: HeatmapCellItem[] = isVerified
    ? machine === 'z440'
      ? [
          {
            id: 'disk-os',
            label: 'C: 512G',
            valueText: `${profile.storagePct ?? 0}%`,
            intensity: profile.storagePct ?? 0,
            status: (profile.storagePct ?? 0) >= 85 ? 'warn' : 'ok',
            tooltipRows: [
              { label: 'Model', value: 'SanDisk 512GB OS', tone: 'muted' },
              { label: 'Used', value: `${profile.storageUsedGb ?? 0}/${profile.storageTotalGb ?? 0} GB`, tone: 'primary' },
              { label: 'Role', value: 'Windows 11 Pro OS', tone: 'muted' },
            ],
          },
          {
            id: 'disk-backup',
            label: 'D: 128G',
            valueText: 'BKUP',
            intensity: 20,
            status: 'ok',
            tooltipRows: [
              { label: 'Model', value: 'Kingston 128GB Backup', tone: 'muted' },
              { label: 'Role', value: 'Backup Volume', tone: 'muted' },
            ],
          },
        ]
      : [
          {
            id: 'disk-minipc',
            label: 'ROOT',
            valueText: `${profile.storagePct ?? 0}%`,
            intensity: profile.storagePct ?? 0,
            status: (profile.storagePct ?? 0) >= 85 ? 'warn' : 'ok',
            tooltipRows: [
              { label: 'Used', value: `${profile.storageUsedGb ?? 0}/${profile.storageTotalGb ?? 0} GB`, tone: 'primary' },
              { label: 'OS', value: 'Debian 13', tone: 'muted' },
            ],
          },
        ]
    : [
        {
          id: 'disk-unavail',
          label: 'DISK',
          valueText: 'UNAVAIL',
          intensity: 0,
          status: 'ok',
          tooltipRows: [{ label: 'Status', value: 'UNAVAILABLE (UNVERIFIED)', tone: 'muted' }],
        },
      ];

  // Category 07: AI Runtime Matrix (LIVE TELEMETRYs)
  const aiRuntimes = isVerified
    ? [
        { name: 'LLAMA.CPP', model: 'minicpm-v4.6', tps: `${tokensPerSec} t/s`, queue: `${profile.concurrentReq} req`, quant: 'AVX2 4T', state: 'ACTIVE' as const },
        { name: 'INFER-API', model: ':8099 lifecycle', tps: `${promptEval} t/s`, queue: '1 req', quant: 'CPU', state: 'ACTIVE' as const },
        { name: 'EMBED', model: 'nomic-embed', tps: '0 t/s', queue: '0 req', quant: 'STOPPED', state: 'IDLE' as const },
      ]
    : [{ name: 'UNAVAIL', model: 'UNVERIFIED HOST', tps: 'UNAVAIL', queue: '—', quant: '—', state: 'IDLE' as const }];

  // Category 08: API Gateway Routes
  const apiRoutes = [
    { path: '/v1/chat/completions', rps: Math.round(apiRps * 0.44), p95: `${(apiP95Ms * 1.2).toFixed(1)}ms`, code: '200', status: 'ok' as const },
    { path: '/v1/telemetry/stream', rps: Math.round(apiRps * 0.31), p95: '6.4ms', code: 'WS', status: 'ok' as const },
    { path: '/v1/embeddings', rps: Math.round(apiRps * 0.16), p95: `${(apiP95Ms * 2.1).toFixed(1)}ms`, code: 'DEG', status: 'warn' as const },
    { path: '/v1/vector/upsert', rps: Math.round(apiRps * 0.09), p95: '14.8ms', code: '200', status: 'ok' as const },
  ];

  // Category 09: 5-stage Agent Workflow DAG
  const dagNodes: TimelineNode[] = [
    { id: 'dag-ingest', label: 'INGEST', metric: '4ms', state: 'ok', detailRows: [{ label: 'Throughput', value: '142 msg/s', tone: 'primary' }, { label: 'Drops', value: '0', tone: 'muted' }] },
    { id: 'dag-embed', label: 'EMBED', metric: '18ms', state: 'warn', detailRows: [{ label: 'Batch Fill', value: '142 / 256', tone: 'tertiary' }, { label: 'Model', value: 'bge-m3', tone: 'muted' }] },
    { id: 'dag-retrieve', label: 'RETR', metric: `${queryLatMs}ms`, state: 'ok', detailRows: [{ label: 'Recall@10', value: `${recallAt10}`, tone: 'primary' }, { label: 'Index', value: 'HNSW B0-B4', tone: 'muted' }] },
    { id: 'dag-reason', label: 'REASN', metric: '612ms', state: 'ok', detailRows: [{ label: 'Decode', value: `${tokensPerSec} tok/s`, tone: 'primary' }, { label: 'Active', value: `${activeWorkloads} chains`, tone: 'muted' }] },
    { id: 'dag-emit', label: 'EMIT', metric: '2ms', state: 'ok', detailRows: [{ label: 'Completion', value: `${completionPct}%`, tone: 'primary' }, { label: 'Retries', value: '1 / 15m', tone: 'muted' }] },
  ];

  // Category 10: Memory Retrieval Tiers B0..B5
  const memoryTierCells: HeatmapCellItem[] = [
    { id: 'mem-b0', label: 'B0', valueText: '99.4%', intensity: 85, status: 'ok', tooltipRows: [{ label: 'Tier', value: 'L0 Hot Context', tone: 'primary' }, { label: 'Latency', value: '0.8ms', tone: 'muted' }, { label: 'Vectors', value: '42K', tone: 'muted' }] },
    { id: 'mem-b1', label: 'B1', valueText: '97.8%', intensity: 76, status: 'ok', tooltipRows: [{ label: 'Tier', value: 'L1 Session KV', tone: 'primary' }, { label: 'Latency', value: '2.1ms', tone: 'muted' }, { label: 'Vectors', value: '184K', tone: 'muted' }] },
    { id: 'mem-b2', label: 'B2', valueText: '95.2%', intensity: 68, status: 'ok', tooltipRows: [{ label: 'Tier', value: 'L2 Episodic', tone: 'primary' }, { label: 'Latency', value: '6.4ms', tone: 'muted' }, { label: 'Vectors', value: '412K', tone: 'muted' }] },
    { id: 'mem-b3', label: 'B3', valueText: '93.1%', intensity: 58, status: 'ok', tooltipRows: [{ label: 'Tier', value: 'L3 Semantic', tone: 'primary' }, { label: 'Latency', value: '11.2ms', tone: 'muted' }, { label: 'Vectors', value: '790K', tone: 'muted' }] },
    { id: 'mem-b4', label: 'B4', valueText: '90.4%', intensity: 48, status: 'warn', tooltipRows: [{ label: 'Tier', value: 'L4 Archive', tone: 'tertiary' }, { label: 'Latency', value: '21.8ms', tone: 'tertiary' }, { label: 'Vectors', value: '620K', tone: 'muted' }] },
    { id: 'mem-b5', label: 'B5', valueText: 'STALE', intensity: 95, status: 'crit', tooltipRows: [{ label: 'Tier', value: 'L5 Cold Sync', tone: 'error' }, { label: 'Drift', value: '18m behind', tone: 'error' }, { label: 'Vectors', value: '362K', tone: 'muted' }] },
  ];

  // Category 13: Services & Containers (LIVE TELEMETRYs)
  const servicesList = isVerified
    ? [
        { name: 'llama-server', kind: 'AI', cpu: '24.2%', mem: '1.8G', state: 'UP' as const },
        { name: 'z440-monitor', kind: 'SVC', cpu: '1.4%', mem: '0.2G', state: 'UP' as const },
        { name: 'lan-gateway', kind: 'SVC', cpu: '0.8%', mem: '0.1G', state: 'UP' as const },
        { name: 'infer-api', kind: 'API', cpu: '1.1%', mem: '0.3G', state: 'UP' as const },
      ]
    : [{ name: 'UNAVAILABLE', kind: '—', cpu: '—', mem: '—', state: 'DEG' as const }];

  // Category 14: 7D Sigma Drift Baselines (LIVE TELEMETRYs)
  const sigmaDrifts =
    liveConnected && liveBaselines && liveBaselines.metrics.length > 0
      ? liveBaselines.metrics.map((m) => {
          const z = Number.isFinite(m.z_score) ? m.z_score : 0;
          const pct = Math.min(100, Math.max(8, Math.round((Math.abs(z) / 3.0) * 100)));
          return {
            label: m.label,
            sigma: `${z >= 0 ? '+' : ''}${z.toFixed(1)}σ`,
            pct,
            tone: 'auto' as const,
          };
        })
      : [
          { label: 'CPU', sigma: liveConnected ? 'WARMUP' : 'UNAVAIL', pct: 0, tone: 'auto' as const },
          { label: 'RAM', sigma: liveConnected ? 'WARMUP' : 'UNAVAIL', pct: 0, tone: 'auto' as const },
          { label: 'GPU', sigma: liveConnected ? 'WARMUP' : 'UNAVAIL', pct: 0, tone: 'auto' as const },
          { label: 'TEMP', sigma: liveConnected ? 'WARMUP' : 'UNAVAIL', pct: 0, tone: 'auto' as const },
        ];

  // Category 15: Live Correlation Pearson r Matrix (from /api/telemetry/correlations)
  const correlationCells: HeatmapCellItem[] =
    liveConnected && liveCorrelations.length > 0
      ? liveCorrelations.slice(0, 4).map((pair, idx) => {
          const absR = Math.abs(pair.r);
          return {
            id: `corr-live-${idx}`,
            label: `${pair.x_label.replace(/WS |Mini /g, '')}↔${pair.y_label.replace(/WS |Mini /g, '')}`.slice(0, 11),
            valueText: `${pair.r >= 0 ? '+' : ''}${pair.r.toFixed(2)}`,
            intensity: Math.round(absR * 100),
            status: absR >= 0.7 ? 'warn' : 'ok',
            tooltipRows: [
              { label: 'Pearson r', value: `${pair.r >= 0 ? '+' : ''}${pair.r.toFixed(3)} (${pair.strength})`, tone: absR >= 0.7 ? 'tertiary' : 'primary' },
              { label: 'Samples', value: `n=${pair.n}${pair.p_value !== undefined ? ` · p=${pair.p_value}` : ''}`, tone: 'muted' },
              { label: 'Scope', value: pair.cross_host ? 'Cross-host live' : 'Single-host live', tone: 'primary' },
            ],
          };
        })
      : [
          {
            id: 'corr-unavail',
            label: 'CORR',
            valueText: liveConnected ? 'WAIT' : 'OFFLINE',
            intensity: 0,
            status: 'ok',
            tooltipRows: [{ label: 'Status', value: liveConnected ? 'Awaiting samples' : 'Collector offline', tone: 'muted' }],
          },
        ];

  const prioritizedIncidents = [...incidents]
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      const sevRank = { critical: 0, warning: 1, info: 2 };
      return sevRank[a.severity] - sevRank[b.severity];
    })
    .slice(0, 3);

  return (
    <div className="w-full max-w-[1920px] mx-auto flex flex-col gap-2 pb-2">
      {/* Unboxed Micro Provenance & Context Strip (~24px) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono-data text-[10px] text-on-surface-variant">
          <span className={`inline-flex items-center gap-1.5 font-bold uppercase ${liveConnected ? 'text-secondary' : 'text-on-surface-variant'}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${liveConnected ? 'bg-secondary' : 'bg-on-surface-variant'}`} />
            {liveConnected ? 'LIVE · MINIPC COLLECTOR' : 'OFFLINE · COLLECTOR UNREACHABLE'}
          </span>
          <span className="text-outline-variant" aria-hidden="true">·</span>
          <span className="uppercase">15 MONITORING CATEGORIES</span>
          <span className="text-outline-variant hidden sm:inline" aria-hidden="true">·</span>
          <span className="hidden sm:inline uppercase">
            {isVerified ? `${profile.cpuTopology} · ${profile.ramTotalGb}GB · ${profile.gpuModel}` : 'INVENTORY UNVERIFIED'}
          </span>
          <span className="text-outline-variant hidden md:inline" aria-hidden="true">·</span>
          <span className="hidden md:inline text-primary">
            WINDOW {timeWindow.toUpperCase()}
          </span>
          <span className="text-outline-variant hidden xl:inline" aria-hidden="true">·</span>
          <span className="hidden xl:inline text-on-surface-variant/80">
            ADAPTER: {liveConnected ? 'MINIPC_CONSOLIDATED' : 'OFFLINE'}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setApiDrawerOpen(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-container-high hover:bg-primary-container hover:text-on-primary-container text-primary font-badge-caps text-[10px] uppercase transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[13px]">api</span>
            <span>API Contracts</span>
          </button>
          <button
            type="button"
            onClick={() => setForecastModalOpen(true)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-surface-container-high hover:bg-tertiary-container hover:text-on-tertiary-container text-tertiary-container font-badge-caps text-[10px] uppercase transition-colors cursor-pointer"
          >
            <span className="material-symbols-outlined text-[13px]">auto_graph</span>
            <span>Expand AI Forecast</span>
          </button>
        </div>
      </div>

      {/* ===================================================================== */}
      {/* BAND 1 (C0–C12): 01·02 Digital Twin | 03 CPU + 04 GPU | 05 RAM + 06 Disk + AI Forecast */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-13 gap-2.5 items-stretch">
        {/* C0–C4: Categories 01 & 02 — 3D Hardware Digital Twin + Thermal/Power Rails */}
        <TopologyThermalHero
          machine={machine}
          timeWindow={timeWindow}
          liveTick={liveTick}
          isLiveStream={isLiveStream}
          liveConnected={liveConnected}
          onNavigate={onNavigate}
          compact
          colSpanClass="col-span-1 xl:col-span-5"
        />

        {/* C5–C8: Category 03 (CPU C0–C12) + Category 04 (GPU Compute & VRAM) */}
        <div className="col-span-1 xl:col-span-4 flex flex-col gap-2.5 min-w-0">
          {/* Category 03: CPU Performance (C0–C12) */}
          <CockpitPanel
            id="section-cpu"
            code="03"
            title={`CPU Performance · ${profile.cpuTopology}`}
            icon="memory"
            accent="cyan"
            onDrillDown={() => onNavigate('cpu-&-gpu')}
            drillLabel="CPU"
          >
            <div className="grid grid-cols-4 gap-1.5">
              <MicroKpiCard
                label="UTIL"
                value={cpuUtil}
                unit="%"
                valueColor="text-primary"
                sparkData={cpuUtilTrend.series}
                sparkBaseline={cpuUtilTrend.prevWindowAvg}
                sparkColor={getTrendPalette(cpuUtilTrend.direction, 'lower-good').strokeColor}
                trend={{
                  direction: cpuUtilTrend.direction,
                  polarity: 'lower-good',
                  deltaText: formatSignedPct(cpuUtilTrend.deltaPct),
                  timeWindow,
                  metricName: 'CPU Utilization',
                }}
                hoverDetail={{
                  title: `CPU · ${profile.cpuModel}`,
                  rows: [
                    { label: 'Topology', value: profile.cpuTopology, tone: 'primary' },
                    { label: 'Prev Window', value: `${cpuUtilTrend.prevWindowAvg.toFixed(1)}%`, tone: 'muted' },
                    { label: 'Sched Queue', value: '4 runnable', tone: 'muted' },
                  ],
                }}
              />
              <MicroKpiCard
                label="TEMP"
                value={cpuTemp !== null ? cpuTemp : 'N/A'}
                unit={cpuTemp !== null ? '°C' : ''}
                valueColor={cpuTemp !== null && cpuTemp >= 78 ? 'text-error' : 'text-on-surface'}
                sparkData={cpuTempTrend.series}
                sparkBaseline={cpuTempTrend.prevWindowAvg}
                sparkColor={getTrendPalette(cpuTempTrend.direction, 'lower-good').strokeColor}
                trend={
                  cpuTemp !== null
                    ? {
                        direction: cpuTempTrend.direction,
                        polarity: 'lower-good',
                        deltaText: formatSignedDelta(cpuTempTrend.deltaAbs, '°', 0),
                        timeWindow,
                        metricName: 'CPU Package Temp',
                      }
                    : undefined
                }
                hoverDetail={{
                  title: 'CPU Thermal Headroom',
                  rows: [
                    { label: 'TjMax Ceiling', value: '84°C', tone: 'error' },
                    { label: 'Margin', value: cpuTemp !== null ? `+${84 - cpuTemp}°C` : 'N/A', tone: 'primary' },
                    { label: 'Source', value: cpuTemp !== null ? 'Live Sensor' : 'No Temp Sensor', tone: 'muted' },
                  ],
                }}
              />
              <MicroKpiCard
                label="PWR"
                value={cpuPower !== null ? cpuPower : 'N/A'}
                unit={cpuPower !== null ? 'W' : ''}
                sparkData={cpuPowerTrend.series}
                sparkBaseline={cpuPowerTrend.prevWindowAvg}
                sparkColor={getTrendPalette(cpuPowerTrend.direction, 'lower-good').strokeColor}
                trend={
                  cpuPower !== null
                    ? {
                        direction: cpuPowerTrend.direction,
                        polarity: 'lower-good',
                        deltaText: formatSignedDelta(cpuPowerTrend.deltaAbs, 'W', 0),
                        timeWindow,
                        metricName: 'CPU Package Power',
                      }
                    : undefined
                }
                hoverDetail={{
                  title: 'CPU Power Envelope',
                  rows: [
                    { label: 'TDP Limit', value: profile.cpuTdp !== null ? `${profile.cpuTdp}W` : 'UNAVAILABLE', tone: 'muted' },
                    { label: 'VCORE Rail', value: isVerified ? '1.184V' : 'UNAVAILABLE', tone: 'primary' },
                    { label: 'Power Share', value: profile.cpuTdp && cpuPower !== null ? `${Math.round((cpuPower / profile.cpuTdp) * 100)}%` : 'N/A', tone: 'tertiary' },
                  ],
                }}
              />
              <MicroKpiCard
                label="CLK"
                value={cpuClock}
                unit="G"
                sparkData={cpuClockTrend.series}
                sparkBaseline={cpuClockTrend.prevWindowAvg}
                sparkColor={getTrendPalette(cpuClockTrend.direction, 'neutral').strokeColor}
                trend={{
                  direction: cpuClockTrend.direction,
                  polarity: 'neutral',
                  deltaText: formatSignedDelta(cpuClockTrend.deltaAbs, 'G', 2),
                  timeWindow,
                  metricName: 'All-Core Clock',
                }}
                hoverDetail={{
                  title: 'Core Clock Telemetry',
                  rows: [
                    { label: 'Base / Turbo', value: '2.60 / 3.60 GHz', tone: 'muted' },
                    { label: 'Uncore Ring', value: '2.80 GHz', tone: 'primary' },
                    { label: 'Throttle Flag', value: 'NONE', tone: 'primary' },
                  ],
                }}
              />
            </div>

            {/* 6-Core Heatmap C0..C5 (6C/12T) */}
            <div className="bg-surface-container-lowest/85 rounded-lg px-2 py-1.5 border border-outline-variant/15">
              <div className="flex items-center justify-between mb-1 font-mono-data text-[8.5px] text-on-surface-variant">
                <span className="uppercase">
                  {isVerified ? 'PER-CORE LOAD MATRIX (C0–C5)' : 'PER-CORE LOAD MATRIX'}
                </span>
                <span className="text-primary tabular-nums">
                  {isVerified ? `${profile.physicalCores}C / ${profile.logicalProcessors}T` : 'UNAVAILABLE'}
                </span>
              </div>
              <MiniHeatmap
                cells={coreHeatmapCells}
                columnsClass={isVerified ? 'grid-cols-6' : 'grid-cols-1'}
                compactBars
              />
            </div>
          </CockpitPanel>

          {/* Category 04: GPU Compute & VRAM */}
          <CockpitPanel
            id="section-gpu"
            code="04"
            title={`GPU Compute · ${profile.gpuModel}`}
            icon="developer_board"
            accent="violet"
            inactive={!liveConnected || profile.gpuTemp === null}
            onDrillDown={() => onNavigate('cpu-&-gpu')}
            drillLabel="GPU"
          >
            <div className="flex items-center gap-2.5">
              <HoverDetailPanel
                title={`${profile.gpuModel} Compute`}
                align="left"
                rows={[
                  { label: 'GPU Load', value: profile.gpuLoad !== null ? `${profile.gpuLoad}%` : 'N/A', tone: 'primary' },
                  { label: 'VRAM Used', value: profile.gpuVramUsed !== null ? `${profile.gpuVramUsed.toFixed(2)} GB` : 'N/A', tone: 'tertiary' },
                  { label: 'PCIe Link', value: isVerified ? 'Gen3 x16' : 'UNAVAILABLE', tone: 'muted' },
                  { label: 'State', value: liveConnected && profile.gpuTemp !== null ? 'LIVE' : 'INACTIVE', tone: 'primary' },
                ]}
              >
                <CircularGauge
                  value={gpuLoad}
                  label="GPU"
                  size={52}
                  strokeColor="#e4c4ff"
                  valueText={profile.gpuLoad !== null ? `${gpuLoad}%` : 'N/A'}
                />
              </HoverDetailPanel>

              <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                <SegmentedStatusBar
                  percent={vramPct}
                  segments={14}
                  label="VRAM ALLOC"
                  rightText={
                    isVerified && profile.gpuVramUsed !== null && profile.gpuVramTotal !== null
                      ? `${profile.gpuVramUsed.toFixed(1)}/${profile.gpuVramTotal.toFixed(0)}G (${vramPct}%)`
                      : 'UNAVAILABLE'
                  }
                  tone="auto"
                />
                <div className="grid grid-cols-3 gap-1.5">
                  <MicroKpiCard
                    label="TEMP"
                    value={gpuTemp !== null ? gpuTemp : 'N/A'}
                    unit={gpuTemp !== null ? '°C' : ''}
                    valueColor={gpuTemp !== null && gpuTemp >= 78 ? 'text-error' : 'text-on-surface'}
                    sparkData={gpuTempTrend.series}
                    sparkColor={getTrendPalette(gpuTempTrend.direction, 'lower-good').strokeColor}
                    trend={
                      gpuTemp !== null
                        ? {
                            direction: gpuTempTrend.direction,
                            polarity: 'lower-good',
                            deltaText: formatSignedDelta(gpuTempTrend.deltaAbs, '°', 0),
                            timeWindow,
                            metricName: 'GPU Core Temp',
                          }
                        : undefined
                    }
                  />
                  <MicroKpiCard
                    label="PWR"
                    value={gpuPower !== null ? gpuPower : 'N/A'}
                    unit={gpuPower !== null ? 'W' : ''}
                    sparkData={gpuPowerTrend.series}
                    sparkColor={getTrendPalette(gpuPowerTrend.direction, 'lower-good').strokeColor}
                    trend={
                      gpuPower !== null
                        ? {
                            direction: gpuPowerTrend.direction,
                            polarity: 'lower-good',
                            deltaText: formatSignedDelta(gpuPowerTrend.deltaAbs, 'W', 0),
                            timeWindow,
                            metricName: 'GPU Board Power',
                          }
                        : undefined
                    }
                  />
                  <MicroKpiCard
                    label="CUDA / MC"
                    value={profile.gpuLoad !== null ? `${profile.gpuLoad}` : 'N/A'}
                    unit={profile.gpuLoad !== null ? '%' : ''}
                    valueColor="text-tertiary-container"
                    sublabel={profile.gpuVramUsed !== null ? `VRAM ${profile.gpuVramUsed.toFixed(1)}G` : 'INACTIVE'}
                    hoverDetail={{
                      title: 'Compute & Memory Bus',
                      rows: [
                        { label: 'GPU Load', value: profile.gpuLoad !== null ? `${profile.gpuLoad}%` : 'N/A', tone: 'tertiary' },
                        { label: 'VRAM Used', value: profile.gpuVramUsed !== null ? `${profile.gpuVramUsed.toFixed(2)} GB` : 'N/A', tone: 'primary' },
                        { label: 'Board Power', value: gpuPower !== null ? `${gpuPower}W` : 'N/A', tone: 'muted' },
                      ],
                    }}
                  />
                </div>
              </div>
            </div>
          </CockpitPanel>
        </div>

        {/* C9–C12: Category 05 (RAM/ECC) + Category 06 (Storage/SMART) + AI Bottleneck Forecast */}
        <div className="col-span-1 xl:col-span-4 flex flex-col gap-2.5 min-w-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {/* Category 05: RAM & ECC Memory */}
            <CockpitPanel
              id="section-ram"
              code="05"
              title="RAM & ECC"
              icon="memory_alt"
              accent="blue"
              onDrillDown={() => onNavigate('hardware-&-thermal')}
              drillLabel="ECC"
            >
              <div className="flex items-center gap-2">
                <CircularGauge
                  value={ramPct}
                  label="RAM"
                  size={48}
                  strokeColor="#adc6ff"
                  valueText={isVerified ? `${Math.round(ramPct)}%` : 'N/A'}
                />
                <div className="flex-1 flex flex-col gap-1 min-w-0">
                  <SegmentedStatusBar
                    percent={ramPct}
                    segments={10}
                    label="ALLOC"
                    rightText={isVerified ? `${profile.ramUsedGb}/${profile.ramTotalGb}G` : 'UNAVAILABLE'}
                    tone="blue"
                  />
                  <span className="font-mono-data text-[9px] text-primary truncate">
                    {isVerified ? `FREE ${profile.ramFreeGb}G · 0 SBE/MBE` : 'UNAVAILABLE (UNVERIFIED)'}
                  </span>
                </div>
              </div>
              <MiniHeatmap cells={eccSlotCells} columnsClass={isVerified ? 'grid-cols-4' : 'grid-cols-1'} />
            </CockpitPanel>

            {/* Category 06: Storage & SMART */}
            <CockpitPanel
              id="section-storage"
              code="06"
              title="Storage"
              icon="hard_drive"
              accent="cyan"
              onDrillDown={() => onNavigate('storage-&-disk')}
              drillLabel="Disk"
            >
              <div className="grid grid-cols-2 gap-1.5">
                <MicroKpiCard
                  label="R/W MB/S"
                  value={isVerified ? `${storageRead}` : 'N/A'}
                  valueColor="text-primary"
                  sublabel={isVerified ? `W ${storageWrite} · ${profile.storagePct}%` : 'UNAVAILABLE'}
                  sparkData={storageIoTrend.series}
                  sparkColor={getTrendPalette(storageIoTrend.direction, 'neutral').strokeColor}
                />
                <MicroKpiCard
                  label="IO LAT"
                  value={isVerified ? storageLat : 'N/A'}
                  unit={isVerified ? 'ms' : ''}
                  sparkData={storageLatTrend.series}
                  sparkColor={getTrendPalette(storageLatTrend.direction, 'lower-good').strokeColor}
                  trend={
                    isVerified
                      ? {
                          direction: storageLatTrend.direction,
                          polarity: 'lower-good',
                          deltaText: formatSignedDelta(storageLatTrend.deltaAbs, 'ms', 2),
                          timeWindow,
                          metricName: 'Disk Latency',
                        }
                      : undefined
                  }
                />
              </div>
              <MiniHeatmap cells={driveCells} columnsClass={isVerified ? 'grid-cols-2' : 'grid-cols-1'} />
            </CockpitPanel>
          </div>

          {/* Expandable AI Bottleneck Forecast Widget */}
          <AiForecastPanel
            machine={machine}
            timeWindow={timeWindow}
            compact
            externalExpandOpen={forecastModalOpen}
            onExternalExpandChange={setForecastModalOpen}
            telemetry={
              isVerified && liveConnected
                ? {
                    cpuUtil,
                    cpuTemp: cpuTemp ?? 0,
                    cpuPower: cpuPower ?? 0,
                    gpuLoad,
                    gpuVramPct: vramPct,
                    gpuTemp: gpuTemp ?? 0,
                    gpuPower: gpuPower ?? 0,
                    ramPct,
                    storagePct: profile.storagePct ?? 0,
                    storageLatMs: storageLat,
                    tokensPerSec,
                    ttftMs,
                    queryLatMs,
                    netRxMbps: netRx,
                    activeCriticalCount,
                  }
                : null
            }
            onNavigate={onNavigate}
          />
        </div>
      </div>

      {/* ===================================================================== */}
      {/* BAND 2 (C0–C12): 07 AI Inference | 08 Runtime & API | 09 Agents DAG | 10 Memory B0–B5 */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-13 gap-2.5 items-stretch">
        {/* C0–C3: Category 07 — AI Inference & Benchmarks */}
        <CockpitPanel
          id="section-ai"
          code="07"
          title="AI Inference & Benchmarks"
          icon="psychology"
          accent="violet"
          inactive={!liveConnected || machine === 'minipc'}
          colSpanClass="col-span-1 xl:col-span-4"
          onDrillDown={() => onNavigate('ai-inference')}
          drillLabel="Bench"
          headerRight={
            <span className="font-mono-data text-[9.5px] text-tertiary-container truncate max-w-[115px] hidden sm:inline">
              {profile.activeModel}
            </span>
          }
        >
          <div className="flex items-center gap-2">
            <div className="flex-1 grid grid-cols-4 gap-1.5 min-w-0">
              <MicroKpiCard
                label="TOK/S"
                value={tokensPerSec}
                valueColor="text-primary"
                sparkData={tokensTrend.series}
                sparkColor={getTrendPalette(tokensTrend.direction, 'higher-good').strokeColor}
                trend={{
                  direction: tokensTrend.direction,
                  polarity: 'higher-good',
                  deltaText: formatSignedPct(tokensTrend.deltaPct),
                  timeWindow,
                  metricName: 'Decode Throughput',
                }}
              />
              <MicroKpiCard
                label="PROMPT"
                value={promptEval}
                sparkData={promptEvalTrend.series}
                sparkColor={getTrendPalette(promptEvalTrend.direction, 'higher-good').strokeColor}
                trend={{
                  direction: promptEvalTrend.direction,
                  polarity: 'higher-good',
                  deltaText: formatSignedPct(promptEvalTrend.deltaPct),
                  timeWindow,
                  metricName: 'Prompt Eval',
                }}
              />
              <MicroKpiCard
                label="TTFT"
                value={ttftMs}
                unit="ms"
                sparkData={ttftTrend.series}
                sparkColor={getTrendPalette(ttftTrend.direction, 'lower-good').strokeColor}
                trend={{
                  direction: ttftTrend.direction,
                  polarity: 'lower-good',
                  deltaText: formatSignedDelta(ttftTrend.deltaAbs, 'ms', 0),
                  timeWindow,
                  metricName: 'Time to First Token',
                }}
              />
              <MicroKpiCard
                label="E2E"
                value={e2eLatencyS}
                unit="s"
                sparkData={e2eTrend.series}
                sparkColor={getTrendPalette(e2eTrend.direction, 'lower-good').strokeColor}
                trend={{
                  direction: e2eTrend.direction,
                  polarity: 'lower-good',
                  deltaText: formatSignedDelta(e2eTrend.deltaAbs, 's', 2),
                  timeWindow,
                  metricName: 'End-to-End Latency',
                }}
              />
            </div>

            <HoverDetailPanel
              title="KV Cache Allocation"
              align="right"
              rows={[
                { label: 'Active Fill', value: `${kvCachePct}%`, tone: kvCachePct > 75 ? 'error' : 'tertiary' },
                { label: 'Context Win', value: '32,768 tok', tone: 'primary' },
                { label: 'Evictions', value: '0 / 15m', tone: 'muted' },
              ]}
            >
              <CircularGauge
                value={kvCachePct}
                label="KV"
                size={48}
                strokeColor="#e4c4ff"
                valueText={`${kvCachePct}%`}
              />
            </HoverDetailPanel>
          </div>

          {/* 3-row Runtime Matrix */}
          <div className="flex flex-col gap-1">
            {aiRuntimes.map((rt) => (
              <HoverDetailPanel
                key={rt.name}
                title={`${rt.name} · ${rt.model}`}
                align="left"
                rows={[
                  { label: 'Throughput', value: rt.tps, tone: 'primary' },
                  { label: 'Queue Depth', value: rt.queue, tone: 'muted' },
                  { label: 'Quantization', value: rt.quant, tone: 'tertiary' },
                  { label: 'Runtime State', value: rt.state, tone: rt.state === 'ACTIVE' ? 'primary' : 'muted' },
                ]}
              >
                <div className="bg-surface-container-lowest/90 hover:bg-surface-container-high rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-2 font-mono-data text-[10px] transition-colors cursor-default">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${rt.state === 'ACTIVE' ? 'bg-primary-container' : 'bg-outline-variant'}`} />
                    <span className="text-on-surface font-bold shrink-0">{rt.name}</span>
                    <span className="text-on-surface-variant truncate">{rt.model}</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0 tabular-nums">
                    <span className="text-primary">{rt.tps}</span>
                    <span className="text-on-surface-variant">{rt.queue}</span>
                  </div>
                </div>
              </HoverDetailPanel>
            ))}
          </div>
        </CockpitPanel>

        {/* C4–C6: Category 08 — Runtime & API Gateway */}
        <CockpitPanel
          id="section-api"
          code="08"
          title="Runtime & API"
          icon="hub"
          accent="cyan"
          inactive
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('runtime-&-api')}
          drillLabel="API"
        >
          <div className="flex items-center gap-2">
            <div className="flex-1 grid grid-cols-3 gap-1.5 min-w-0">
              <MicroKpiCard
                label="REQ/S"
                value={apiRps}
                valueColor="text-primary"
                sparkData={apiRpsTrend.series}
                sparkColor={getTrendPalette(apiRpsTrend.direction, 'neutral').strokeColor}
              />
              <MicroKpiCard
                label="P95"
                value={apiP95Ms}
                unit="ms"
                sparkData={apiP95Trend.series}
                sparkColor={getTrendPalette(apiP95Trend.direction, 'lower-good').strokeColor}
              />
              <MicroKpiCard
                label="ERR%"
                value={apiErrPct}
                unit="%"
                valueColor={apiErrPct > 0.25 ? 'text-error' : 'text-on-surface'}
                sparkData={apiErrTrend.series}
                sparkColor={getTrendPalette(apiErrTrend.direction, 'lower-good').strokeColor}
              />
            </div>

            <HoverDetailPanel
              title="Active Streaming Sockets"
              align="right"
              rows={[
                { label: 'WebSocket', value: `${activeStreams} open`, tone: 'primary' },
                { label: 'SSE Streams', value: '14 active', tone: 'muted' },
                { label: 'Keep-Alive', value: '99.8% ok', tone: 'primary' },
              ]}
            >
              <CircularGauge
                value={Math.min(100, activeStreams * 1.8)}
                label="WS"
                size={46}
                strokeColor="#00e5ff"
                valueText={String(activeStreams)}
              />
            </HoverDetailPanel>
          </div>

          <div className="flex flex-col gap-1">
            {apiRoutes.map((route) => (
              <HoverDetailPanel
                key={route.path}
                title={route.path}
                align="center"
                rows={[
                  { label: 'Rate', value: `${route.rps} req/s`, tone: 'primary' },
                  { label: 'P95 Latency', value: route.p95, tone: route.status === 'warn' ? 'tertiary' : 'muted' },
                  { label: 'HTTP / Proto', value: route.code, tone: route.status === 'warn' ? 'error' : 'primary' },
                ]}
              >
                <div className="bg-surface-container-lowest/90 hover:bg-surface-container-high rounded px-2 py-0.5 border border-outline-variant/15 flex items-center justify-between gap-1.5 font-mono-data text-[9.5px] transition-colors cursor-default">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${route.status === 'warn' ? 'bg-tertiary-container' : 'bg-primary-container'}`} />
                    <span className="text-on-surface truncate">{route.path}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    <span className="text-on-surface-variant">{route.p95}</span>
                    <span className={route.status === 'warn' ? 'text-tertiary-container font-bold' : 'text-primary'}>
                      {route.code}
                    </span>
                  </div>
                </div>
              </HoverDetailPanel>
            ))}
          </div>
        </CockpitPanel>

        {/* C7–C9: Category 09 — Agents & Workflow DAG */}
        <CockpitPanel
          id="section-agents"
          code="09"
          title="Agents & Workflow DAG"
          icon="account_tree"
          accent="blue"
          inactive
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('agents-&-workflows')}
          drillLabel="DAG"
        >
          <div className="grid grid-cols-2 gap-1.5">
            <MicroKpiCard
              label="ACTIVE CHAINS"
              value={activeWorkloads}
              unit="run"
              valueColor="text-primary"
              sublabel="3 agents · 12 tools"
              hoverDetail={{
                title: 'Active Agent Fleet',
                rows: [
                  { label: 'Telemetry-RCA', value: 'RUNNING', tone: 'primary' },
                  { label: 'Index-Curator', value: 'BATCHING', tone: 'tertiary' },
                  { label: 'Guardrail-Audit', value: 'IDLE', tone: 'muted' },
                ],
              }}
            />
            <MicroKpiCard
              label="QUEUE / FAIL"
              value={`${queueDepth} / 1`}
              valueColor={queueDepth >= 4 ? 'text-tertiary-container' : 'text-on-surface'}
              sublabel="retry 1 · SLA 99.2%"
              hoverDetail={{
                title: 'Scheduler Queue',
                rows: [
                  { label: 'Pending Jobs', value: `${queueDepth}`, tone: 'tertiary' },
                  { label: 'Failed (15m)', value: '1 (auto-retried)', tone: 'error' },
                  { label: 'Median Turn', value: '640ms', tone: 'primary' },
                ],
              }}
            />
          </div>

          <SegmentedStatusBar
            percent={completionPct}
            segments={14}
            label="DAG COMPLETION"
            rightText={`${completionPct}%`}
            tone="cyan"
          />

          <div className="bg-surface-container-lowest/85 rounded-lg p-1.5 border border-outline-variant/15 flex flex-col gap-1">
            <div className="flex items-center justify-between font-mono-data text-[8.5px] text-on-surface-variant">
              <span className="uppercase">5-STAGE PIPELINE LATENCY</span>
              <span className="text-primary">HOVER STAGE</span>
            </div>
            <CompactTimeline nodes={dagNodes} />
          </div>
        </CockpitPanel>

        {/* C10–C12: Category 10 — Memory Retrieval (B0–B5) */}
        <CockpitPanel
          id="section-memory"
          code="10"
          title="Memory Retrieval (B0–B5)"
          icon="layers"
          accent="violet"
          inactive
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('memory-b0-b5')}
          drillLabel="B0–B5"
        >
          <MiniHeatmap cells={memoryTierCells} columnsClass="grid-cols-6" />

          <div className="grid grid-cols-2 gap-1.5">
            <MicroKpiCard
              label="QUERY LAT"
              value={queryLatMs}
              unit="ms"
              valueColor="text-primary"
              sparkData={queryLatTrend.series}
              sparkColor={getTrendPalette(queryLatTrend.direction, 'lower-good').strokeColor}
              trend={{
                direction: queryLatTrend.direction,
                polarity: 'lower-good',
                deltaText: formatSignedDelta(queryLatTrend.deltaAbs, 'ms', 1),
                timeWindow,
                metricName: 'Vector Query Latency',
              }}
            />
            <MicroKpiCard
              label="RECALL@10"
              value={recallAt10.toFixed(2)}
              valueColor="text-tertiary-container"
              sparkData={recallTrend.series}
              sparkColor={getTrendPalette(recallTrend.direction, 'higher-good').strokeColor}
              trend={{
                direction: recallTrend.direction,
                polarity: 'higher-good',
                deltaText: formatSignedDelta(recallTrend.deltaAbs, '', 2),
                timeWindow,
                metricName: 'Retrieval Recall@10',
              }}
            />
          </div>

          <SegmentedStatusBar
            percent={56}
            segments={12}
            label="EMBED BATCH · 2.41M VEC"
            rightText="142/256 · B5 STALE"
            tone="violet"
          />
        </CockpitPanel>
      </div>

      {/* ===================================================================== */}
      {/* BAND 3 (C0–C12): 11·12 Net/OS | 13 Apps/Cron | 14 Baselines/Drift | 15 RCA + Incidents */}
      {/* ===================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-13 gap-2.5 items-stretch">
        {/* C0–C2: Categories 11 & 12 — Network I/O & OS Kernel */}
        <CockpitPanel
          id="section-net-os"
          code="11·12"
          title="Network I/O & OS Kernel"
          icon="lan"
          accent="blue"
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('network-&-os')}
          drillLabel="Net/OS"
        >
          <div className="flex items-center gap-2">
            <div className="flex-1 grid grid-cols-2 gap-1.5 min-w-0">
              <MicroKpiCard
                label="NET RX"
                value={netRx}
                unit="Mb"
                valueColor="text-primary"
                sparkData={netRxTrend.series}
                sparkColor={getTrendPalette(netRxTrend.direction, 'neutral').strokeColor}
              />
              <MicroKpiCard
                label="NET TX"
                value={netTx}
                unit="Mb"
                sparkData={netTxTrend.series}
                sparkColor={getTrendPalette(netTxTrend.direction, 'neutral').strokeColor}
              />
            </div>

            <HoverDetailPanel
              title="OS Kernel & Paging"
              align="right"
              rows={[
                { label: 'OS Build', value: profile.osLabel, tone: 'primary' },
                { label: 'Pagefile Use', value: `${pagefilePct}% (5.8G)`, tone: 'muted' },
                { label: 'Handles', value: '118,420', tone: 'muted' },
                { label: 'Ctx Switch', value: '42.6k /s', tone: 'tertiary' },
              ]}
            >
              <CircularGauge
                value={pagefilePct}
                label="PAGE"
                size={46}
                strokeColor="#adc6ff"
                valueText={`${pagefilePct}%`}
              />
            </HoverDetailPanel>
          </div>

          <div className="grid grid-cols-2 gap-1 font-mono-data text-[9.5px]">
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">NIC</span>
              <span className="text-primary">2.5GbE UP</span>
            </div>
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">TCP</span>
              <span className="text-on-surface tabular-nums">184 ESTAB</span>
            </div>
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">DNS</span>
              <span className="text-on-surface tabular-nums">3.2ms · OK</span>
            </div>
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">FW</span>
              <span className="text-primary">4 PORTS</span>
            </div>
          </div>
        </CockpitPanel>

        {/* C3–C5: Category 13 — Applications, Containers & Cron */}
        <CockpitPanel
          id="section-apps"
          code="13"
          title="Apps, Containers & Cron"
          icon="deployed_code"
          accent="cyan"
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('apps-&-services')}
          drillLabel="Apps"
        >
          <SegmentedStatusBar
            percent={
              profile.servicesUp !== null && profile.servicesTotal
                ? (profile.servicesUp / profile.servicesTotal) * 100
                : 0
            }
            segments={14}
            label="SERVICES ONLINE"
            rightText={
              profile.servicesUp !== null && profile.servicesTotal !== null
                ? `${profile.servicesUp}/${profile.servicesTotal} UP`
                : 'UNAVAILABLE'
            }
            tone="cyan"
          />

          <div className="flex flex-col gap-1">
            {servicesList.map((svc) => (
              <HoverDetailPanel
                key={svc.name}
                title={`${svc.name} (${svc.kind})`}
                align="center"
                rows={[
                  { label: 'CPU Share', value: svc.cpu, tone: 'primary' },
                  { label: 'RSS Memory', value: svc.mem, tone: 'muted' },
                  { label: 'Health', value: svc.state === 'UP' ? 'HEALTHY' : 'DEGRADED', tone: svc.state === 'UP' ? 'primary' : 'error' },
                ]}
              >
                <div className="bg-surface-container-lowest/90 hover:bg-surface-container-high rounded px-2 py-0.5 border border-outline-variant/15 flex items-center justify-between gap-1.5 font-mono-data text-[9.5px] transition-colors cursor-default">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${svc.state === 'UP' ? 'bg-primary-container' : 'bg-error'}`} />
                    <span className="text-on-surface truncate">{svc.name}</span>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    <span className="text-on-surface-variant">{svc.mem}</span>
                    <span className={svc.state === 'UP' ? 'text-primary' : 'text-error font-bold'}>{svc.state}</span>
                  </div>
                </div>
              </HoverDetailPanel>
            ))}
          </div>

          <div className="bg-surface-container-lowest/85 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between font-mono-data text-[9px] text-on-surface-variant">
            <span>CRON · 12 SCHED · 0 MISS</span>
            <span className="text-primary truncate ml-1">NEXT: 04m</span>
          </div>
        </CockpitPanel>

        {/* C6–C8: Category 14 — Baselines & 7D Sigma Drift */}
        <CockpitPanel
          id="section-baselines"
          code="14"
          title="Baselines & 7D Drift"
          icon="monitoring"
          accent="violet"
          inactive={!liveConnected || !liveBaselines}
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('baselines-&-history')}
          drillLabel="Drift"
          headerRight={
            liveConnected && liveBaselines ? (
              <span className="font-mono-data text-[9px] text-on-surface-variant tabular-nums">
                {liveBaselines.ready
                  ? `${liveBaselines.sample_window_hours}h · n=${liveBaselines.sample_count}`
                  : `WARMUP · n=${liveBaselines.sample_count}`}
              </span>
            ) : undefined
          }
        >
          <div className="grid grid-cols-2 gap-x-2.5 gap-y-1.5">
            {sigmaDrifts.map((item) => (
              <SegmentedStatusBar
                key={item.label}
                percent={item.pct}
                segments={8}
                label={item.label}
                rightText={item.sigma}
                tone={item.tone}
              />
            ))}
          </div>

          {/* 16-bar Miniature 24h Anomaly Timeline */}
          <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 flex flex-col gap-1">
            <div className="flex items-center justify-between font-mono-data text-[8.5px] text-on-surface-variant">
              <span className="uppercase">24H SIGMA ANOMALY STRIP</span>
              <span className="text-tertiary-container tabular-nums">PEAK +2.9σ</span>
            </div>
            <div className="grid grid-cols-16 gap-[3px] items-end h-10 pt-1">
              {ANOMALY_TIMELINE_SLOTS.map((slot) => {
                const heightPct = Math.min(100, Math.max(16, Math.round((slot.sigma / 3.2) * 100)));
                const barTone =
                  slot.sigma >= 2.5
                    ? 'bg-error'
                    : slot.sigma >= 1.8
                    ? 'bg-tertiary-container'
                    : slot.sigma >= 1.1
                    ? 'bg-primary-container'
                    : 'bg-secondary-container/80';
                return (
                  <HoverDetailPanel
                    key={slot.id}
                    title={`Window ${slot.label} · +${slot.sigma.toFixed(1)}σ`}
                    align="center"
                    rows={[
                      { label: 'Deviation', value: `+${slot.sigma.toFixed(1)}σ`, tone: slot.sigma >= 2.5 ? 'error' : 'primary' },
                      { label: 'Trigger', value: slot.event, tone: 'muted' },
                    ]}
                    className="h-full flex items-end"
                  >
                    <div
                      className={`w-full rounded-t-[2px] ${barTone} hover:brightness-125 transition-all cursor-default`}
                      style={{ height: `${heightPct}%` }}
                    />
                  </HoverDetailPanel>
                );
              })}
            </div>
            <div className="flex items-center justify-between font-mono-data text-[8px] text-on-surface-variant">
              <span>-24H</span>
              <span>-12H</span>
              <span className="text-error">NOW (+2.9σ)</span>
            </div>
          </div>
        </CockpitPanel>

        {/* C9–C12: Category 15 — Correlation RCA Matrix & Live Incident Queue */}
        <CockpitPanel
          id="section-rca-incidents"
          code="15"
          title="Correlation RCA & Incident Queue"
          icon="crisis_alert"
          accent={activeCriticalCount > 0 ? 'error' : 'cyan'}
          colSpanClass="col-span-1 xl:col-span-4"
          onDrillDown={() => onNavigate('alerts-&-incidents')}
          drillLabel={`Incidents (${activeCriticalCount})`}
          headerRight={
            <button
              type="button"
              onClick={() => onNavigate('correlation-&-rca')}
              className="px-1.5 py-0.5 rounded bg-surface-container-high hover:bg-tertiary-container hover:text-on-tertiary-container text-tertiary-container font-badge-caps text-[9.5px] uppercase transition-colors cursor-pointer whitespace-nowrap"
            >
              RCA
            </button>
          }
        >
          {/* Top: 4-cell Pearson r Correlation Heatmap */}
          <MiniHeatmap cells={correlationCells} columnsClass="grid-cols-4" />

          {/* Bottom: Compact Interactive Incident Queue */}
          <div className="flex flex-col gap-1">
            {prioritizedIncidents.length === 0 && (
              <div className="bg-surface-container-lowest/90 rounded px-2 py-2 border border-outline-variant/15 flex items-center justify-between font-mono-data text-[10px]">
                <span className="text-secondary">0 active incidents — all systems nominal</span>
                <span className="text-primary">LIVE</span>
              </div>
            )}
            {prioritizedIncidents.map((inc) => {
              const sevBar =
                inc.severity === 'critical'
                  ? 'bg-error'
                  : inc.severity === 'warning'
                  ? 'bg-tertiary-container'
                  : 'bg-primary-container';
              const sevText =
                inc.severity === 'critical'
                  ? 'text-error'
                  : inc.severity === 'warning'
                  ? 'text-tertiary-container'
                  : 'text-primary';
              const primaryMetric = inc.metrics[0];

              return (
                <HoverDetailPanel
                  key={inc.id}
                  title={`${inc.id} · ${inc.subsystem}`}
                  align="right"
                  rows={[
                    { label: 'Severity', value: inc.severity.toUpperCase(), tone: inc.severity === 'critical' ? 'error' : 'tertiary' },
                    { label: 'Status', value: inc.acknowledged ? 'ACK' : inc.status.toUpperCase(), tone: 'primary' },
                    { label: 'RCA', value: inc.rca.slice(0, 38), tone: 'muted' },
                  ]}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate('alerts-&-incidents')}
                    className="w-full bg-surface-container-lowest/90 hover:bg-surface-container-high rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className={`w-1 h-3.5 rounded-full shrink-0 ${sevBar}`} />
                      <span className={`font-mono-data text-[9.5px] font-bold shrink-0 ${sevText}`}>
                        {inc.id}
                      </span>
                      <span className="font-mono-data text-[10px] text-on-surface truncate">
                        {inc.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 font-mono-data text-[9.5px] tabular-nums">
                      {primaryMetric && <span className="text-primary">{primaryMetric.value}</span>}
                      <span className={inc.acknowledged ? 'text-on-surface-variant' : sevText}>
                        {inc.acknowledged ? 'ACK' : inc.status === 'active' ? 'OPEN' : 'RES'}
                      </span>
                    </div>
                  </button>
                </HoverDetailPanel>
              );
            })}
          </div>
        </CockpitPanel>
      </div>

      {/* Documented Independent Backend API Contract Drawer */}
      <ApiContractDrawer open={apiDrawerOpen} onClose={() => setApiDrawerOpen(false)} />
    </div>
  );
};
