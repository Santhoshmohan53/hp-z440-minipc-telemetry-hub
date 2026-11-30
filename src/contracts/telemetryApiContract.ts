import { IncidentItem, MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

/**
 * Documented API Contracts for integrating the Z440 Unified Telemetry Command Centre
 * front-end prototype with an independent telemetry backend service.
 *
 * All data currently rendered in the prototype originates from the local
 * demonstration mock adapter (`dataSource: 'demonstration-mock'`).
 */

export type TelemetryDataSource = 'demonstration-mock' | 'independent-backend';

export type MonitoringCategoryId =
  | '01-hardware-topology'
  | '02-thermal-power'
  | '03-cpu-c0-c12'
  | '04-gpu-vram'
  | '05-ram-ecc'
  | '06-storage-smart'
  | '07-ai-inference'
  | '08-runtime-api'
  | '09-agents-dag'
  | '10-memory-b0-b5'
  | '11-network-io'
  | '12-os-kernel'
  | '13-apps-services'
  | '14-baselines-sigma'
  | '15-correlation-incidents';

export interface TelemetryEnvelope<T> {
  schemaVersion: '1.0.0';
  dataSource: TelemetryDataSource;
  machineId: MachineId;
  timeWindow: TimeWindow;
  sampledAtIso: string;
  payload: T;
}

export interface CoreSample {
  coreId: string; // C0..C12
  utilizationPct: number;
  clockGhz: number;
  tempC: number;
}

export interface DriveSmartSample {
  device: string;
  tempC: number;
  wearPct: number;
  status: 'nominal' | 'warning' | 'critical';
}

export interface RuntimeEndpointSample {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  reqPerSec: number;
  p99Ms: number;
  status: 'HEALTHY' | 'DEGRADED' | 'DOWN';
}

export interface TelemetrySnapshotPayload {
  profile: MachineProfile;
  cores: CoreSample[];
  drives: DriveSmartSample[];
  endpoints: RuntimeEndpointSample[];
  incidents: IncidentItem[];
}

export interface TelemetryStreamFrame {
  event: 'telemetry.tick';
  machineId: MachineId;
  sequence: number;
  timestampIso: string;
  deltas: Partial<MachineProfile>;
}

export interface IncidentMutationRequest {
  action: 'acknowledge' | 'silence' | 'resolve' | 'add_note';
  noteText?: string;
}

export interface BackendEndpointSpec {
  id: string;
  protocol: 'REST' | 'WS';
  method: 'GET' | 'POST' | 'PATCH' | 'WS';
  path: string;
  purpose: string;
  responseType: string;
  categoriesCovered: MonitoringCategoryId[];
}

export const TELEMETRY_API_ENDPOINTS: BackendEndpointSpec[] = [
  {
    id: 'snapshot',
    protocol: 'REST',
    method: 'GET',
    path: '/api/v1/telemetry/snapshot?machine={machineId}&window={timeWindow}',
    purpose: 'Fetch unified snapshot across all 15 monitoring categories for the selected host and rolling window.',
    responseType: 'TelemetryEnvelope<TelemetrySnapshotPayload>',
    categoriesCovered: [
      '01-hardware-topology',
      '02-thermal-power',
      '03-cpu-c0-c12',
      '04-gpu-vram',
      '05-ram-ecc',
      '06-storage-smart',
      '07-ai-inference',
      '08-runtime-api',
      '09-agents-dag',
      '10-memory-b0-b5',
      '11-network-io',
      '12-os-kernel',
      '13-apps-services',
      '14-baselines-sigma',
    ],
  },
  {
    id: 'stream',
    protocol: 'WS',
    method: 'WS',
    path: '/ws/v1/telemetry/stream?machine={machineId}',
    purpose: 'Subscribe to sub-second incremental metric frames for gauges, sparklines, and thermal overlays.',
    responseType: 'TelemetryStreamFrame',
    categoriesCovered: ['01-hardware-topology', '02-thermal-power', '03-cpu-c0-c12', '04-gpu-vram', '07-ai-inference'],
  },
  {
    id: 'incidents-list',
    protocol: 'REST',
    method: 'GET',
    path: '/api/v1/incidents?status={active|resolved}&severity={all|critical|warning}',
    purpose: 'Retrieve active and historical incident records with attached RCA summaries and operator notes.',
    responseType: 'TelemetryEnvelope<IncidentItem[]>',
    categoriesCovered: ['15-correlation-incidents'],
  },
  {
    id: 'incidents-mutate',
    protocol: 'REST',
    method: 'PATCH',
    path: '/api/v1/incidents/{incidentId}',
    purpose: 'Acknowledge, silence, resolve, or append operator investigation notes to an incident.',
    responseType: 'TelemetryEnvelope<IncidentItem>',
    categoriesCovered: ['15-correlation-incidents'],
  },
  {
    id: 'forecast',
    protocol: 'REST',
    method: 'POST',
    path: '/api/forecast',
    purpose: 'Submit sanitized rolling telemetry snapshot to generate horizon-based bottleneck forecasts.',
    responseType: 'ForecastResult',
    categoriesCovered: ['14-baselines-sigma', '15-correlation-incidents'],
  },
];

/**
 * Adapter interface allowing the UI layer to swap from local demonstration mocks
 * to an independent production telemetry backend without modifying view components.
 */
export interface TelemetryBackendAdapter {
  readonly mode: TelemetryDataSource;
  readonly baseUrl: string;
  getEndpointSpecs(): BackendEndpointSpec[];
}

export const DEMO_TELEMETRY_ADAPTER: TelemetryBackendAdapter = {
  mode: 'demonstration-mock',
  baseUrl: 'mock://local-prototype-fixtures',
  getEndpointSpecs: () => TELEMETRY_API_ENDPOINTS,
};
