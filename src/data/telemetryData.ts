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
    description: 'Measured directly from an active backend collector.',
  },
  SIMULATED: {
    label: 'SIMULATED',
    badgeClass: 'bg-secondary-container/35 text-secondary border border-secondary/35',
    dotClass: 'bg-secondary',
    description: 'Static or playback demonstration fixture; not a live hardware reading.',
  },
  CALCULATED: {
    label: 'CALCULATED',
    badgeClass: 'bg-tertiary-container/35 text-tertiary border border-tertiary/35',
    dotClass: 'bg-tertiary',
    description: 'Derived from demonstration metrics or rolling baseline formulas.',
  },
  STALE: {
    label: 'STALE',
    badgeClass: 'bg-[#ffb74d]/15 text-[#ffd180] border border-[#ffb74d]/40',
    dotClass: 'bg-[#ffb74d]',
    description: 'Sample age exceeded freshness threshold.',
  },
  UNAVAILABLE: {
    label: 'UNAVAILABLE',
    badgeClass: 'bg-surface-container-highest text-on-surface-variant border border-outline-variant/45',
    dotClass: 'bg-on-surface-variant',
    description: 'Unverified or missing telemetry; never coerced to zero or healthy.',
  },
};

export function formatMetricValue(
  value: number | null | undefined,
  unit = '',
  decimals = 1,
): string {
  if (value === null || value === undefined || !Number.isFinite(value)) {
    return 'UNAVAILABLE';
  }
  const formatted = decimals === 0 ? String(Math.round(value)) : value.toFixed(decimals);
  return unit ? `${formatted} ${unit}` : formatted;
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
    cpuTdp: 140,
    cpuClock: null,
    gpuModel: 'NVIDIA Quadro P400',
    gpuLoad: null,
    gpuVramUsed: null,
    gpuVramTotal: 2.0,
    gpuTemp: null,
    gpuPower: null,
    gpuComputeLoad: null,
    gpuMemCtrlLoad: null,
    ramPct: null,
    ramFreeGb: null,
    ramUsedGb: null,
    ramTotalGb: 32,
    ramSpec: 'QUAD · ECC DDR4-2133',
    storageUsedGb: null,
    storageTotalGb: 640,
    storagePct: null,
    storageReadMbps: null,
    storageWriteMbps: null,
    storageLatMs: null,
    storageHealthPct: null,
    storageDrives: [
      {
        id: 'disk-os',
        name: 'SanDisk 512GB OS Drive',
        role: 'OS (C:)',
        capacityGb: 512,
        interfaceLabel: 'SATA / AHCI',
        quality: 'UNAVAILABLE',
      },
      {
        id: 'disk-backup',
        name: 'Kingston 128GB Backup Drive',
        role: 'BACKUP (D:)',
        capacityGb: 128,
        interfaceLabel: 'SATA / AHCI',
        quality: 'UNAVAILABLE',
      },
    ],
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
