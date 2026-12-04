import React, { useState } from 'react';
import type { LiveBaselinesPayload, LiveHistoryPayload } from '../App';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface BaselinesHistoryViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  liveBaselines?: LiveBaselinesPayload | null;
  liveHistory?: LiveHistoryPayload | null;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type MetricKey = 'cpu' | 'gpu' | 'ram' | 'nvme';
type AnomalyFilter = 'all' | 'critical' | 'live';

const METRIC_SERIES: Record<
  MetricKey,
  {
    label: string;
    title: string;
    mean: string;
    p95: string;
    peak: string;
    livePath: string;
  }
> = {
  cpu: {
    label: 'CPU Load',
    title: 'MULTI-METRIC TIME-SERIES // CPU LOAD VS 7-DAY BASELINE',
    mean: '48.2%',
    p95: '72.6%',
    peak: '+1.42σ',
    livePath:
      'M0,145 L60,138 L120,142 L180,128 L240,118 L300,124 L360,108 L420,96 L480,102 L540,84 L600,68 L660,74 L720,58 L800,52',
  },
  gpu: {
    label: 'GPU VRAM',
    title: 'MULTI-METRIC TIME-SERIES // GPU VRAM VS 7-DAY BASELINE',
    mean: '14.1 GB',
    p95: '19.8 GB',
    peak: '+2.84σ',
    livePath:
      'M0,160 L60,155 L120,148 L180,150 L240,135 L300,115 L360,92 L420,88 L480,72 L540,56 L600,38 L660,42 L720,30 L800,26',
  },
  ram: {
    label: 'ECC RAM',
    title: 'MULTI-METRIC TIME-SERIES // ECC RAM BANDWIDTH VS 7-DAY BASELINE',
    mean: '44.6 GB/s',
    p95: '58.0 GB/s',
    peak: '-0.38σ',
    livePath:
      'M0,110 L60,115 L120,108 L180,118 L240,122 L300,116 L360,124 L420,120 L480,126 L540,118 L600,122 L660,115 L720,119 L800,114',
  },
  nvme: {
    label: 'NVMe IOPS',
    title: 'MULTI-METRIC TIME-SERIES // NVME IOPS VS 7-DAY BASELINE',
    mean: '17.9k',
    p95: '26.4k',
    peak: '+0.15σ',
    livePath:
      'M0,130 L60,125 L120,132 L180,120 L240,128 L300,115 L360,122 L420,118 L480,112 L540,120 L600,114 L660,118 L720,110 L800,112',
  },
};

const ANOMALY_EVENTS = [
  {
    timestamp: '14:22:08 UTC',
    node: 'HP Z440',
    nodeColor: 'text-primary',
    metric: 'GPU VRAM',
    deviation: '+2.84σ',
    devClass: 'bg-error-container text-on-error-container',
    freshness: 'INACTIVE',
    freshnessKey: 'live' as const,
    freshClass: 'bg-primary-container text-on-primary-container',
    severity: 'critical' as const,
    context: 'Llama-3-70B-Q4KV cache allocation spike',
  },
  {
    timestamp: '09:14:51 UTC',
    node: 'MINIPC HUB',
    nodeColor: 'text-secondary',
    metric: 'NET RX',
    deviation: '+2.12σ',
    devClass: 'bg-surface-container-high text-tertiary-container',
    freshness: 'CALCULATED',
    freshnessKey: 'calculated' as const,
    freshClass: 'bg-tertiary-container text-on-tertiary-container',
    severity: 'warning' as const,
    context: 'Scheduled telemetry snapshot sync',
  },
  {
    timestamp: 'YESTERDAY 23:05',
    node: 'HP Z440',
    nodeColor: 'text-primary',
    metric: 'NVME IOPS',
    deviation: '+3.18σ',
    devClass: 'bg-error-container text-on-error-container',
    freshness: 'CALCULATED',
    freshnessKey: 'calculated' as const,
    freshClass: 'bg-tertiary-container text-on-tertiary-container',
    severity: 'critical' as const,
    context: 'Vector DB compaction & checkpoint',
  },
  {
    timestamp: '2D AGO 16:40',
    node: 'HP Z440',
    nodeColor: 'text-primary',
    metric: 'CPU TEMP',
    deviation: '+1.95σ',
    devClass: 'bg-surface-container-high text-primary',
    freshness: 'CALCULATED',
    freshnessKey: 'calculated' as const,
    freshClass: 'bg-tertiary-container text-on-tertiary-container',
    severity: 'warning' as const,
    context: 'Sustained 12-thread compile burst',
  },
];

export const BaselinesHistoryView: React.FC<BaselinesHistoryViewProps> = ({
  profile,
  liveConnected = false,
  liveBaselines = null,
  liveHistory = null,
  timeWindow,
}) => {
  const [selectedMetric, setSelectedMetric] = useState<MetricKey>('cpu');
  const [anomalyFilter, setAnomalyFilter] = useState<AnomalyFilter>('all');
  const [imgError, setImgError] = useState(false);

  const activeSeries = METRIC_SERIES[selectedMetric];
  const cpuBase = liveBaselines?.metrics?.find((m) => m.label === 'CPU');
  const cpuVal = profile?.cpuUtil !== null && profile?.cpuUtil !== undefined
    ? profile.cpuUtil.toFixed(1)
    : (cpuBase?.current !== null && cpuBase?.current !== undefined ? cpuBase.current.toFixed(1) : 'UNAVAIL');

  const visibleAnomalies = ANOMALY_EVENTS.filter((row) => {
    if (anomalyFilter === 'critical') return row.severity === 'critical';
    if (anomalyFilter === 'live') return row.freshnessKey === 'live';
    return true;
  });

  return (
    <div className="flex flex-col gap-space-lg py-space-lg">
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono-data text-[11px] text-on-surface-variant">
        <span>
          {liveHistory
            ? `${Math.round(liveHistory.requested_window_sec / 60)}m requested | ${Math.round(liveHistory.actual_covered_sec / 60)}m actual coverage (${liveHistory.coverage_pct}%) · ${liveHistory.sample_count}/${liveHistory.expected_samples} samples`
            : `History window (${timeWindow}) — awaiting collector DB response`}
        </span>
        <span className={`px-2 py-0.5 rounded font-badge-caps text-[9px] uppercase ${liveConnected && liveBaselines?.ready ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container-high text-on-surface-variant'}`}>
          {liveBaselines?.ready
            ? `BASELINE READY (${liveBaselines.coverage_pct ?? 0}%)`
            : `BASELINE WARMING (${liveBaselines?.sample_count ?? 0}/${liveBaselines?.min_required_samples ?? '—'} · ${liveBaselines?.coverage_pct ?? 0}%)`}
        </span>
      </div>
      {/* Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl p-space-lg shadow-md">
        <div className="flex flex-col gap-space-xs min-w-0">
          <div className="flex items-center gap-space-sm">
            <h1 className="font-panel-heading text-panel-heading uppercase text-primary-container">
              SECTOR 10 // BASELINES &amp; HISTORY
            </h1>
            <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
              INACTIVE
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-tertiary-container text-on-tertiary-container font-badge-caps text-badge-caps uppercase">
              CALCULATED 7D
            </span>
          </div>
          <p className="font-body-base text-body-base text-on-surface-variant truncate">
            Rolling 7-day statistical baselines, sigma deviation envelopes, and cross-node hardware comparisons.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <div className="flex items-center bg-surface-container-lowest rounded-lg p-space-xs gap-space-xs">
            {(Object.keys(METRIC_SERIES) as MetricKey[]).map((key) => {
              const active = selectedMetric === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setSelectedMetric(key)}
                  className={`px-space-md py-space-xs rounded-lg font-button-label text-button-label transition-all cursor-pointer ${
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                  }`}
                >
                  {METRIC_SERIES[key].label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center bg-surface-container-lowest rounded-lg p-space-xs gap-space-xs">
            <span className="material-symbols-outlined text-[16px] text-on-surface-variant pl-space-xs">tune</span>
            <span className="font-mono-data text-mono-data text-on-surface pr-space-sm">BAND: ±2.0σ</span>
          </div>
        </div>
      </div>

      {/* 4 Sigma KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="relative overflow-hidden bg-surface-container rounded-xl shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-sm">
            <div className="flex items-center justify-between">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                CPU UTILIZATION σ
              </span>
              <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
                +1.42σ
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-space-sm">
              <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
                {cpuVal}%
              </span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">BASE 48.2%</span>
            </div>
            <div className="w-full h-10 text-primary-container">
              <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 200 40">
                <path
                  d="M0,30 L25,28 L50,24 L75,26 L100,19 L125,21 L150,14 L175,16 L200,10"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M0,26 L200,26"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="4 4"
                  strokeOpacity="0.3"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
            <div className="flex items-center justify-between pt-space-xs">
              <span className="font-mono-data text-mono-data text-on-surface-variant">P92.2 PERCENTILE</span>
              <span className="font-badge-caps text-badge-caps text-primary-container">NOMINAL</span>
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-error via-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-sm">
            <div className="flex items-center justify-between">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                GPU VRAM PRESSURE σ
              </span>
              <span className="px-space-sm py-space-xs rounded-full bg-error-container text-on-error-container font-badge-caps text-badge-caps uppercase">
                +2.84σ
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-space-sm">
              <span className="font-kpi-value-hero text-kpi-value-hero text-error tabular-nums">21.4 GB</span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">BASE 14.1 GB</span>
            </div>
            <div className="w-full h-10 text-error">
              <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 200 40">
                <path
                  d="M0,32 L30,30 L60,29 L90,25 L120,22 L150,12 L180,8 L200,6"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M0,24 L200,24"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="4 4"
                  strokeOpacity="0.3"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
            <div className="flex items-center justify-between pt-space-xs">
              <span className="font-mono-data text-mono-data text-on-surface-variant">P99.7 ANOMALY</span>
              <span className="font-badge-caps text-badge-caps text-error">ELEVATED</span>
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-sm">
            <div className="flex items-center justify-between">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                ECC RAM BANDWIDTH σ
              </span>
              <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-secondary font-badge-caps text-badge-caps uppercase">
                -0.38σ
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-space-sm">
              <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">42.1 GB/s</span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">BASE 44.6 GB/s</span>
            </div>
            <div className="w-full h-10 text-secondary">
              <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 200 40">
                <path
                  d="M0,18 L30,20 L60,16 L90,22 L120,21 L150,24 L180,22 L200,23"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M0,20 L200,20"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="4 4"
                  strokeOpacity="0.3"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
            <div className="flex items-center justify-between pt-space-xs">
              <span className="font-mono-data text-mono-data text-on-surface-variant">P35.2 PERCENTILE</span>
              <span className="font-badge-caps text-badge-caps text-secondary">OPTIMAL</span>
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-sm">
            <div className="flex items-center justify-between">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                NVME QUEUE DEPTH σ
              </span>
              <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
                +0.15σ
              </span>
            </div>
            <div className="flex items-baseline justify-between gap-space-sm">
              <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">18.4k</span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">BASE 17.9k</span>
            </div>
            <div className="w-full h-10 text-tertiary-container">
              <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 200 40">
                <path
                  d="M0,22 L35,24 L70,19 L105,21 L140,18 L175,22 L200,20"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                />
                <path
                  d="M0,21 L200,21"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="4 4"
                  strokeOpacity="0.3"
                  strokeWidth="1.5"
                />
              </svg>
            </div>
            <div className="flex items-center justify-between pt-space-xs">
              <span className="font-mono-data text-mono-data text-on-surface-variant">P56.0 PERCENTILE</span>
              <span className="font-badge-caps text-badge-caps text-primary-container">NOMINAL</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Chart + Machine-to-Machine */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter">
        <div className="lg:col-span-8 relative overflow-hidden bg-surface-container rounded-xl shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex flex-wrap items-center justify-between gap-space-sm">
              <div className="flex flex-col gap-space-xs">
                <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  {activeSeries.title}
                </span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">
                  WINDOW: {timeWindow.toUpperCase()} ROLLING • CONFIDENCE ENVELOPE: ±2.0σ
                </span>
              </div>
              <div className="flex items-center gap-space-md">
                <div className="flex items-center gap-space-xs">
                  <span className="w-3 h-0.5 bg-primary-container inline-block" />
                  <span className="font-badge-caps text-badge-caps text-primary-container">CURRENT (INACTIVE)</span>
                </div>
                <div className="flex items-center gap-space-xs">
                  <span className="w-3 h-0.5 bg-tertiary-container inline-block" />
                  <span className="font-badge-caps text-badge-caps text-tertiary-container">7D BASELINE (CALC)</span>
                </div>
              </div>
            </div>

            <div className="relative w-full h-64 bg-surface-container-lowest rounded-lg p-space-md flex flex-col justify-between">
              <svg className="w-full h-full" preserveAspectRatio="none" viewBox="0 0 800 200">
                <defs>
                  <linearGradient id="liveGradBaseline" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <g className="text-on-surface-variant" stroke="currentColor" strokeOpacity="0.12" strokeWidth="1">
                  <line x1="0" x2="800" y1="40" y2="40" />
                  <line x1="0" x2="800" y1="90" y2="90" />
                  <line x1="0" x2="800" y1="140" y2="140" />
                  <line x1="0" x2="800" y1="185" y2="185" />
                </g>
                <path
                  className="text-tertiary-container"
                  d="M0,120 Q100,110 200,115 T400,105 T600,118 T800,108 L800,148 Q600,158 400,145 T200,155 T0,160 Z"
                  fill="currentColor"
                  fillOpacity="0.08"
                />
                <path
                  className="text-tertiary-container"
                  d="M0,140 Q100,130 200,135 T400,125 T600,138 T800,128"
                  fill="none"
                  stroke="currentColor"
                  strokeDasharray="6 4"
                  strokeWidth="2"
                />
                <path
                  className="text-primary-container"
                  d={`${activeSeries.livePath} L800,200 L0,200 Z`}
                  fill="url(#liveGradBaseline)"
                />
                <path
                  className="text-primary-container"
                  d={activeSeries.livePath}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                />
                <circle className="text-error" cx="600" cy="68" fill="currentColor" r="5" />
                <circle className="text-primary-container" cx="800" cy="52" fill="currentColor" r="4" />
              </svg>
              <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant pt-space-xs">
                <span>00:00</span>
                <span>04:00</span>
                <span>08:00</span>
                <span>12:00</span>
                <span>16:00</span>
                <span>20:00</span>
                <span className="text-primary-container">NOW</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-space-sm">
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">7D MEAN</span>
                <span className="font-kpi-value text-kpi-value text-on-surface tabular-nums">
                  {activeSeries.mean}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  7D P95 CEILING
                </span>
                <span className="font-kpi-value text-kpi-value text-tertiary-container tabular-nums">
                  {activeSeries.p95}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  PEAK DEVIATION
                </span>
                <span className="font-kpi-value text-kpi-value text-error tabular-nums">
                  {activeSeries.peak}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Machine-to-Machine Card */}
        <div className="lg:col-span-4 relative overflow-hidden bg-surface-container rounded-xl shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md h-full justify-between">
            <div className="flex items-center justify-between">
              <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
                MACHINE-TO-MACHINE
              </span>
              <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
                Z440 VS MINIPC
              </span>
            </div>

            <div className="relative w-full h-32 rounded-lg overflow-hidden bg-surface-container-lowest">
              {!imgError ? (
                <img
                  src="/src/assets/images/z440_minipc_cluster_1796056050846.jpg"
                  alt="HP Z440 workstation and MiniPC Hub compute node side by side"
                  referrerPolicy="no-referrer"
                  onError={() => setImgError(true)}
                  className="w-full h-full object-cover opacity-80"
                />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-surface-container-low via-surface-container-lowest to-surface-container text-primary/40">
                  <span className="material-symbols-outlined text-[40px]">dns</span>
                </div>
              )}
              <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest via-transparent to-transparent" />
              <div className="absolute bottom-2 left-3 right-3 flex items-center justify-between">
                <span className="font-mono-data text-mono-data text-primary">HP Z440 (PRIMARY)</span>
                <span className="font-mono-data text-mono-data text-secondary">MINIPC HUB (EDGE)</span>
              </div>
            </div>

            <div className="flex flex-col gap-space-sm">
              {[
                { label: 'CPU LOAD', left: '64.8%', right: '31.2%', leftPct: 64.8, rightPct: 31.2 },
                { label: 'THERMAL HEADROOM', left: '62°C', right: '54°C', leftPct: 62, rightPct: 38 },
                { label: 'INFERENCE LATENCY', left: '18ms', right: '44ms', leftPct: 28, rightPct: 68 },
                { label: 'POWER DRAW', left: '284W', right: '42W', leftPct: 82, rightPct: 14 },
              ].map((bar) => (
                <div key={bar.label} className="flex flex-col gap-space-xs">
                  <div className="flex justify-between font-mono-data text-mono-data">
                    <span className="text-on-surface-variant">{bar.label}</span>
                    <span>
                      <span className="text-primary-container">{bar.left}</span> /{' '}
                      <span className="text-secondary">{bar.right}</span>
                    </span>
                  </div>
                  <div className="w-full h-2 bg-surface-container-lowest rounded-full overflow-hidden flex gap-0.5">
                    <div className="h-full bg-primary-container rounded-l-full" style={{ width: `${bar.leftPct}%` }} />
                    <div
                      className="h-full bg-secondary-container rounded-r-full"
                      style={{ width: `${bar.rightPct}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Historical Anomaly Timeline */}
      <div className="relative overflow-hidden bg-surface-container rounded-xl shadow-md flex flex-col">
        <div className="h-0.5 w-full bg-gradient-to-r from-error via-primary-container to-transparent" />
        <div className="p-space-lg flex flex-col gap-space-md">
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
                HISTORICAL ANOMALY TIMELINE
              </span>
              <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                LAST 7 DAYS
              </span>
            </div>
            <div className="flex items-center bg-surface-container-lowest rounded-lg p-space-xs gap-space-xs">
              {[
                { id: 'all' as AnomalyFilter, label: 'All Events' },
                { id: 'critical' as AnomalyFilter, label: '>2.5σ Critical' },
                { id: 'live' as AnomalyFilter, label: 'LIVE Only' },
              ].map((btn) => {
                const active = anomalyFilter === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setAnomalyFilter(btn.id)}
                    className={`px-space-sm py-space-xs rounded font-button-label text-button-label transition-all cursor-pointer ${
                      active
                        ? 'bg-secondary-container text-on-secondary-container'
                        : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-surface-container-high text-on-surface-variant font-kpi-label text-kpi-label uppercase">
                  <th className="p-space-sm rounded-l-lg">TIMESTAMP</th>
                  <th className="p-space-sm">NODE</th>
                  <th className="p-space-sm">METRIC</th>
                  <th className="p-space-sm">DEVIATION</th>
                  <th className="p-space-sm">FRESHNESS</th>
                  <th className="p-space-sm rounded-r-lg">ROOT CAUSE / CONTEXT</th>
                </tr>
              </thead>
              <tbody className="font-mono-data text-mono-data">
                {visibleAnomalies.map((row) => (
                  <tr key={`${row.timestamp}-${row.metric}`} className="hover:bg-surface-container-high transition-colors">
                    <td className="p-space-sm text-on-surface tabular-nums">{row.timestamp}</td>
                    <td className={`p-space-sm ${row.nodeColor}`}>{row.node}</td>
                    <td className="p-space-sm text-on-surface">{row.metric}</td>
                    <td className="p-space-sm">
                      <span className={`px-space-sm py-space-xs rounded-full font-badge-caps text-badge-caps ${row.devClass}`}>
                        {row.deviation}
                      </span>
                    </td>
                    <td className="p-space-sm">
                      <span className={`px-space-sm py-space-xs rounded-full font-badge-caps text-badge-caps ${row.freshClass}`}>
                        {row.freshness}
                      </span>
                    </td>
                    <td className="p-space-sm text-on-surface-variant">{row.context}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
