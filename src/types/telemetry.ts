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
  | 'DERIVED'
  | 'STALE'
  | 'UNSUPPORTED'
  | 'NOT_CONFIGURED'
  | 'ERROR'
  | 'WARMUP'
  | 'NOT_RUNNING'
  | 'UNAVAILABLE'
  | 'UNKNOWN'
  | 'CALCULATED'
  | 'SIMULATED';

export interface ContractField<T = number | string> {
  value: T | null;
  unit: string;
  source: string;
  quality: DataQualityState;
  timestamp: string | null;
  reason?: string | null;
}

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
  cpuTjMaxC?: number | null;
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
  activeModel: string | null;
  concurrentReq: number | null;
  tokensPerSec: number | null;
  promptEvalTps: number | null;
  ttftMs: number | null;
  e2eLatencyS: number | null;
  netRxMbps: number | null;
  netTxMbps: number | null;
  servicesUp: number | null;
  servicesTotal: number | null;
  servicesCriticalUp?: number | null;
  servicesCriticalTotal?: number | null;
  servicesOptionalUp?: number | null;
  servicesOptionalTotal?: number | null;
  offlineCriticalServices?: string[];
  offlineOptionalServices?: string[];
  osLabel: string;
  collectorTimestampIso?: string | null;
  cpuBaseMhz?: number | null;
  cpuVcore?: number | null;
  cpuFanRpm?: number | null;
  sysFanRpm?: number | null;
  vrmTemp?: number | null;
  pchTemp?: number | null;
  psuPower?: number | null;
  discoveredSensors?: Array<{
    sensor: string;
    label: string;
    value: number;
    unit: string;
    type: number;
    source: string;
  }>;
  hwinfoLastOkIso?: string | null;
  hwinfoError?: string | null;
  cpuInterruptRate?: number | null;
  cpuContextSwitchesSec?: number | null;
  cpuQueueLen?: number | null;
  perCorePct?: Array<number | null>;
  perCoreMhz?: number[];
  gpuDriverVersion?: string | null;
  gpuPciBusId?: string | null;
  gpuPciVendorId?: string | null;
  gpuPciDeviceId?: string | null;
  gpuPowerSupported?: boolean;
  gpuPcieGenCurrent?: number | null;
  gpuPcieWidthCurrent?: number | null;
  gpuPcieGenMax?: number | null;
  gpuPcieWidthMax?: number | null;
  wddmDedicatedMb?: number | null;
  wddmSharedMb?: number | null;
  pagefileTotalMb?: number | null;
  pagefileUsedMb?: number | null;
  pagefilePct?: number | null;
  committedMb?: number | null;
  commitLimitMb?: number | null;
  handleCount?: number | null;
  processCount?: number | null;
  threadCount?: number | null;
  storageReadIops?: number | null;
  storageWriteIops?: number | null;
  storageReadLatMs?: number | null;
  storageWriteLatMs?: number | null;
  storageQueueDepth?: number | null;
  perDiskIo?: Record<string, {
    read_mbps: number;
    write_mbps: number;
    read_iops: number;
    write_iops: number;
    avg_read_latency_ms: number | null;
    avg_write_latency_ms: number | null;
    queue_depth: number;
  }>;
  disks?: Array<{
    device_id: string;
    model: string;
    manufacturer?: string | null;
    serial?: string | null;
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
    physical_disk_id?: string | null;
    total_gb: number;
    free_gb: number;
    used_pct: number;
  }>;
  networkInterfaces?: Record<string, {
    name: string;
    mac_address?: string | null;
    interface_type: string;
    link_speed_mbps: number | null;
    down_mbps: number | null;
    up_mbps: number | null;
    counter_reset?: boolean;
    rx_errors?: number;
    tx_errors?: number;
    quality?: DataQualityState;
  }>;
  osInfo?: { caption?: string; version?: string; build_number?: string; boot_time?: string };
  tcpSummary?: { established?: number; listening?: number };
  firewall?: Record<string, boolean>;
  dnsProbeMs?: number | null;
  services?: Record<string, {
    online: boolean;
    listening: boolean;
    port: number;
    pid: number | null;
    process_name?: string | null;
    http_status: number | null;
    critical: boolean;
  }>;
  winServices?: { total?: number; running?: number; stopped?: number; start_pending?: number; stop_pending?: number };
  winServicesList?: Array<{
    name: string;
    display_name: string;
    state: string;
    startup_type: string;
    pid: number;
    cpu_sec: number | null;
    ram_mb: number | null;
  }>;
  containerRuntime?: { installed: boolean; runtime?: string | null; status: string };
  processes?: Array<{ pid: number; name: string; cpu_sec: number; ram_mb: number }>;
  scheduledTasks?: Array<{ name: string; state: string; last_run: string | null; next_run?: string | null; last_result: number | null; failure_count?: number | null }>;
  memoryLayers?: {
    available?: boolean;
    db_path?: string;
    index_size_mb?: number;
    last_index_run?: string;
    document_count?: number;
    indexed_record_count?: number;
    vector_count?: number;
    chunk_1bit_count?: number;
    graph_edge_count?: number;
    query_latency_ms?: number | null;
    retrieval_results?: number | null;
    recall_at_10?: number | null;
    index_error_count?: number;
    layers?: Array<{
      id: string;
      name: string;
      implemented: boolean;
      document_count: number;
      indexed_count: number;
      indexed_unit?: string;
      indexed_label?: string;
      vector_count: number | null;
      edge_count?: number;
      query_latency_ms: number | null;
      retrieval_results: number | null;
      recall_at_10: number | null;
      status: string;
    }>;
  };
  agents?: {
    configured: boolean;
    orchestrator?: string | null;
    status: string;
    reason?: string;
    discovered_processes?: Array<{ pid: number; name: string; cpu_sec: number; ram_mb: number }>;
  };
  sensorSources?: Record<string, boolean | string | null>;
  sensorProvider?: string | null;
  lhmAvailable?: boolean;
  lhmLastOkIso?: string | null;
  lhmError?: string | null;
  inferenceState?: string;
  modelPath?: string | null;
  contextSize?: number | null;
  batchSize?: number | null;
  kvCacheTokens?: number | null;
  slotsTotal?: number | null;
  lifetimeGenTps?: number | null;
  lifetimePromptTps?: number | null;
  lastInferenceRequest?: {
    request_id?: string;
    prompt_tokens?: number;
    gen_tokens?: number;
    prompt_tok_s?: number;
    gen_tok_s?: number;
    duration_ms?: number;
  } | null;
  ollama?: { online: boolean; state: string; models: Array<{ name: string; size_mb: number; vram_mb: number }> };
  contract?: Record<string, ContractField<any>>;
  clockSkewSec?: number | null;
}
