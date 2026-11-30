export type NavSectionId =
  | 'master-command-centre'
  | 'hardware-&-thermal'
  | 'cpu-&-gpu'
  | 'storage-&-disk'
  | 'ai-inference'
  | 'runtime-&-api'
  | 'agents-&-workflows'
  | 'memory-b0-b5'
  | 'network-&-os'
  | 'apps-&-services'
  | 'baselines-&-history'
  | 'correlation-&-rca'
  | 'alerts-&-incidents';

export type MachineId = 'z440' | 'minipc';

export type TimeWindow = '15m' | '1h' | '6h' | '24h' | '7d';

/**
 * Canonical data-state semantics required across all telemetry surfaces.
 * Missing or unverified values must use 'UNAVAILABLE' and never render as 0 or healthy.
 */
export type DataQualityState = 'LIVE' | 'SIMULATED' | 'CALCULATED' | 'UNAVAILABLE' | 'STALE';

export interface MetricBaseline {
  mean: number;
  p95?: number;
  sigma?: number;
  windowLabel?: string;
}

export interface MetricThreshold {
  warning?: number;
  critical?: number;
  direction?: 'above' | 'below';
}

export interface TelemetryMetric<T = number> {
  metricId: string;
  name: string;
  value: T | null;
  unit: string;
  sourceId: string;
  machineId: MachineId;
  sampledAtIso: string;
  lastUpdatedIso: string;
  freshnessMs: number | null;
  quality: DataQualityState;
  baseline?: MetricBaseline;
  threshold?: MetricThreshold;
}

export interface NavItem {
  id: NavSectionId;
  label: string;
  icon: string;
}

export interface IncidentNote {
  author: string;
  time: string;
  text: string;
}

export interface IncidentMetric {
  label: string;
  value: string;
}

export interface IncidentItem {
  id: string;
  title: string;
  severity: 'critical' | 'warning' | 'info';
  status: 'active' | 'resolved';
  freshness: DataQualityState;
  sourceId: string;
  isDemoFixture: boolean;
  subsystem: string;
  timestamp: string;
  acknowledged: boolean;
  silenced: boolean;
  metrics: IncidentMetric[];
  rca: string;
  notes: IncidentNote[];
}

export interface StorageDriveSpec {
  id: string;
  name: string;
  role: string;
  capacityGb: number | null;
  interfaceLabel: string;
  quality: DataQualityState;
}

export interface MachineProfile {
  id: MachineId;
  name: string;
  shortName: string;
  verifiedInventory: boolean;
  quality: DataQualityState;
  sourceId: string;
  sampledAtIso: string;
  uptime: string;
  healthScore: number | null;
  cpuModel: string;
  cpuTopology: string;
  physicalCores: number | null;
  logicalProcessors: number | null;
  cpuUtil: number | null;
  cpuTemp: number | null;
  cpuPower: number | null;
  cpuTdp: number | null;
  cpuClock: number | null;
  gpuModel: string;
  gpuLoad: number | null;
  gpuVramUsed: number | null;
  gpuVramTotal: number | null;
  gpuTemp: number | null;
  gpuPower: number | null;
  gpuComputeLoad: number | null;
  gpuMemCtrlLoad: number | null;
  ramPct: number | null;
  ramFreeGb: number | null;
  ramUsedGb: number | null;
  ramTotalGb: number | null;
  ramSpec: string;
  storageUsedGb: number | null;
  storageTotalGb: number | null;
  storagePct: number | null;
  storageReadMbps: number | null;
  storageWriteMbps: number | null;
  storageLatMs: number | null;
  storageHealthPct: number | null;
  storageDrives: StorageDriveSpec[];
  activeModel: string;
  concurrentReq: number | null;
  tokensPerSec: number | null;
  promptEvalTps: number | null;
  ttftMs: number | null;
  e2eLatencyS: number | null;
  netRxMbps: number | null;
  netTxMbps: number | null;
  servicesUp: number | null;
  servicesTotal: number | null;
  osLabel: string;
}
