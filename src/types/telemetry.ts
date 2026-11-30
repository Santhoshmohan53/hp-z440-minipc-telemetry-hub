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
  freshness: 'LIVE' | 'CALCULATED';
  subsystem: string;
  timestamp: string;
  acknowledged: boolean;
  silenced: boolean;
  metrics: IncidentMetric[];
  rca: string;
  notes: IncidentNote[];
}

export interface MachineProfile {
  id: MachineId;
  name: string;
  shortName: string;
  uptime: string;
  healthScore: number;
  cpuModel: string;
  cpuTopology: string;
  cpuUtil: number;
  cpuTemp: number;
  cpuPower: number;
  cpuTdp: number;
  cpuClock: number;
  gpuModel: string;
  gpuLoad: number;
  gpuVramUsed: number;
  gpuVramTotal: number;
  gpuTemp: number;
  gpuPower: number;
  gpuComputeLoad: number;
  gpuMemCtrlLoad: number;
  ramPct: number;
  ramFreeGb: number;
  ramUsedGb: number;
  ramTotalGb: number;
  ramSpec: string;
  storageUsedTb: number;
  storagePct: number;
  storageReadMbps: number;
  storageWriteMbps: number;
  storageLatMs: number;
  storageHealthPct: number;
  activeModel: string;
  concurrentReq: number;
  tokensPerSec: number;
  promptEvalTps: number;
  ttftMs: number;
  e2eLatencyS: number;
  netRxMbps: number;
  netTxMbps: number;
  servicesUp: number;
  servicesTotal: number;
  osLabel: string;
}
