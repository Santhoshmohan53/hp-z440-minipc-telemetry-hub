import {
  DataQualityState,
  IncidentItem,
  MachineId,
  MachineProfile,
  NavItem,
  TelemetryMetric,
  TimeWindow,
} from '../types/telemetry';

export const NAV_ITEMS: NavItem[] = [
  { id: 'master-command-centre', label: 'Master Command Centre', icon: 'dashboard' },
  { id: 'hardware-&-thermal', label: 'Hardware & Thermal', icon: 'thermostat' },
  { id: 'cpu-&-gpu', label: 'CPU & GPU', icon: 'memory' },
  { id: 'storage-&-disk', label: 'Storage & Disk', icon: 'hard_drive' },
  { id: 'ai-inference', label: 'AI Inference', icon: 'neurology' },
  { id: 'runtime-&-api', label: 'Runtime & API', icon: 'api' },
  { id: 'agents-&-workflows', label: 'Agents & Workflows', icon: 'account_tree' },
  { id: 'memory-b0-b5', label: 'Memory B0-B5', icon: 'developer_board' },
  { id: 'network-&-os', label: 'Network & OS', icon: 'lan' },
  { id: 'apps-&-services', label: 'Apps & Services', icon: 'apps' },
  { id: 'baselines-&-history', label: 'Baselines & History', icon: 'history' },
  { id: 'correlation-&-rca', label: 'Correlation & RCA', icon: 'hub' },
  { id: 'alerts-&-incidents', label: 'Alerts & Incidents', icon: 'warning' },
];

export const DATA_QUALITY_META: Record<
  DataQualityState,
  { label: string; badgeClass: string; dotClass: string; description: string }
> = {
  LIVE: {
    label: 'LIVE',
    badgeClass: 'bg-primary-container/20 text-primary border border-primary/35',
    dotClass: 'bg-primary',
    description: 'Directly measured and current.',
  },
  DERIVED: {
    label: 'DERIVED',
    badgeClass: 'bg-tertiary-container/35 text-tertiary border border-tertiary/35',
    dotClass: 'bg-tertiary',
    description: 'Calculated from current measured inputs.',
  },
  STALE: {
    label: 'STALE',
    badgeClass: 'bg-[#ffb74d]/15 text-[#ffd180] border border-[#ffb74d]/40',
    dotClass: 'bg-[#ffb74d]',
    description: 'Previously measured but outside its freshness threshold.',
  },
  UNSUPPORTED: {
    label: 'UNSUPPORTED',
    badgeClass: 'bg-surface-container-highest text-on-surface-variant border border-outline-variant/45',
    dotClass: 'bg-on-surface-variant',
    description: 'Source hardware or API cannot provide this metric.',
  },
  NOT_CONFIGURED: {
    label: 'NOT CONFIGURED',
    badgeClass: 'bg-surface-container-highest text-on-surface-variant border border-outline-variant/45',
    dotClass: 'bg-on-surface-variant',
    description: 'Required integration is not configured.',
  },
  ERROR: {
    label: 'ERROR',
    badgeClass: 'bg-error-container/25 text-error border border-error/40',
    dotClass: 'bg-error',
    description: 'Collection attempted but failed.',
  },
  WARMUP: {
    label: 'WARMUP',
    badgeClass: 'bg-[#ffb74d]/15 text-[#ffd180] border border-[#ffb74d]/40',
    dotClass: 'bg-[#ffb74d]',
    description: 'Insufficient valid baseline samples.',
  },
  NOT_RUNNING: {
    label: 'NOT RUNNING',
    badgeClass: 'bg-surface-container-highest text-on-surface-variant border border-outline-variant/45',
    dotClass: 'bg-on-surface-variant',
    description: 'The monitored application or service is stopped.',
  },
  SIMULATED: {
    label: 'SIMULATED',
    badgeClass: 'bg-secondary-container/35 text-secondary border border-secondary/35',
    dotClass: 'bg-secondary',
    description: 'Static or playback demonstration fixture; not a live hardware reading.',
  },
  CALCULATED: {
    label: 'DERIVED',
    badgeClass: 'bg-tertiary-container/35 text-tertiary border border-tertiary/35',
    dotClass: 'bg-tertiary',
    description: 'Calculated from current measured inputs.',
  },
  UNAVAILABLE: {
    label: 'UNSUPPORTED',
    badgeClass: 'bg-surface-container-highest text-on-surface-variant border border-outline-variant/45',
    dotClass: 'bg-on-surface-variant',
    description: 'Unverified or missing telemetry; never coerced to zero or healthy.',
  },
  UNKNOWN: {
    label: 'UNKNOWN',
    badgeClass: 'bg-surface-container-highest text-on-surface-variant border border-outline-variant/45',
    dotClass: 'bg-on-surface-variant',
    description: 'No reliable measurement available.',
  },
};

export function formatMetricValue(
  value: number | null | undefined,
  unit = '',
  decimals = 1,
  fallback = 'UNSUPPORTED',
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  const formatted = decimals === 0 ? String(Math.round(value)) : value.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatContractDisplay(
  quality: DataQualityState,
  valueText?: string | null,
  timestampIso?: string | null,
  coveragePct?: number | null,
): string {
  if (quality === 'LIVE') return valueText ? `LIVE · ${valueText}` : 'LIVE';
  if (quality === 'DERIVED' || quality === 'CALCULATED') return valueText ? `DERIVED · ${valueText}` : 'DERIVED';
  if (quality === 'STALE') {
    const t = timestampIso ? new Date(timestampIso).toLocaleTimeString('en-GB', { hour12: false }) : 'UNKNOWN';
    return `STALE · Last update ${t}`;
  }
  if (quality === 'WARMUP') {
    return coveragePct != null ? `WARMUP · ${coveragePct.toFixed(1)}% coverage` : 'WARMUP';
  }
  if (quality === 'NOT_CONFIGURED') return 'NOT CONFIGURED';
  if (quality === 'NOT_RUNNING') return 'NOT RUNNING';
  if (quality === 'ERROR') return 'ERROR';
  return 'UNSUPPORTED';
}

const DEMO_SAMPLE_ISO = '2026-12-01T00:00:00.000Z';

export const MACHINE_PROFILES: Record<MachineId, MachineProfile> = {
  z440: {
    id: 'z440',
    name: 'HP Z440 Workstation',
    shortName: 'HP-Z440-WS',
    verifiedInventory: true,
    quality: 'UNAVAILABLE',
    sourceId: 'offline-z440',
    sampledAtIso: DEMO_SAMPLE_ISO,
    uptime: 'OFFLINE',
    healthScore: null,
    cpuModel: 'Intel Xeon E5-1650 v4',
    cpuTopology: '6C / 12T',
    physicalCores: 6,
    logicalProcessors: 12,
    cpuUtil: null,
    cpuTemp: null,
    cpuPower: null,
    cpuTdp: null,
    cpuClock: null,
    gpuModel: 'NVIDIA Quadro P400',
    gpuLoad: null,
    gpuVramUsed: null,
    gpuVramTotal: null,
    gpuTemp: null,
    gpuPower: null,
    gpuComputeLoad: null,
    gpuMemCtrlLoad: null,
    ramPct: null,
    ramFreeGb: null,
    ramUsedGb: null,
    ramTotalGb: null,
    ramSpec: 'DDR4 ECC',
    storageUsedGb: null,
    storageTotalGb: null,
    storagePct: null,
    storageReadMbps: null,
    storageWriteMbps: null,
    storageLatMs: null,
    storageHealthPct: null,
    storageDrives: [],
    activeModel: null,
    concurrentReq: null,
    tokensPerSec: null,
    promptEvalTps: null,
    ttftMs: null,
    e2eLatencyS: null,
    netRxMbps: null,
    netTxMbps: null,
    servicesUp: null,
    servicesTotal: null,
    osLabel: 'WINDOWS 11 PRO',
  },
  minipc: {
    id: 'minipc',
    name: 'MiniPC Hub',
    shortName: 'MINIPC-HUB-01',
    verifiedInventory: false,
    quality: 'UNAVAILABLE',
    sourceId: 'unverified-host-minipc',
    sampledAtIso: DEMO_SAMPLE_ISO,
    uptime: 'UNAVAILABLE',
    healthScore: null,
    cpuModel: 'UNAVAILABLE (UNVERIFIED)',
    cpuTopology: 'UNAVAILABLE',
    physicalCores: null,
    logicalProcessors: null,
    cpuUtil: null,
    cpuTemp: null,
    cpuPower: null,
    cpuTdp: null,
    cpuClock: null,
    gpuModel: 'UNAVAILABLE (UNVERIFIED)',
    gpuLoad: null,
    gpuVramUsed: null,
    gpuVramTotal: null,
    gpuTemp: null,
    gpuPower: null,
    gpuComputeLoad: null,
    gpuMemCtrlLoad: null,
    ramPct: null,
    ramFreeGb: null,
    ramUsedGb: null,
    ramTotalGb: null,
    ramSpec: 'UNAVAILABLE',
    storageUsedGb: null,
    storageTotalGb: null,
    storagePct: null,
    storageReadMbps: null,
    storageWriteMbps: null,
    storageLatMs: null,
    storageHealthPct: null,
    storageDrives: [],
    activeModel: 'UNAVAILABLE',
    concurrentReq: null,
    tokensPerSec: null,
    promptEvalTps: null,
    ttftMs: null,
    e2eLatencyS: null,
    netRxMbps: null,
    netTxMbps: null,
    servicesUp: null,
    servicesTotal: null,
    osLabel: 'UNAVAILABLE',
  },
};

export const TIME_WINDOW_MULTIPLIER: Record<TimeWindow, number> = {
  '15m': 0.96,
  '1h': 1.0,
  '6h': 1.04,
  '24h': 0.92,
  '7d': 0.88,
};

/**
 * Empty by default under Strict Epistemic Honesty: incidents are populated
 * only from live collector alerts so offline states never fabricate alarms.
 */
export const INITIAL_INCIDENTS: IncidentItem[] = [];

export function buildDemoMetricsSnapshot(machine: MachineId): TelemetryMetric[] {
  const p = MACHINE_PROFILES[machine];
  const nowIso = DEMO_SAMPLE_ISO;
  return [
    {
      metricId: 'cpu.utilization',
      name: 'CPU Package Utilization',
      value: p.cpuUtil,
      unit: '%',
      sourceId: p.sourceId,
      machineId: machine,
      sampledAtIso: nowIso,
      lastUpdatedIso: nowIso,
      freshnessMs: p.verifiedInventory ? 2000 : null,
      quality: p.quality,
      baseline: { mean: 38.0, p95: 72.0, windowLabel: '24h' },
      threshold: { warning: 80, critical: 92, direction: 'above' },
    },
    {
      metricId: 'gpu.vram.used',
      name: 'GPU VRAM Allocated',
      value: p.gpuVramUsed,
      unit: 'GB',
      sourceId: p.sourceId,
      machineId: machine,
      sampledAtIso: nowIso,
      lastUpdatedIso: nowIso,
      freshnessMs: p.verifiedInventory ? 2000 : null,
      quality: p.quality,
      threshold: { warning: 1.6, critical: 1.9, direction: 'above' },
    },
    {
      metricId: 'ram.utilization',
      name: 'System RAM Utilization',
      value: p.ramPct,
      unit: '%',
      sourceId: p.sourceId,
      machineId: machine,
      sampledAtIso: nowIso,
      lastUpdatedIso: nowIso,
      freshnessMs: p.verifiedInventory ? 2000 : null,
      quality: p.quality,
      threshold: { warning: 82, critical: 94, direction: 'above' },
    },
    {
      metricId: 'storage.latency',
      name: 'Primary Storage Latency',
      value: p.storageLatMs,
      unit: 'ms',
      sourceId: p.sourceId,
      machineId: machine,
      sampledAtIso: nowIso,
      lastUpdatedIso: nowIso,
      freshnessMs: p.verifiedInventory ? 2000 : null,
      quality: p.quality,
      threshold: { warning: 5.0, critical: 15.0, direction: 'above' },
    },
  ];
}
