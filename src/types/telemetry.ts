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
export type DataQualityState =
  | 'LIVE'
  | 'STALE'
  | 'UNAVAILABLE'
  | 'ERROR'
  | 'UNKNOWN'
  | 'CALCULATED'
  | 'SIMULATED';

export interface CanonicalMetric<T = number> {
  metric: string;
  value: T | null;
  unit: string;
  source: string;
  source_timestamp: string | null;
  collector_timestamp: string | null;
  quality: DataQualityState;
  age_seconds: number | null;
  valid: boolean;
}

export interface MachineConnectivityState {
  z440Connectivity: 'ONLINE' | 'STALE' | 'OFFLINE';
  minipcConnectivity: 'ONLINE' | 'ERROR';
  collectorStatus: 'OPERATIONAL' | 'DEGRADED';
  telemetryFreshness: DataQualityState;
  clockSkewSec?: number | null;
}

export interface HealthScoreComponent {
  metric: string;
  weight: number;
  value: number | null;
  score: number | null;
  quality: DataQualityState;
}

export interface HealthScoreEntry {
  score: number | null;
  coveragePct: number;
  formula: string;
  missingMetrics: string[];
  components: HealthScoreComponent[];
}

export interface HealthScoreBreakdown {
  hardwareHealth: HealthScoreEntry;
  monitoringHealth: HealthScoreEntry;
  workloadHealth: HealthScoreEntry;
}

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
  perCorePct?: Array<number | null>;
  perCoreMhz?: number[];
  wddmDedicatedMb?: number | null;
  wddmSharedMb?: number | null;
  disks?: Array<{
    device_id: string;
    model: string;
    media_type: string;
    bus_type: string;
    capacity_gb: number | null;
    health_status: string;
    smart_supported: boolean;
    smart_status: string;
  }>;
  volumes?: Array<{
    drive: string;
    label: string;
    total_gb: number;
    free_gb: number;
    used_pct: number;
  }>;
  networkInterfaces?: Record<string, {
    name: string;
    interface_type: string;
    link_speed_mbps: number | null;
    down_mbps: number | null;
    up_mbps: number | null;
    rx_errors?: number;
    tx_errors?: number;
    quality?: DataQualityState;
  }>;
  services?: Record<string, {
    online: boolean;
    listening: boolean;
    port: number;
    pid: number | null;
    http_status: number | null;
    critical: boolean;
  }>;
  winServices?: { total?: number; running?: number; stopped?: number };
  processes?: Array<{ pid: number; name: string; cpu_sec: number; ram_mb: number }>;
  scheduledTasks?: Array<{ name: string; state: string; last_run: string | null; last_result: number | null }>;
  sensorSources?: Record<string, boolean>;
  inferenceState?: string;
  slotsTotal?: number | null;
  lifetimeGenTps?: number | null;
  lifetimePromptTps?: number | null;
  ollama?: { online: boolean; state: string; models: Array<{ name: string; size_mb: number; vram_mb: number }> };
  clockSkewSec?: number | null;
}
