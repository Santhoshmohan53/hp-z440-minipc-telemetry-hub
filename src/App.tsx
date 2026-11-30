/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { LayoutShell } from './components/LayoutShell';
import { INITIAL_INCIDENTS } from './data/telemetryData';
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

export default function App() {
  const [activeNav, setActiveNav] = useState<NavSectionId>('master-command-centre');
  const [machine, setMachine] = useState<MachineId>('z440');
  const [timeWindow, setTimeWindow] = useState<TimeWindow>('1h');
  const [isLiveStream, setIsLiveStream] = useState<boolean>(true);
  const [liveTick, setLiveTick] = useState<number>(0);
  const [incidents, setIncidents] = useState<IncidentItem[]>(INITIAL_INCIDENTS);

  useEffect(() => {
    if (!isLiveStream) return;
    const timer = window.setInterval(() => {
      setLiveTick((t) => t + 1);
    }, 2000);
    return () => window.clearInterval(timer);
  }, [isLiveStream]);

  const activeCriticalCount = incidents.filter(
    (inc) => inc.status === 'active' && inc.severity === 'critical',
  ).length;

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
            liveTick={liveTick}
            isLiveStream={isLiveStream}
            activeCriticalCount={activeCriticalCount}
            incidents={incidents}
            onNavigate={setActiveNav}
          />
        );
      case 'hardware-&-thermal':
        return (
          <HardwareThermalView
            machine={machine}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'cpu-&-gpu':
        return (
          <CpuGpuView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'storage-&-disk':
        return (
          <StorageDiskView
            machine={machine}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'ai-inference':
        return (
          <AiInferenceView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
            onToggleLiveStream={() => setIsLiveStream((s) => !s)}
          />
        );
      case 'runtime-&-api':
        return (
          <RuntimeApiView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'agents-&-workflows':
        return (
          <AgentsWorkflowsView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'memory-b0-b5':
        return (
          <MemoryRetrievalView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'network-&-os':
        return (
          <NetworkOsView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'apps-&-services':
        return (
          <AppsServicesView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'baselines-&-history':
        return (
          <BaselinesHistoryView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
          />
        );
      case 'correlation-&-rca':
        return (
          <CorrelationRcaView
            machine={machine}
            timeWindow={timeWindow}
            liveTick={liveTick}
            isLiveStream={isLiveStream}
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
            isLiveStream={isLiveStream}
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
      isLiveStream={isLiveStream}
      onToggleLiveStream={() => setIsLiveStream((s) => !s)}
      activeCriticalCount={activeCriticalCount}
    >
      {renderActiveView()}
    </LayoutShell>
  );
}
