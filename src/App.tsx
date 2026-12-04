/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { LayoutShell } from './components/LayoutShell';
import { INITIAL_INCIDENTS, MACHINE_PROFILES } from './data/telemetryData';
import { IncidentItem, MachineId, NavSectionId, TimeWindow } from './types/telemetry';
import { AgentsWorkflowsView } from './views/AgentsWorkflowsView';
import { AiInferenceView } from './views/AiInferenceView';
import { AlertsIncidentsView } from './views/AlertsIncidentsView';
import { AppsServicesView } from './views/AppsServicesView';
import { BaselinesHistoryView } from './views/BaselinesHistoryView';
import { CorrelationRcaView } from './views/CorrelationRcaView';
import { CpuGpuView } from './views/CpuGpuView';
import { HardwareThermalView } from './views/HardwareThermalView';
import { MasterCommandCentreView } from './views/MasterCommandCentreView';
import { MemoryRetrievalView } from './views/MemoryRetrievalView';
import { NetworkOsView } from './views/NetworkOsView';
import { RuntimeApiView } from './views/RuntimeApiView';
import { StorageDiskView } from './views/StorageDiskView';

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
  const [isDemoPlayback, setIsDemoPlayback] = useState<boolean>(true);
  const [demoTick, setDemoTick] = useState<number>(0);
  const [liveConnected, setLiveConnected] = useState<boolean>(false);
  const [liveCorrelations, setLiveCorrelations] = useState<LiveCorrelationPair[]>([]);
  const [liveBaselines, setLiveBaselines] = useState<LiveBaselinesPayload | null>(null);
  const [incidents, setIncidents] = useState<IncidentItem[]>(INITIAL_INCIDENTS);

  useEffect(() => {
    let cancelled = false;
    let fallbackTimer: number | null = null;
    let sseErrorCount = 0;

    const applyPayload = (data: any) => {
      if (cancelled || !data?.connected || !data?.profiles) return;
      if (data.profiles.z440) {
        Object.assign(MACHINE_PROFILES.z440, data.profiles.z440);
      }
      if (data.profiles.minipc) {
        Object.assign(MACHINE_PROFILES.minipc, data.profiles.minipc);
      }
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
        if (!res.ok) return;
        const data = await res.json();
        applyPayload(data);
      } catch {
        // Offline or unreachable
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

  useEffect(() => {
    if (!isDemoPlayback || liveConnected) return;
    const timer = window.setInterval(() => {
      setDemoTick((t) => t + 1);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isDemoPlayback, liveConnected]);

  const activeCriticalCount = incidents.filter(
    (inc) => inc.status === 'active' && inc.severity === 'critical',
  ).length;

  const toggleDemoPlayback = () => setIsDemoPlayback((s) => !s);

  const handleToggleAck = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.id === id ? { ...inc, acknowledged: !inc.acknowledged } : inc)),
    );
  };

  const handleToggleSilence = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.id === id ? { ...inc, silenced: !inc.silenced } : inc)),
    );
  };

  const handleToggleResolve = (id: string) => {
    setIncidents((prev) =>
      prev.map((inc) =>
        inc.id === id
          ? { ...inc, status: inc.status === 'resolved' ? 'active' : 'resolved' }
          : inc,
      ),
    );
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
  };

  const handleSilenceAllInfo = () => {
    setIncidents((prev) =>
      prev.map((inc) => (inc.severity === 'info' ? { ...inc, silenced: true } : inc)),
    );
  };

  const renderActiveView = () => {
    switch (activeNav) {
      case 'master-command-centre':
        return (
          <MasterCommandCentreView
            machine={machine}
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
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'cpu-&-gpu':
        return (
          <CpuGpuView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'storage-&-disk':
        return (
          <StorageDiskView
            machine={machine}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'ai-inference':
        return (
          <AiInferenceView
            machine={machine}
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
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'agents-&-workflows':
        return (
          <AgentsWorkflowsView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'memory-b0-b5':
        return (
          <MemoryRetrievalView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'network-&-os':
        return (
          <NetworkOsView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'apps-&-services':
        return (
          <AppsServicesView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'baselines-&-history':
        return (
          <BaselinesHistoryView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'correlation-&-rca':
        return (
          <CorrelationRcaView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={demoTick}
            isLiveStream={isDemoPlayback}
          />
        );
      case 'alerts-&-incidents':
        return (
          <AlertsIncidentsView
            incidents={incidents}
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
      onMachineChange={setMachine}
      timeWindow={timeWindow}
      onTimeWindowChange={setTimeWindow}
      isDemoPlayback={isDemoPlayback}
      onToggleDemoPlayback={toggleDemoPlayback}
      liveConnected={liveConnected}
      activeCriticalCount={activeCriticalCount}
    >
      {renderActiveView()}
    </LayoutShell>
  );
}
