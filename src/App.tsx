/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { Suspense, lazy, useEffect, useState } from 'react';
import { LayoutShell } from './components/LayoutShell';
import { INITIAL_INCIDENTS, MACHINE_PROFILES } from './data/telemetryData';
import { IncidentItem, MachineId, MachineProfile, NavSectionId, TimeWindow } from './types/telemetry';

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
  strength: string;
  direction: string;
  n: number;
  p_value?: number;
  cross_host?: boolean;
}

export interface LiveBaselineMetric {
  label: string;
  mean: number;
  std: number;
  current: number | null;
  z_score: number;
  samples: number;
}

export interface LiveBaselinesPayload {
  ready: boolean;
  sample_count: number;
  sample_window_hours: number;
  target_window_hours: number;
  metrics: LiveBaselineMetric[];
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
  const [liveBaselines, setLiveBaselines] = useState<LiveBaselinesPayload | null>(null);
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
      setProfiles((prev) => ({
        z440: data.profiles.z440 ? { ...prev.z440, ...data.profiles.z440 } : prev.z440,
        minipc: data.profiles.minipc ? { ...prev.minipc, ...data.profiles.minipc } : prev.minipc,
      }));
      if (Array.isArray(data.incidents)) {
        setIncidents(data.incidents);
      }
      setLiveConnected(Boolean(data.workstationOnline ?? true));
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

    const pollAnalytics = async () => {
      try {
        const [corrRes, baseRes] = await Promise.all([
          fetch('/api/telemetry/correlations', { headers: { Accept: 'application/json' } }),
          fetch('/api/baselines', { headers: { Accept: 'application/json' } }),
        ]);
        if (!cancelled && corrRes.ok) {
          const corrData = await corrRes.json();
          if (Array.isArray(corrData?.pairs)) {
            setLiveCorrelations(corrData.pairs);
          }
        }
        if (!cancelled && baseRes.ok) {
          const baseData = await baseRes.json();
          if (baseData && typeof baseData.sample_count === 'number') {
            setLiveBaselines(baseData);
          }
        }
      } catch {
        // Ignore analytics fetch errors when offline
      }
    };
    pollAnalytics();
    const analyticsTimer = window.setInterval(pollAnalytics, 15000);

    return () => {
      cancelled = true;
      if (es) es.close();
      stopFallbackPolling();
      window.clearInterval(analyticsTimer);
    };
  }, []);

  const activeCriticalCount = incidents.filter(
    (inc) => inc.status === 'active' && inc.severity === 'critical',
  ).length;

  const toggleDemoPlayback = () => setIsDemoPlayback((s) => !s);

  const persistIncidentMutation = (id: string, body: Record<string, unknown>) => {
    fetch(`/api/incidents/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }).catch(() => undefined);
  };

  const handleToggleAck = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.id === id ? { ...inc, acknowledged: !inc.acknowledged } : inc)),
    );
    persistIncidentMutation(id, { action: 'acknowledge' });
  };

  const handleToggleSilence = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.id === id ? { ...inc, silenced: !inc.silenced } : inc)),
    );
    persistIncidentMutation(id, { action: 'silence' });
  };

  const handleToggleResolve = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === id
          ? { ...inc, status: inc.status === 'resolved' ? 'active' : 'resolved' }
          : inc,
      ),
    );
    persistIncidentMutation(id, { action: 'resolve' });
  };

  const handleAddNote = (id: string, text: string) => {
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
    persistIncidentMutation(id, { action: 'add_note', noteText: text });
  };

  const handleSilenceAllInfo = () => {
    const infoIds = incidents.filter((inc) => inc.severity === 'info').map((inc) => inc.id);
    setIncidents((prev) =>
      prev.map((inc) => (inc.severity === 'info' ? { ...inc, silenced: true } : inc)),
    );
    fetch('/api/incidents/silence-all-info', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: infoIds }),
    }).catch(() => undefined);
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
            activeCriticalCount={activeCriticalCount}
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
      onMachineChange={setMachine}
      timeWindow={timeWindow}
      onTimeWindowChange={setTimeWindow}
      isDemoPlayback={isDemoPlayback}
      onToggleDemoPlayback={toggleDemoPlayback}
      liveConnected={liveConnected}
      activeCriticalCount={activeCriticalCount}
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
