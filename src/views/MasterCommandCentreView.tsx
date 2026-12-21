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
  computeTrendFromHistory,
  formatSignedDelta,
  formatSignedPct,
  getTrendPalette,
} from '../components/MetricTrend';
import { TopologyThermalHero } from '../components/TopologyThermalHero';
import type { ApiMetricsSummary, LiveBaselinesPayload, LiveCorrelationPair, LiveHistoryPayload } from '../App';
import { MACHINE_PROFILES } from '../data/telemetryData';
import { HealthScoreBreakdown, IncidentItem, MachineId, MachineProfile, NavSectionId, TimeWindow } from '../types/telemetry';

interface MasterCommandCentreViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
  liveConnected?: boolean;
  liveCorrelations?: LiveCorrelationPair[];
  liveBaselines?: LiveBaselinesPayload | null;
  liveHistory?: LiveHistoryPayload | null;
  healthScores?: HealthScoreBreakdown | null;
  apiMetrics?: ApiMetricsSummary | null;
  activeCriticalCount: number;
  activeWarningCount?: number;
  incidents: IncidentItem[];
  onNavigate: (id: NavSectionId) => void;
}

export const MasterCommandCentreView: React.FC<MasterCommandCentreViewProps> = ({
  machine,
  profile: profileProp,
  timeWindow,
  liveTick,
  isLiveStream,
  liveConnected = false,
  liveCorrelations = [],
  liveBaselines = null,
  liveHistory = null,
  healthScores = null,
  apiMetrics = null,
  activeCriticalCount,
  activeWarningCount = 0,
  incidents,
  onNavigate,
}) => {
  const [apiDrawerOpen, setApiDrawerOpen] = useState(false);
  const [forecastModalOpen, setForecastModalOpen] = useState(false);

  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const isVerified = profile.verifiedInventory;
  const histRecords = liveHistory?.records ?? [];

  // Live telemetry values (exact collector values when liveConnected; null when unavailable — never coerced)
  const cpuUtil = isVerified && liveConnected && profile.cpuUtil !== null ? profile.cpuUtil : null;
  const cpuTemp = isVerified && liveConnected ? profile.cpuTemp : null;
  const cpuPower = isVerified && liveConnected ? profile.cpuPower : null;
  const cpuClock = isVerified && liveConnected && profile.cpuClock !== null ? profile.cpuClock : null;

  const gpuLoad = isVerified && liveConnected && profile.gpuLoad !== null ? profile.gpuLoad : null;
  const gpuTemp = isVerified && liveConnected ? profile.gpuTemp : null;
  const gpuPower = isVerified && liveConnected ? profile.gpuPower : null;
  const vramPct =
    isVerified && liveConnected && profile.gpuVramUsed !== null && profile.gpuVramTotal
      ? Math.round((profile.gpuVramUsed / profile.gpuVramTotal) * 100)
      : null;

  const ramPct = isVerified && liveConnected && profile.ramPct !== null ? profile.ramPct : null;
  const storageRead = isVerified && liveConnected && profile.storageReadMbps !== null ? profile.storageReadMbps : null;
  const storageWrite = isVerified && liveConnected && profile.storageWriteMbps !== null ? profile.storageWriteMbps : null;
  const storageLat = isVerified && liveConnected && profile.storageLatMs !== null ? profile.storageLatMs : null;

  const tokensPerSec = isVerified && liveConnected && profile.tokensPerSec !== null ? profile.tokensPerSec : null;
  const promptEval = isVerified && liveConnected && profile.promptEvalTps !== null ? profile.promptEvalTps : null;
  const ttftMs = isVerified && liveConnected && profile.ttftMs !== null ? profile.ttftMs : null;
  const e2eLatencyS = isVerified && liveConnected && profile.e2eLatencyS !== null ? profile.e2eLatencyS : null;
  const kvCacheTokens = isVerified && liveConnected ? (profile.kvCacheTokens ?? null) : null;

  const apiRps = apiMetrics?.rps ?? null;
  const apiP95Ms = apiMetrics?.p95_latency_ms ?? null;
  const apiErrPct = apiMetrics && apiMetrics.total_requests > 0
    ? +((apiMetrics.error_count * 100) / apiMetrics.total_requests).toFixed(2)
    : null;
  const activeStreams = apiMetrics?.active_sse_connections ?? null;

  const activeWorkloads = profile.agents?.configured ? (profile.agents.discovered_processes?.length ?? 0) : null;
  const queueDepth = null;
  const completionPct = null;

  const queryLatMs = isVerified && liveConnected ? (profile.memoryLayers?.query_latency_ms ?? null) : null;
  const recallAt10 = isVerified && liveConnected ? (profile.memoryLayers?.recall_at_10 ?? null) : null;

  const netRx = isVerified && liveConnected && profile.netRxMbps !== null ? profile.netRxMbps : null;
  const netTx = isVerified && liveConnected && profile.netTxMbps !== null ? profile.netTxMbps : null;
  const pagefilePct = isVerified && liveConnected ? (profile.pagefilePct ?? null) : null;

  // Database-backed trends & sparklines (zero seeded synthesis)
  const cpuUtilTrend = computeTrendFromHistory(histRecords.map((r) => r.cpu), profile.cpuUtil);
  const cpuTempTrend = computeTrendFromHistory(histRecords.map((r) => r.cpu_temp), cpuTemp);
  const cpuPowerTrend = computeMetricTrend({ current: cpuPower, timeWindow });
  const cpuClockTrend = computeMetricTrend({ current: profile.cpuClock, timeWindow });

  const gpuTempTrend = computeMetricTrend({ current: gpuTemp, timeWindow });
  const gpuPowerTrend = computeMetricTrend({ current: gpuPower, timeWindow });

  const storageIoTrend = computeMetricTrend({ current: storageRead !== null && storageWrite !== null ? storageRead + storageWrite : null, timeWindow });
  const storageLatTrend = computeMetricTrend({ current: profile.storageLatMs, timeWindow });

  const tokensTrend = computeTrendFromHistory(histRecords.map((r) => r.eval_speed), profile.tokensPerSec);
  const promptEvalTrend = computeMetricTrend({ current: profile.promptEvalTps, timeWindow });
  const ttftTrend = computeMetricTrend({ current: profile.ttftMs, timeWindow });
  const e2eTrend = computeMetricTrend({ current: profile.e2eLatencyS, timeWindow });

  const apiRpsTrend = computeMetricTrend({ current: apiMetrics?.rps ?? null, timeWindow });
  const apiP95Trend = computeMetricTrend({ current: apiMetrics?.p95_latency_ms ?? null, timeWindow });
  const apiErrTrend = computeMetricTrend({ current: apiErrPct, timeWindow });

  const queryLatTrend = computeMetricTrend({ current: null, timeWindow });
  const recallTrend = computeMetricTrend({ current: null, timeWindow });

  const netRxTrend = computeMetricTrend({ current: profile.netRxMbps, timeWindow });
  const netTxTrend = computeMetricTrend({ current: profile.netTxMbps, timeWindow });

  // Category 03: Per-Core CPU Heatmap from real Win32 NtQuerySystemInformation + CallNtPowerInformation
  const perCoreList = profile.perCorePct ?? [];
  const perCoreMhz = profile.perCoreMhz ?? [];
  const coreHeatmapCells: HeatmapCellItem[] = isVerified && liveConnected && perCoreList.length > 0
    ? perCoreList.map((pct, idx) => {
        const val = typeof pct === 'number' ? Math.round(pct) : 0;
        const mhz = perCoreMhz[idx];
        return {
          id: `core-${idx}`,
          label: `T${idx}`,
          valueText: typeof pct === 'number' ? `${val}%` : 'UNAVAIL',
          intensity: val,
          status: val >= 88 ? 'crit' : val >= 74 ? 'warn' : 'ok',
          tooltipRows: [
            { label: `Thread ${idx}`, value: typeof pct === 'number' ? `${pct}%` : 'UNAVAILABLE', tone: val >= 88 ? 'error' : 'primary' },
            { label: 'Clock Freq', value: mhz ? `${(mhz / 1000).toFixed(2)} GHz` : `${cpuClock} GHz`, tone: 'muted' },
          ],
        };
      })
    : isVerified && liveConnected && cpuUtil !== null
    ? [
        {
          id: 'core-agg',
          label: 'CPU AVG',
          valueText: `${Math.round(cpuUtil)}%`,
          intensity: Math.round(cpuUtil),
          status: cpuUtil >= 88 ? 'crit' : cpuUtil >= 74 ? 'warn' : 'ok',
          tooltipRows: [
            { label: 'Aggregate Load', value: `${cpuUtil}%`, tone: cpuUtil >= 88 ? 'error' : 'primary' },
            { label: 'Clock Freq', value: cpuClock !== null ? `${cpuClock} GHz` : 'UNSUPPORTED', tone: 'muted' },
          ],
        },
      ]
    : [
        {
          id: 'core-unavail',
          label: 'CORES',
          valueText: 'UNAVAIL',
          intensity: 0,
          status: 'ok',
          tooltipRows: [{ label: 'Status', value: liveConnected ? 'UNAVAILABLE' : 'OFFLINE', tone: 'muted' }],
        },
      ];

  // Category 05: System RAM Aggregate (per-DIMM utilization is not exposed by Windows)
  const eccSlotCells: HeatmapCellItem[] = isVerified && liveConnected && ramPct !== null
    ? [
        {
          id: 'ram-agg',
          label: `RAM ${profile.ramTotalGb ?? '—'}G`,
          valueText: `${Math.round(ramPct)}%`,
          intensity: Math.round(ramPct),
          status: ramPct >= 90 ? 'crit' : ramPct >= 80 ? 'warn' : 'ok',
          tooltipRows: [
            { label: 'Spec', value: profile.ramSpec, tone: 'primary' },
            { label: 'Aggregate Used', value: `${ramPct}%`, tone: 'muted' },
            { label: 'Per-DIMM Util', value: 'UNSUPPORTED (aggregate only)', tone: 'muted' },
          ],
        },
      ]
    : [
        { id: 'dimm-unavail', label: 'RAM', valueText: 'UNAVAIL', intensity: 0, status: 'ok', tooltipRows: [{ label: 'Status', value: liveConnected ? 'UNAVAILABLE' : 'OFFLINE', tone: 'muted' }] },
      ];

  // Category 06: Storage Heatmap (data-driven from profile.volumes / profile.storagePct)
  const liveVols = profile.volumes ?? [];
  const driveCells: HeatmapCellItem[] = isVerified && liveConnected && liveVols.length > 0
    ? liveVols.slice(0, 4).map((v) => ({
        id: `vol-${v.drive}`,
        label: `${v.drive} ${Math.round(v.total_gb)}G`,
        valueText: `${v.used_pct}%`,
        intensity: Math.round(v.used_pct),
        status: v.used_pct >= 85 ? 'warn' : 'ok',
        tooltipRows: [
          { label: 'Volume', value: `${v.drive} ${v.label || ''}`.trim(), tone: 'muted' },
          { label: 'Used', value: `${Math.round(v.total_gb - v.free_gb)}/${Math.round(v.total_gb)} GB`, tone: 'primary' },
        ],
      }))
    : isVerified && liveConnected && profile.storagePct !== null
    ? [
        {
          id: 'disk-primary',
          label: 'ROOT',
          valueText: `${profile.storagePct}%`,
          intensity: Math.round(profile.storagePct),
          status: profile.storagePct >= 85 ? 'warn' : 'ok',
          tooltipRows: [
            { label: 'Used', value: `${profile.storageUsedGb ?? '—'}/${profile.storageTotalGb ?? '—'} GB`, tone: 'primary' },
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
          tooltipRows: [{ label: 'Status', value: liveConnected ? 'UNAVAILABLE' : 'OFFLINE', tone: 'muted' }],
        },
      ];

  // Category 07: AI Runtime Matrix (reflects live collector state)
  const aiRuntimes = liveConnected && isVerified
    ? [
        {
          name: 'LLAMA.CPP',
          model: profile.activeModel || 'UNAVAILABLE',
          tps: tokensPerSec !== null ? `${tokensPerSec} t/s` : (profile.lifetimeGenTps != null ? `${profile.lifetimeGenTps} avg t/s` : 'IDLE'),
          queue: profile.concurrentReq !== null ? `${profile.concurrentReq}/${profile.slotsTotal ?? 1} slots` : '—',
          quant: profile.inferenceState ?? '—',
          state: profile.inferenceState === 'INFERRING' ? ('ACTIVE' as const) : ('IDLE' as const),
        },
      ]
    : [{ name: 'OFFLINE', model: 'COLLECTOR DISCONNECTED', tps: 'UNAVAIL', queue: '—', quant: '—', state: 'IDLE' as const }];

  // Category 08: Collector API Routes (real per-route instrumentation from collector)
  const apiRoutes: Array<{ path: string; rps: number; p95: string; code: string; status: 'ok' | 'warn' }> =
    apiMetrics?.routes && apiMetrics.routes.length > 0
      ? apiMetrics.routes.slice(0, 4).map((r) => {
          const c5xx = r.count_5xx ?? 0;
          const c4xx = r.count_4xx ?? 0;
          const isAuthProbe = r.path === '/api/ingest/workstation' && c5xx === 0 && c4xx > 0;
          return {
            path: r.path,
            rps: r.rps,
            p95: r.p95_ms !== null ? `${r.p95_ms}ms` : '—',
            code: c5xx > 0 ? '5XX' : isAuthProbe ? `200 (${c4xx}×4xx)` : c4xx > 0 ? '4XX' : '200',
            status: c5xx > 0 ? ('warn' as const) : ('ok' as const),
          };
        })
      : [
          { path: '/api/*', rps: 0, p95: 'UNAVAIL', code: '—', status: 'ok' as const },
        ];

  // Category 09: Agent Workflow DAG (NOT IMPLEMENTED — no synthetic latencies)
  const dagNodes: TimelineNode[] = [
    { id: 'dag-ingest', label: 'INGEST', metric: 'UNAVAIL', state: 'ok', detailRows: [{ label: 'Status', value: 'NOT IMPLEMENTED', tone: 'muted' }] },
    { id: 'dag-embed', label: 'EMBED', metric: 'UNAVAIL', state: 'ok', detailRows: [{ label: 'Status', value: 'NOT IMPLEMENTED', tone: 'muted' }] },
    { id: 'dag-retrieve', label: 'RETR', metric: 'UNAVAIL', state: 'ok', detailRows: [{ label: 'Status', value: 'NOT IMPLEMENTED', tone: 'muted' }] },
    { id: 'dag-reason', label: 'REASN', metric: 'UNAVAIL', state: 'ok', detailRows: [{ label: 'Status', value: 'NOT IMPLEMENTED', tone: 'muted' }] },
    { id: 'dag-emit', label: 'EMIT', metric: 'UNAVAIL', state: 'ok', detailRows: [{ label: 'Status', value: 'NOT IMPLEMENTED', tone: 'muted' }] },
  ];

  // Category 10: Memory Retrieval Tiers B0..B5 (live vault_cortex.db telemetry)
  const memoryTierCells: HeatmapCellItem[] = ['B0', 'B1', 'B2', 'B3', 'B4', 'B5'].map((t) => {
    const layer = profile.memoryLayers?.layers?.find((l) => l.id === t);
    const live = Boolean(isVerified && liveConnected && profile.memoryLayers?.available && layer?.implemented);
    return {
      id: `mem-${t.toLowerCase()}`,
      label: t,
      valueText: live ? (layer?.query_latency_ms != null ? `${layer.query_latency_ms}ms` : 'LIVE') : 'UNAVAIL',
      intensity: live ? 100 : 0,
      status: 'ok' as const,
      tooltipRows: live && layer
        ? [
            { label: 'Tier', value: layer.name, tone: 'primary' as const },
            { label: layer.indexed_label || 'Records', value: layer.indexed_count.toLocaleString(), tone: 'primary' as const },
            ...(layer.vector_count != null && layer.indexed_unit !== 'float32_vectors' && layer.indexed_unit !== '1bit_chunks'
              ? [{ label: '1-Bit Chunks', value: layer.vector_count.toLocaleString(), tone: 'muted' as const }]
              : []),
            ...(layer.query_latency_ms != null ? [{ label: 'Latency', value: `${layer.query_latency_ms} ms`, tone: 'primary' as const }] : []),
            { label: 'Status', value: 'LIVE', tone: 'primary' as const },
          ]
        : [{ label: 'Status', value: 'NOT IMPLEMENTED', tone: 'muted' as const }],
    };
  });

  // Category 13: Services & Containers (distinguishes critical vs optional offline services)
  const offlineCrit = profile.offlineCriticalServices ?? [];
  const offlineOpt = profile.offlineOptionalServices ?? [];
  const servicesList = liveConnected && isVerified
    ? [
        {
          name:
            offlineCrit.length > 0
              ? `crit-offline: ${offlineCrit.join(', ')}`
              : offlineOpt.length > 0
              ? `opt-offline: ${offlineOpt.join(', ')}`
              : 'all-services',
          kind: offlineCrit.length > 0 ? 'CRIT' : offlineOpt.length > 0 ? 'OPT' : 'SVC',
          cpu: profile.servicesUp !== null && profile.servicesTotal !== null ? `${profile.servicesUp}/${profile.servicesTotal}` : '—',
          mem: profile.servicesCriticalUp !== null && profile.servicesCriticalTotal !== null ? `CRIT ${profile.servicesCriticalUp}/${profile.servicesCriticalTotal}` : '—',
          state: offlineCrit.length > 0 ? ('DEG' as const) : ('UP' as const),
        },
      ]
    : [{ name: 'UNAVAILABLE', kind: '—', cpu: '—', mem: '—', state: 'DEG' as const }];

  // Category 14: 7D Sigma Drift Baselines (LIVE TELEMETRYs)
  const sigmaDrifts =
    liveConnected && liveBaselines && liveBaselines.metrics.length > 0
      ? liveBaselines.metrics.map((m) => {
          const z = typeof m.z_score === 'number' && Number.isFinite(m.z_score) ? m.z_score : null;
          const pct = z !== null ? Math.min(100, Math.max(8, Math.round((Math.abs(z) / 3.0) * 100))) : 0;
          return {
            label: m.label,
            sigma: z !== null ? `${z >= 0 ? '+' : ''}${z.toFixed(1)}σ` : 'UNAVAIL',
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
              {
                label: 'Samples',
                value: `n=${pair.n}${pair.n_eff !== undefined ? ` (eff=${pair.n_eff})` : ''}${pair.p_value !== undefined ? ` · ${pair.p_value < 0.001 ? 'p<0.001' : `p=${pair.p_value.toFixed(3)}`}` : ''}`,
                tone: 'muted',
              },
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
          profile={profile}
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
                value={cpuUtil ?? 'UNSUPP'}
                unit={cpuUtil !== null ? '%' : ''}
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
                    { label: 'Sched Queue', value: profile.cpuQueueLen != null ? `${profile.cpuQueueLen} runnable` : 'UNAVAILABLE', tone: 'muted' },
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
                    { label: 'TjMax (MSR)', value: profile.cpuTjMaxC != null ? `${profile.cpuTjMaxC}°C` : 'UNAVAILABLE', tone: 'error' },
                    { label: 'Margin', value: cpuTemp !== null && profile.cpuTjMaxC != null ? `+${(profile.cpuTjMaxC - cpuTemp).toFixed(1)}°C` : 'UNAVAILABLE', tone: 'primary' },
                    { label: 'Warn Threshold', value: '75°C', tone: 'muted' },
                    { label: 'Source', value: cpuTemp !== null ? (profile.contract?.cpu_temp?.source || profile.sensorProvider || 'LHM') : 'No Temp Sensor', tone: 'muted' },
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
                  title: 'CPU Package Power (Measured)',
                  rows: [
                    { label: 'Measured Power', value: cpuPower !== null ? `${cpuPower.toFixed(1)} W` : 'UNAVAILABLE', tone: 'primary' },
                    { label: 'Source', value: profile.contract?.cpu_package_power?.source || profile.sensorProvider || 'UNAVAILABLE', tone: 'muted' },
                    { label: 'TDP Limit', value: profile.cpuTdp !== null ? `${profile.cpuTdp}W` : 'UNAVAILABLE', tone: 'muted' },
                    { label: 'Power Share', value: profile.cpuTdp && cpuPower !== null ? `${Math.round((cpuPower / profile.cpuTdp) * 100)}%` : 'UNAVAILABLE', tone: 'tertiary' },
                  ],
                }}
              />
              <MicroKpiCard
                label="CLK"
                value={cpuClock ?? 'UNSUPP'}
                unit={cpuClock !== null ? 'G' : ''}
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
                    { label: 'Base / Max Clock', value: profile.cpuBaseMhz != null ? `${(profile.cpuBaseMhz / 1000).toFixed(2)} GHz` : 'UNAVAILABLE', tone: 'muted' },
                    { label: 'Uncore Ring', value: 'UNSUPPORTED', tone: 'muted' },
                    { label: 'Throttle Flag', value: 'UNSUPPORTED', tone: 'muted' },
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
                  {isVerified && profile.physicalCores != null && profile.logicalProcessors != null
                    ? `${profile.physicalCores}C / ${profile.logicalProcessors}T`
                    : 'UNAVAILABLE'}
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
                  { label: 'GPU Load', value: profile.gpuLoad !== null ? `${profile.gpuLoad}%` : 'UNSUPPORTED', tone: 'primary' },
                  { label: 'VRAM Used', value: profile.gpuVramUsed !== null ? `${profile.gpuVramUsed.toFixed(2)} GB` : 'UNSUPPORTED', tone: 'tertiary' },
                  {
                    label: 'PCIe Link',
                    value:
                      profile.gpuPcieGenCurrent != null && profile.gpuPcieWidthCurrent != null
                        ? profile.gpuPcieGenMax != null && profile.gpuPcieWidthMax != null
                          ? `Gen${profile.gpuPcieGenCurrent} x${profile.gpuPcieWidthCurrent} (max Gen${profile.gpuPcieGenMax} x${profile.gpuPcieWidthMax})`
                          : `Gen${profile.gpuPcieGenCurrent} x${profile.gpuPcieWidthCurrent}`
                        : 'UNVERIFIED',
                    tone: 'muted',
                  },
                  { label: 'State', value: liveConnected && profile.gpuTemp !== null ? 'LIVE' : 'UNSUPPORTED', tone: 'primary' },
                ]}
              >
                <CircularGauge
                  value={gpuLoad ?? 0}
                  label="GPU"
                  size={52}
                  strokeColor="#e4c4ff"
                  valueText={gpuLoad !== null ? `${gpuLoad}%` : 'UNSUPP'}
                />
              </HoverDetailPanel>

              <div className="flex-1 flex flex-col gap-1.5 min-w-0">
                <SegmentedStatusBar
                  percent={vramPct ?? 0}
                  segments={14}
                  label="VRAM ALLOC"
                  rightText={
                    isVerified && profile.gpuVramUsed !== null && profile.gpuVramTotal !== null && vramPct !== null
                      ? `${profile.gpuVramUsed.toFixed(1)}/${profile.gpuVramTotal.toFixed(1)}G (${vramPct}%)`
                      : 'UNSUPPORTED'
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
                  value={ramPct ?? 0}
                  label="RAM"
                  size={48}
                  strokeColor="#adc6ff"
                  valueText={ramPct !== null ? `${Math.round(ramPct)}%` : 'UNSUPP'}
                />
                <div className="flex-1 flex flex-col gap-1 min-w-0">
                  <SegmentedStatusBar
                    percent={ramPct ?? 0}
                    segments={10}
                    label="ALLOC"
                    rightText={ramPct !== null && profile.ramTotalGb != null ? `${profile.ramUsedGb}/${profile.ramTotalGb}G` : 'UNSUPPORTED'}
                    tone="blue"
                  />
                  <span className="font-mono-data text-[9px] text-primary truncate">
                    {ramPct !== null && profile.ramFreeGb != null ? `FREE ${profile.ramFreeGb}G · ECC` : 'UNSUPPORTED'}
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
                  value={storageRead !== null ? `${storageRead}` : 'UNSUPP'}
                  valueColor="text-primary"
                  sublabel={storageWrite !== null && profile.storagePct != null ? `W ${storageWrite} · ${profile.storagePct}%` : 'UNSUPPORTED'}
                  sparkData={storageIoTrend.series}
                  sparkColor={getTrendPalette(storageIoTrend.direction, 'neutral').strokeColor}
                />
                <MicroKpiCard
                  label="IO LAT"
                  value={storageLat !== null ? storageLat : 'UNSUPP'}
                  unit={storageLat !== null ? 'ms' : ''}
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
                    cpuUtil: cpuUtil ?? 0,
                    cpuTemp: cpuTemp ?? 0,
                    cpuPower: cpuPower ?? 0,
                    gpuLoad: gpuLoad ?? 0,
                    gpuVramPct: vramPct ?? 0,
                    gpuTemp: gpuTemp ?? 0,
                    gpuPower: gpuPower ?? 0,
                    ramPct: ramPct ?? 0,
                    storagePct: profile.storagePct ?? 0,
                    storageLatMs: storageLat ?? 0,
                    tokensPerSec: tokensPerSec ?? 0,
                    ttftMs: ttftMs ?? 0,
                    queryLatMs: queryLatMs ?? 0,
                    netRxMbps: netRx ?? 0,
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
                value={tokensPerSec ?? (profile.inferenceState === 'STOPPED' ? 'STOPPED' : 'IDLE')}
                valueColor="text-primary"
                sparkData={tokensTrend.series}
                sparkColor={getTrendPalette(tokensTrend.direction, 'higher-good').strokeColor}
              />
              <MicroKpiCard
                label="PROMPT"
                value={promptEval ?? (profile.lifetimePromptTps != null ? `${profile.lifetimePromptTps}` : 'IDLE')}
                sparkData={promptEvalTrend.series}
                sparkColor={getTrendPalette(promptEvalTrend.direction, 'higher-good').strokeColor}
              />
              <MicroKpiCard
                label="CTX"
                value={profile.contextSize != null ? profile.contextSize : 'UNAVAIL'}
              />
              <MicroKpiCard
                label={e2eLatencyS !== null ? 'E2E' : 'SLOTS'}
                value={e2eLatencyS !== null ? e2eLatencyS : (profile.slotsTotal != null ? `${profile.concurrentReq ?? 0}/${profile.slotsTotal}` : 'UNAVAIL')}
                unit={e2eLatencyS !== null ? 's' : ''}
              />
            </div>

            <HoverDetailPanel
              title="KV Cache Allocation"
              align="right"
              rows={[
                { label: 'Active Fill', value: kvCacheTokens !== null ? `${kvCacheTokens} tok` : '0 tok', tone: 'primary' },
                { label: 'Context Win', value: profile.contextSize != null ? `${profile.contextSize} tok` : 'UNAVAILABLE', tone: 'muted' },
                { label: 'Batch Size', value: profile.batchSize != null ? `${profile.batchSize}` : '—', tone: 'muted' },
              ]}
            >
              <CircularGauge
                value={profile.contextSize && kvCacheTokens !== null ? Math.min(100, Math.round((kvCacheTokens / profile.contextSize) * 100)) : 0}
                label="KV"
                size={48}
                strokeColor="#e4c4ff"
                valueText={profile.contextSize ? `${kvCacheTokens !== null ? Math.min(100, Math.round((kvCacheTokens / profile.contextSize) * 100)) : 0}%` : 'UNAVAIL'}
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
          inactive={!apiMetrics}
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('runtime-&-api')}
          drillLabel="API"
        >
          <div className="flex items-center gap-2">
            <div className="flex-1 grid grid-cols-3 gap-1.5 min-w-0">
              <MicroKpiCard
                label="REQ/S"
                value={apiRps ?? 'UNSUPP'}
                valueColor="text-primary"
                sparkData={apiRpsTrend.series}
                sparkColor={getTrendPalette(apiRpsTrend.direction, 'neutral').strokeColor}
              />
              <MicroKpiCard
                label="P95"
                value={apiP95Ms ?? 'UNSUPP'}
                unit={apiP95Ms !== null ? 'ms' : ''}
                sparkData={apiP95Trend.series}
                sparkColor={getTrendPalette(apiP95Trend.direction, 'lower-good').strokeColor}
              />
              <MicroKpiCard
                label="ERR%"
                value={apiErrPct ?? 'UNSUPP'}
                unit={apiErrPct !== null ? '%' : ''}
                valueColor={(apiErrPct ?? 0) > 0.25 ? 'text-error' : 'text-on-surface'}
                sparkData={apiErrTrend.series}
                sparkColor={getTrendPalette(apiErrTrend.direction, 'lower-good').strokeColor}
              />
            </div>

            <HoverDetailPanel
              title="Instrumented API & SSE"
              align="right"
              rows={[
                { label: 'Total Requests', value: apiMetrics ? String(apiMetrics.total_requests) : 'UNSUPPORTED', tone: 'primary' },
                { label: 'Active SSE', value: activeStreams !== null ? String(activeStreams) : 'UNSUPPORTED', tone: 'primary' },
                { label: '5XX Errors', value: apiMetrics ? String(apiMetrics.error_count) : 'UNSUPPORTED', tone: 'muted' },
              ]}
            >
              <CircularGauge
                value={activeStreams ?? 0}
                label="SSE"
                size={46}
                strokeColor="#00e5ff"
                valueText={activeStreams !== null ? String(activeStreams) : '—'}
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
          inactive={!profile.agents?.configured}
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('agents-&-workflows')}
          drillLabel="DAG"
        >
          <div className="grid grid-cols-2 gap-1.5">
            <MicroKpiCard
              label="ACTIVE PROCS"
              value={activeWorkloads !== null ? activeWorkloads : 'NOT CONFIGURED'}
              valueColor={profile.agents?.configured ? 'text-primary' : 'text-on-surface-variant'}
              sublabel={profile.agents?.configured ? 'LIVE' : 'NO ORCHESTRATOR'}
              hoverDetail={{
                title: 'Active Agent Fleet',
                rows: [
                  { label: 'Status', value: profile.agents?.status ?? 'NOT_CONFIGURED', tone: 'primary' },
                  { label: 'Orchestrator', value: profile.agents?.orchestrator ?? 'NONE', tone: 'muted' },
                ],
              }}
            />
            <MicroKpiCard
              label="ORCHESTRATOR"
              value={profile.agents?.configured ? 'LANGGRAPH' : 'NONE'}
              valueColor={profile.agents?.configured ? 'text-on-surface' : 'text-on-surface-variant'}
              sublabel={profile.agents?.orchestrator ? profile.agents.orchestrator.replace('LangGraph Dev ', '') : 'OFFLINE'}
              hoverDetail={{
                title: 'Agent Orchestrator',
                rows: [{ label: 'Endpoint', value: profile.agents?.orchestrator ?? 'NOT CONFIGURED', tone: 'primary' }],
              }}
            />
          </div>

          <div className="flex flex-col gap-1">
            {(profile.agents?.discovered_processes ?? []).slice(0, 3).map((proc) => (
              <div
                key={proc.pid}
                className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-2 font-mono-data text-[10px]"
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="w-1.5 h-1.5 rounded-full bg-primary-container shrink-0" />
                  <span className="text-on-surface font-bold truncate">{proc.name}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0 text-on-surface-variant">
                  <span>PID {proc.pid}</span>
                  <span className="text-primary">{Math.round(proc.ram_mb)} MB</span>
                </div>
              </div>
            ))}
            {(!profile.agents?.discovered_processes || profile.agents.discovered_processes.length === 0) && (
              <div className="bg-surface-container-lowest/85 rounded px-2 py-1.5 border border-outline-variant/15 font-mono-data text-[10px] text-on-surface-variant text-center">
                {profile.agents?.configured ? 'NO AGENT PROCESSES DETECTED' : 'ORCHESTRATOR NOT CONFIGURED'}
              </div>
            )}
          </div>
        </CockpitPanel>

        {/* C10–C12: Category 10 — Memory Retrieval (B0–B5) */}
        <CockpitPanel
          id="section-memory"
          code="10"
          title="Memory Retrieval (B0–B5)"
          icon="layers"
          accent="violet"
          inactive={!profile.memoryLayers?.available}
          colSpanClass="col-span-1 xl:col-span-3"
          onDrillDown={() => onNavigate('memory-b0-b5')}
          drillLabel="B0–B5"
        >
          <MiniHeatmap cells={memoryTierCells} columnsClass="grid-cols-6" />

          <div className="grid grid-cols-2 gap-1.5">
            <MicroKpiCard
              label="QUERY LAT"
              value={queryLatMs !== null ? queryLatMs : 'UNSUPP'}
              unit={queryLatMs !== null ? 'ms' : ''}
              valueColor="text-primary"
              sparkData={queryLatTrend.series}
              sparkColor={getTrendPalette(queryLatTrend.direction, 'lower-good').strokeColor}
            />
            <MicroKpiCard
              label={recallAt10 !== null ? 'RECALL@10' : 'INDEX SIZE'}
              value={recallAt10 !== null ? recallAt10.toFixed(2) : (profile.memoryLayers?.index_size_mb != null ? profile.memoryLayers.index_size_mb : 'UNSUPP')}
              unit={recallAt10 === null && profile.memoryLayers?.index_size_mb != null ? 'MB' : ''}
              valueColor="text-tertiary-container"
            />
          </div>

          <SegmentedStatusBar
            percent={profile.memoryLayers?.available ? 100 : 0}
            segments={12}
            label={
              profile.memoryLayers?.available
                ? `VAULT · ${profile.memoryLayers.document_count ?? 0} DOCS`
                : 'MEMORY INDEX'
            }
            rightText={
              profile.memoryLayers?.available
                ? `${profile.memoryLayers.vector_count ?? 0} VEC · LIVE`
                : 'UNSUPPORTED'
            }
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
                value={netRx !== null ? netRx : 'UNSUPP'}
                unit={netRx !== null ? 'Mb' : ''}
                valueColor="text-primary"
                sparkData={netRxTrend.series}
                sparkColor={getTrendPalette(netRxTrend.direction, 'neutral').strokeColor}
              />
              <MicroKpiCard
                label="NET TX"
                value={netTx !== null ? netTx : 'UNSUPP'}
                unit={netTx !== null ? 'Mb' : ''}
                sparkData={netTxTrend.series}
                sparkColor={getTrendPalette(netTxTrend.direction, 'neutral').strokeColor}
              />
            </div>

            <HoverDetailPanel
              title="OS Kernel & Paging"
              align="right"
              rows={[
                { label: 'OS Build', value: profile.osInfo?.build_number ? `${profile.osInfo.caption ?? 'Windows'} (${profile.osInfo.build_number})` : profile.osLabel, tone: 'primary' },
                { label: 'Pagefile Use', value: pagefilePct !== null ? `${pagefilePct}%` : 'UNSUPPORTED', tone: 'muted' },
                { label: 'Handles', value: profile.handleCount != null ? profile.handleCount.toLocaleString() : 'UNSUPPORTED', tone: 'muted' },
                { label: 'Ctx Switch', value: profile.cpuContextSwitchesSec != null ? `${profile.cpuContextSwitchesSec}/s` : 'UNSUPPORTED', tone: 'muted' },
              ]}
            >
              <CircularGauge
                value={pagefilePct ?? 0}
                label="PAGE"
                size={46}
                strokeColor="#adc6ff"
                valueText={pagefilePct !== null ? `${pagefilePct.toFixed(0)}%` : 'UNAVAIL'}
              />
            </HoverDetailPanel>
          </div>

          <div className="grid grid-cols-2 gap-1 font-mono-data text-[9.5px]">
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">NIC</span>
              <span className="text-primary">{Object.keys(profile.networkInterfaces ?? {}).join('+') || 'UNAVAIL'}</span>
            </div>
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">TCP</span>
              <span className="text-on-surface tabular-nums">
                {profile.tcpSummary?.established !== undefined ? `${profile.tcpSummary.established} ESTAB` : 'UNAVAIL'}
              </span>
            </div>
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">DNS</span>
              <span className="text-on-surface tabular-nums">
                {profile.dnsProbeMs != null ? `${profile.dnsProbeMs}ms · OK` : 'UNSUPPORTED'}
              </span>
            </div>
            <div className="bg-surface-container-lowest/90 rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1">
              <span className="text-on-surface-variant">FW</span>
              <span className="text-primary">
                {profile.firewall && Object.keys(profile.firewall).length > 0
                  ? `${Object.values(profile.firewall).filter(Boolean).length}/3 ON`
                  : 'UNSUPPORTED'}
              </span>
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
            <span>SCHED TASKS</span>
            <span className="text-primary truncate ml-1">
              {Array.isArray(profile.scheduledTasks) ? `${profile.scheduledTasks.length} MONITORED` : 'UNAVAIL'}
            </span>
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

          {/* Recorded Incident & Health Score Summary */}
          <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 flex flex-col gap-1">
            <div className="flex items-center justify-between font-mono-data text-[8.5px] text-on-surface-variant">
              <span className="uppercase">HEALTH BREAKDOWN &amp; RECORDED INCIDENTS</span>
              <span className="text-primary tabular-nums">{incidents.length} RECORDED</span>
            </div>
            {healthScores ? (
              <div className="grid grid-cols-3 gap-1.5 font-mono-data text-[9px]">
                <div className="bg-surface-container rounded px-1.5 py-1" title={`Hardware health score · Sensor coverage: ${healthScores.hardwareHealth.coveragePct}%`}>
                  <div className="text-on-surface-variant">HW SCORE</div>
                  <div className="text-on-surface font-bold">{healthScores.hardwareHealth.score ?? 'UNAVAIL'}</div>
                </div>
                <div className="bg-surface-container rounded px-1.5 py-1" title={`Monitoring health score · Sensor coverage: ${healthScores.monitoringHealth.coveragePct}%`}>
                  <div className="text-on-surface-variant">MON SCORE</div>
                  <div className="text-primary font-bold">{healthScores.monitoringHealth.score ?? 'UNAVAIL'}</div>
                </div>
                <div className="bg-surface-container rounded px-1.5 py-1" title={`Workload health score · Sensor coverage: ${healthScores.workloadHealth.coveragePct}%`}>
                  <div className="text-on-surface-variant">WL SCORE</div>
                  <div className="text-secondary font-bold">{healthScores.workloadHealth.score ?? 'UNAVAIL'}</div>
                </div>
              </div>
            ) : (
              <div className="font-mono-data text-[10px] text-on-surface-variant py-1">
                Health score breakdown UNAVAILABLE (collector offline)
              </div>
            )}
          </div>
        </CockpitPanel>

        {/* C9–C12: Category 15 — Correlation RCA Matrix & Live Incident Queue */}
        <CockpitPanel
          id="section-rca-incidents"
          code="15"
          title="Correlation RCA & Incident Queue"
          icon="crisis_alert"
          accent={activeCriticalCount > 0 ? 'error' : activeWarningCount > 0 ? 'violet' : 'cyan'}
          colSpanClass="col-span-1 xl:col-span-4"
          onDrillDown={() => onNavigate('alerts-&-incidents')}
          drillLabel={`Incidents (${activeCriticalCount + activeWarningCount})`}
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
