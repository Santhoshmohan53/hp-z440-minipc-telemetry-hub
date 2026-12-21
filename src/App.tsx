/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useEffect, useState } from 'react';
import { LayoutShell } from './components/LayoutShell';
import { INITIAL_INCIDENTS, MACHINE_PROFILES } from './data/telemetryData';
import {
  HealthScoreBreakdown,
  IncidentItem,
  MachineConnectivityState,
  MachineId,
  MachineProfile,
  NavSectionId,
  TimeWindow,
} from './types/telemetry';

const MasterCommandCentreView = lazy(() =>
  import('./views/MasterCommandCentreView').then((m) => ({ default: m.MasterCommandCentreView })),
);
const HardwareThermalView = lazy(() =>
  import('./views/HardwareThermalView').then((m) => ({ default: m.HardwareThermalView })),
);
const CpuGpuView = lazy(() =>
  import('./views/CpuGpuView').then((m) => ({ default: m.CpuGpuView })),
);
const StorageDiskView = lazy(() =>
  import('./views/StorageDiskView').then((m) => ({ default: m.StorageDiskView })),
);
const AiInferenceView = lazy(() =>
  import('./views/AiInferenceView').then((m) => ({ default: m.AiInferenceView })),
);
const RuntimeApiView = lazy(() =>
  import('./views/RuntimeApiView').then((m) => ({ default: m.RuntimeApiView })),
);
const AgentsWorkflowsView = lazy(() =>
  import('./views/AgentsWorkflowsView').then((m) => ({ default: m.AgentsWorkflowsView })),
);
const MemoryRetrievalView = lazy(() =>
  import('./views/MemoryRetrievalView').then((m) => ({ default: m.MemoryRetrievalView })),
);
const NetworkOsView = lazy(() =>
  import('./views/NetworkOsView').then((m) => ({ default: m.NetworkOsView })),
);
const AppsServicesView = lazy(() =>
  import('./views/AppsServicesView').then((m) => ({ default: m.AppsServicesView })),
);
const BaselinesHistoryView = lazy(() =>
  import('./views/BaselinesHistoryView').then((m) => ({ default: m.BaselinesHistoryView })),
);
const CorrelationRcaView = lazy(() =>
  import('./views/CorrelationRcaView').then((m) => ({ default: m.CorrelationRcaView })),
);
const AlertsIncidentsView = lazy(() =>
  import('./views/AlertsIncidentsView').then((m) => ({ default: m.AlertsIncidentsView })),
);

export interface LiveCorrelationPair {
  x_label: string;
  y_label: string;
  r: number;
  spearman_rho?: number | null;
  strength: string;
  direction: string;
  n: number;
  n_eff?: number;
  p_value?: number;
  ci_low?: number;
  ci_high?: number;
  best_lag_steps?: number;
  best_lag_sec?: number;
  best_lag_r?: number;
  causal_claim?: boolean;
  evidence_tier?: string;
  summary?: string;
  cross_host?: boolean;
}

export interface LiveCorrelationMeta {
  window?: string;
  cadence_sec?: number;
  total_rows?: number;
  expected_samples?: number;
  granger_status?: string;
  granger_reason?: string;
  autocorrelation_note?: string;
}

export interface LiveBaselineMetric {
  label: string;
  mean: number;
  std: number;
  current: number | null;
  z_score: number | null;
  samples: number;
}

export interface LiveBaselinesPayload {
  ready: boolean;
  window?: string;
  cadence_sec?: number;
  sample_count: number;
  expected_samples?: number;
  min_required_samples?: number;
  coverage_pct?: number;
  min_required_coverage_pct?: number;
  sample_window_hours: number;
  min_required_hours?: number;
  target_window_hours: number;
  metrics: LiveBaselineMetric[];
}

export interface LiveHistoryRecord {
  ts: string;
  cpu: number | null;
  cpu_temp: number | null;
  ram: number | null;
  gpu: number | null;
  vram: number | null;
  model: string | null;
  eval_speed: number | null;
}

export interface LiveHistoryPayload {
  window: string;
  requested_window_sec: number;
  cadence_sec: number;
  expected_samples: number;
  sample_count: number;
  actual_covered_sec: number;
  coverage_pct: number;
  missing_data_pct: number;
  records: LiveHistoryRecord[];
}

export interface ApiRouteMetric {
  method?: string;
  path: string;
  count: number;
  count_2xx?: number;
  count_4xx?: number;
  count_5xx?: number;
  rps: number;
  p50_ms?: number | null;
  p95_ms: number | null;
  p99_ms?: number | null;
  errors: number;
}

export interface ApiMetricsSummary {
  total_requests: number;
  count_2xx?: number;
  count_4xx?: number;
  count_5xx?: number;
  error_count: number;
  rps?: number;
  window_sec?: number;
  sample_population?: number;
  active_sse_connections?: number;
  db_write_status?: string;
  db_queue_depth?: number;
  collector_ingestion_status?: string;
  avg_latency_ms: number | null;
  p50_latency_ms?: number | null;
  p95_latency_ms: number | null;
  p99_latency_ms?: number | null;
  routes?: ApiRouteMetric[];
}

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSectionId>('master-command-centre');
  const [machine, setMachine] = useState<MachineId>('z440');
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('1h');
  const [isDemoPlayback, setIsDemoPlayback] = useState<boolean>(false);
  const [demoTick, setDemoTick] = useState<number>(0);
  const [liveConnected, setLiveConnected] = useState<boolean>(false);
  const [profiles, setProfiles] = useState<Record<MachineId, MachineProfile>>(() => ({
    z440: { ...MACHINE_PROFILES.z440 },
    minipc: { ...MACHINE_PROFILES.minipc },
  }));
  const [liveCorrelations, setLiveCorrelations] = useState<LiveCorrelationPair[]>([]);
  const [liveCorrMeta, setLiveCorrMeta] = useState<LiveCorrelationMeta | null>(null);
  const [liveBaselines, setLiveBaselines] = useState<LiveBaselinesPayload | null>(null);
  const [liveHistory, setLiveHistory] = useState<LiveHistoryPayload | null>(null);
  const [connectivity, setConnectivity] = useState<MachineConnectivityState | null>(null);
  const [healthScores, setHealthScores] = useState<HealthScoreBreakdown | null>(null);
  const [compositeHealthScore, setCompositeHealthScore] = useState<number | null>(null);
  const [apiMetrics, setApiMetrics] = useState<ApiMetricsSummary | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [incidents, setIncidents] = useState<IncidentItem[]>(INITIAL_INCIDENTS);

  useEffect(() => {
    let cancelled = false;
    let fallbackTimer: number | null = null;
    let sseErrorCount = 0;

    const applyPayload = (data: any) => {
      if (cancelled) return;
      if (!data?.connected || !data?.profiles) {
        setLiveConnected(false);
        return;
      }
      setProfiles({
        z440: data.profiles.z440 ? { ...MACHINE_PROFILES.z440, ...data.profiles.z440 } : { ...MACHINE_PROFILES.z440 },
        minipc: data.profiles.minipc ? { ...MACHINE_PROFILES.minipc, ...data.profiles.minipc } : { ...MACHINE_PROFILES.minipc },
      });
      if (Array.isArray(data.incidents)) {
        setIncidents(data.incidents);
      }
      if (data.connectivity) {
        setConnectivity(data.connectivity);
      }
      if (data.healthScores) {
        setHealthScores(data.healthScores);
      }
      if (typeof data.healthScore === 'number' && Number.isFinite(data.healthScore)) {
        setCompositeHealthScore(data.healthScore);
      }
      if (data.apiMetrics) {
        setApiMetrics(data.apiMetrics);
      }
      setLiveConnected(Boolean(data.workstationOnline ?? false));
      setIsDemoPlayback(false);
      setDemoTick((t) => t + 1);
    };

    const pollTelemetryOnce = async () => {
      try {
        const res = await fetch('/api/telemetry', { headers: { Accept: 'application/json' } });
        if (!res.ok) {
          if (!cancelled) setLiveConnected(false);
          return;
        }
        const data = await res.json();
        applyPayload(data);
      } catch {
        if (!cancelled) setLiveConnected(false);
      }
    };

    const startFallbackPolling = () => {
      if (fallbackTimer !== null) return;
      pollTelemetryOnce();
      fallbackTimer = window.setInterval(pollTelemetryOnce, 5000);
    };

    const stopFallbackPolling = () => {
      if (fallbackTimer !== null) {
        window.clearInterval(fallbackTimer);
        fallbackTimer = null;
      }
    };

    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/telemetry/stream');
      const handleEvent = (ev: MessageEvent) => {
        sseErrorCount = 0;
        stopFallbackPolling();
        try {
          applyPayload(JSON.parse(ev.data));
        } catch {
          // Ignore malformed frame
        }
      };
      es.addEventListener('telemetry', handleEvent as EventListener);
      es.onmessage = handleEvent;
      es.onerror = () => {
        sseErrorCount += 1;
        if (!cancelled) setLiveConnected(false);
        if (sseErrorCount >= 3) {
          startFallbackPolling();
        }
      };
    } else {
      startFallbackPolling();
    }

    return () => {
      cancelled = true;
      if (es) es.close();
      stopFallbackPolling();
    };
  }, []);

  const fetchCorrelations = async (forceRefresh = false) => {
    try {
      const url = `/api/telemetry/correlations?window=${encodeURIComponent(timeWindow)}${forceRefresh ? '&refresh=1' : ''}`;
      const corrRes = await fetch(url, { headers: { Accept: 'application/json' } });
      if (corrRes.ok) {
        const corrData = await corrRes.json();
        if (Array.isArray(corrData?.pairs)) {
          setLiveCorrelations(corrData.pairs);
          setLiveCorrMeta({
            window: corrData.window,
            cadence_sec: corrData.cadence_sec,
            total_rows: corrData.total_rows,
            expected_samples: corrData.expected_samples,
            granger_status: corrData.granger_status,
            granger_reason: corrData.granger_reason,
            autocorrelation_note: corrData.autocorrelation_note,
          });
        }
      }
    } catch {
      // Offline — keep last known state
    }
  };

  useEffect(() => {
    const needsAnalytics =
      activeNav === 'master-command-centre' ||
      activeNav === 'correlation-&-rca' ||
      activeNav === 'baselines-&-history';
    if (!needsAnalytics) return;
    let cancelled = false;
    const pollAnalytics = async () => {
      try {
        const [corrRes, baseRes] = await Promise.all([
          fetch(`/api/telemetry/correlations?window=${encodeURIComponent(timeWindow)}`, { headers: { Accept: 'application/json' } }),
          fetch('/api/baselines', { headers: { Accept: 'application/json' } }),
        ]);
        if (!cancelled && corrRes.ok) {
          const corrData = await corrRes.json();
          if (Array.isArray(corrData?.pairs)) {
            setLiveCorrelations(corrData.pairs);
            setLiveCorrMeta({
              window: corrData.window,
              cadence_sec: corrData.cadence_sec,
              total_rows: corrData.total_rows,
              expected_samples: corrData.expected_samples,
              granger_status: corrData.granger_status,
              granger_reason: corrData.granger_reason,
              autocorrelation_note: corrData.autocorrelation_note,
            });
          }
        }
        if (!cancelled && baseRes.ok) {
          const baseData = await baseRes.json();
          if (baseData && typeof baseData.sample_count === 'number') {
            setLiveBaselines(baseData);
          }
        }
      } catch {
        // Offline — keep last known state
      }
    };
    pollAnalytics();
    const analyticsTimer = window.setInterval(pollAnalytics, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(analyticsTimer);
    };
  }, [activeNav, timeWindow]);

  useEffect(() => {
    const needsHistory =
      activeNav === 'master-command-centre' ||
      activeNav === 'baselines-&-history' ||
      activeNav === 'cpu-&-gpu';
    if (!needsHistory) return;
    let cancelled = false;
    const pollHistory = async () => {
      try {
        const res = await fetch(`/api/telemetry/history?window=${encodeURIComponent(timeWindow)}&limit=120`, {
          headers: { Accept: 'application/json' },
        });
        if (!cancelled && res.ok) {
          const hist = await res.json();
          if (hist && Array.isArray(hist.records)) {
            setLiveHistory(hist);
          }
        }
      } catch {
        // Offline — keep last known state
      }
    };
    pollHistory();
    const t = window.setInterval(pollHistory, 15000);
    return () => {
      cancelled = true;
      window.clearInterval(t);
    };
  }, [activeNav, timeWindow]);

  const activeCriticalCount = incidents.filter(
    (inc) => inc.status === 'active' && inc.severity === 'critical',
  ).length;
  const activeWarningCount = incidents.filter(
    (inc) => inc.status === 'active' && inc.severity === 'warning',
  ).length;

  const toggleDemoPlayback = () => setIsDemoPlayback((s) => !s);

  const getAdminHeaders = (): Record<string, string> => ({
    'Content-Type': 'application/json',
  });

  const persistIncidentMutation = async (
    id: string,
    body: Record<string, unknown>,
    onConfirmed: () => void,
  ) => {
    setMutationError(null);
    try {
      const res = await fetch(`/api/incidents/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: getAdminHeaders(),
        body: JSON.stringify(body),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setMutationError(errBody.error || `Incident update rejected (HTTP ${res.status})`);
        return;
      }
      onConfirmed();
    } catch {
      setMutationError('Failed to reach server to confirm incident update.');
    }
  };

  const handleToggleAck = (id: string) => {
    void persistIncidentMutation(id, { action: 'acknowledge' }, () => {
      setIncidents((prev) =>
        prev.map((inc) => (inc.id === id ? { ...inc, acknowledged: !inc.acknowledged } : inc)),
      );
    });
  };

  const handleToggleSilence = (id: string) => {
    void persistIncidentMutation(id, { action: 'silence' }, () => {
      setIncidents((prev) =>
        prev.map((inc) => (inc.id === id ? { ...inc, silenced: !inc.silenced } : inc)),
      );
    });
  };

  const handleToggleResolve = (id: string) => {
    void persistIncidentMutation(id, { action: 'resolve' }, () => {
      setIncidents((prev) =>
        prev.map((inc) =>
          inc.id === id
            ? { ...inc, status: inc.status === 'resolved' ? 'active' : 'resolved' }
            : inc,
        ),
      );
    });
  };

  const handleAddNote = (id: string, text: string) => {
    void persistIncidentMutation(id, { action: 'add_note', noteText: text }, () => {
      setIncidents((prev) =>
        prev.map((inc) =>
          inc.id === id
            ? {
                ...inc,
                notes: [{ author: 'operator', time: 'just now', text }, ...inc.notes],
              }
            : inc,
        ),
      );
    });
  };

  const handleSilenceAllInfo = async () => {
    const infoIds = incidents.filter((inc) => inc.severity === 'info').map((inc) => inc.id);
    setMutationError(null);
    try {
      const res = await fetch('/api/incidents/silence-all-info', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ ids: infoIds }),
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        setMutationError(errBody.error || `Bulk silence rejected (HTTP ${res.status})`);
        return;
      }
      setIncidents((prev) =>
        prev.map((inc) => (inc.severity === 'info' ? { ...inc, silenced: true } : inc)),
      );
    } catch {
      setMutationError('Failed to reach server to confirm bulk silence.');
    }
  };

  const activeProfile = profiles[machine];

  const renderActiveView = () => {
    switch (activeNav) {
      case 'master-command-centre':
        return (
          <MasterCommandCentreView
            machine={machine}
            profile={activeProfile}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
            liveConnected={liveConnected}
            liveCorrelations={liveCorrelations}
            liveBaselines={liveBaselines}
            liveHistory={liveHistory}
            healthScores={healthScores}
            apiMetrics={apiMetrics}
            activeCriticalCount={activeCriticalCount}
            activeWarningCount={activeWarningCount}
            incidents={incidents}
            onNavigate={setActiveNav}
          />
        );
      case 'hardware-&-thermal':
        return (
          <HardwareThermalView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'cpu-&-gpu':
        return (
          <CpuGpuView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'storage-&-disk':
        return (
          <StorageDiskView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'ai-inference':
        return (
          <AiInferenceView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
            onToggleLiveStream={toggleDemoPlayback}
          />
        );
      case 'runtime-&-api':
        return (
          <RuntimeApiView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            apiMetrics={apiMetrics}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'agents-&-workflows':
        return (
          <AgentsWorkflowsView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'memory-b0-b5':
        return (
          <MemoryRetrievalView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'network-&-os':
        return (
          <NetworkOsView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'apps-&-services':
        return (
          <AppsServicesView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'baselines-&-history':
        return (
          <BaselinesHistoryView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            liveBaselines={liveBaselines}
            liveHistory={liveHistory}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'correlation-&-rca':
        return (
          <CorrelationRcaView
            machine={machine}
            profile={activeProfile}
            liveConnected={liveConnected}
            liveCorrelations={liveCorrelations}
            liveCorrMeta={liveCorrMeta}
            onRefreshCorrelations={() => fetchCorrelations(true)}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'alerts-&-incidents':
        return (
          <AlertsIncidentsView
            incidents={incidents}
            liveConnected={liveConnected}
            mutationError={mutationError}
            onToggleAck={handleToggleAck}
            onToggleSilence={handleToggleSilence}
            onToggleResolve={handleToggleResolve}
            onAddNote={handleAddNote}
            onSilenceAllInfo={handleSilenceAllInfo}
            isLiveStream={isDemoPlayback}
          />
        );
    }
  };

  return (
    <LayoutShell
      activeNav={activeNav}
      onNavigate={setActiveNav}
      machine={machine}
      profile={activeProfile}
      connectivity={connectivity}
      onMachineChange={setMachine}
      timeWindow={timeWindow}
      onTimeWindowChange={setTimeWindow}
      isDemoPlayback={isDemoPlayback}
      onToggleDemoPlayback={toggleDemoPlayback}
      liveConnected={liveConnected}
      healthScore={compositeHealthScore}
      activeCriticalCount={activeCriticalCount}
      activeWarningCount={activeWarningCount}
    >
      <Suspense
        fallback={
          <div className="p-space-xl font-mono-data text-mono-data text-on-surface-variant">
            Loading telemetry view...
          </div>
        }
      >
        {renderActiveView()}
      </Suspense>
    </LayoutShell>
  );
}
