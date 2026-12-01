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

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSectionId>('master-command-centre');
  const [machine, setMachine] = useState<MachineId>('z440');
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('1h');
  const [isDemoPlayback, setIsDemoPlayback] = useState<boolean>(true);
  const [demoTick, setDemoTick] = useState<number>(0);
  const [liveConnected, setLiveConnected] = useState<boolean>(false);
  const [liveCorrelations, setLiveCorrelations] = useState<LiveCorrelationPair[]>([]);
  const [incidents, setIncidents] = useState<IncidentItem[]>(INITIAL_INCIDENTS);

  useEffect(() => {
    let cancelled = false;
    const pollTelemetry = async () => {
      try {
        const res = await fetch('/api/telemetry', { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const data = await res.json();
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
        setLiveConnected(true);
        setIsDemoPlayback(false);
        setDemoTick((t) => t + 1);
      } catch {
        // Offline or demo-only mode: keep demo fixtures active
      }
    };

    pollTelemetry();
    const timer = window.setInterval(pollTelemetry, 5000);

    const pollCorrelations = async () => {
      try {
        const res = await fetch('/api/telemetry/correlations', { headers: { Accept: 'application/json' } });
        if (!res.ok) return;
        const data = await res.json();
        if (!cancelled && Array.isArray(data?.pairs)) {
          setLiveCorrelations(data.pairs);
        }
      } catch {
        // Ignore correlation fetch errors when offline
      }
    };
    pollCorrelations();
    const corrTimer = window.setInterval(pollCorrelations, 15000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.clearInterval(corrTimer);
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
