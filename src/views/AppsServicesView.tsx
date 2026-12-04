import React, { useState } from 'react';
import { MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface AppsServicesViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type ServiceFilter = 'all' | 'win' | 'docker' | 'degraded';
type ActionState = 'idle' | 'pending' | 'done';

interface WinServiceRow {
  name: string;
  desc: string;
  pid: string;
  state: 'RUNNING' | 'DEGRADED';
  cpu: string;
  cpuColor: string;
  ram: string;
  freshness: 'LIVE' | 'CALCULATED' | 'STALE';
  status: 'ok' | 'degraded';
  striped: boolean;
}

const WIN_SERVICES: WinServiceRow[] = [
  {
    name: 'vLLM-Inference-Svc',
    desc: 'Local LLM TensorRT-LLM Engine',
    pid: '4812',
    state: 'RUNNING',
    cpu: '18.4%',
    cpuColor: 'text-primary',
    ram: '11.2 GB',
    freshness: 'LIVE',
    status: 'ok',
    striped: false,
  },
  {
    name: 'Docker-Desktop-Backend',
    desc: 'WSL2 Hyper-V Virtualization',
    pid: '2196',
    state: 'RUNNING',
    cpu: '6.1%',
    cpuColor: 'text-on-surface',
    ram: '4.8 GB',
    freshness: 'LIVE',
    status: 'ok',
    striped: true,
  },
  {
    name: 'PostgreSQL-16-Telemetry',
    desc: 'Time-Series Metrics Store',
    pid: '6044',
    state: 'RUNNING',
    cpu: '2.3%',
    cpuColor: 'text-on-surface',
    ram: '1.4 GB',
    freshness: 'CALCULATED',
    status: 'ok',
    striped: false,
  },
  {
    name: 'NVDisplay.ContainerLocal',
    desc: 'Quadro P400 2GB Display Hook',
    pid: '1120',
    state: 'DEGRADED',
    cpu: '0.4%',
    cpuColor: 'text-error',
    ram: '142 MB',
    freshness: 'STALE',
    status: 'degraded',
    striped: true,
  },
];

const CONTAINERS = [
  {
    name: 'llama-server-8089',
    image: 'llama.cpp AVX2 · minicpm-v4.6',
    freshness: 'LIVE',
    freshnessClass: 'bg-secondary-container/35 text-secondary',
    cpu: '24.2%',
    ram: '1.8 GB',
    up: 'LIVE',
    barPct: 48,
    barColor: 'bg-primary-container',
    status: 'ok' as const,
  },
  {
    name: 'z440-monitor-8110',
    image: 'Z440_Monitor/server.py',
    freshness: 'LIVE',
    freshnessClass: 'bg-secondary-container/35 text-secondary',
    cpu: '1.4%',
    ram: '180 MB',
    up: 'LIVE',
    barPct: 22,
    barColor: 'bg-secondary-container',
    status: 'ok' as const,
  },
  {
    name: 'lan-gateway-8080',
    image: 'MiniPC_Gateway/lan_gateway.py',
    freshness: 'CALCULATED',
    freshnessClass: 'bg-secondary-container/30 text-secondary',
    cpu: '0.8%',
    ram: '120 MB',
    up: 'LIVE',
    barPct: 14,
    barColor: 'bg-tertiary-container',
    status: 'ok' as const,
  },
  {
    name: 'inference-api-8099',
    image: 'hp_z440_inference_platform',
    freshness: 'LIVE',
    freshnessClass: 'bg-secondary-container/35 text-secondary',
    cpu: '3.0%',
    ram: '4.2 GB',
    up: '14d 06h',
    barPct: 42,
    barColor: 'bg-primary-container',
    status: 'ok' as const,
  },
];

const LISTENING_PORTS = [
  { bind: '0.0.0.0:11434', proto: 'TCP', proc: 'ollama.exe' },
  { bind: '127.0.0.1:5432', proto: 'TCP', proc: 'postgres.exe' },
  { bind: '0.0.0.0:9090', proto: 'TCP', proc: 'prometheus' },
  { bind: '0.0.0.0:3000', proto: 'TCP', proc: 'grafana-noc' },
  { bind: '127.0.0.1:6379', proto: 'TCP', proc: 'redis-server' },
];

export const AppsServicesView: React.FC<AppsServicesViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
  isLiveStream,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [filterType, setFilterType] = useState<ServiceFilter>('all');
  const [serviceAction, setServiceAction] = useState<Record<string, ActionState>>({});
  const [cronAction, setCronAction] = useState<Record<string, ActionState>>({});
  const [recoveredServices, setRecoveredServices] = useState<Record<string, boolean>>({});
  const [clearedCron, setClearedCron] = useState<Record<string, boolean>>({});

  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const query = searchQuery.trim().toLowerCase();

  const matchesSearch = (parts: string[]) =>
    !query || parts.some((p) => p.toLowerCase().includes(query));

  const liveProcRows: WinServiceRow[] = (profile.processes ?? []).map((p, idx) => ({
    name: p.name,
    desc: `Process (Cumulative CPU ${p.cpu_sec}s)`,
    pid: String(p.pid),
    state: 'RUNNING',
    cpu: `${p.cpu_sec}s (cum)`,
    cpuColor: 'text-primary',
    ram: `${p.ram_mb} MB`,
    freshness: liveConnected ? 'LIVE' : 'STALE',
    status: 'ok',
    striped: idx % 2 === 1,
  }));

  const visibleWinServices = liveProcRows.filter((svc) => {
    const isDegraded = svc.status === 'degraded' && !recoveredServices[svc.name];
    const typeMatch =
      filterType === 'all' ||
      filterType === 'win' ||
      (filterType === 'degraded' && isDegraded);
    return typeMatch && matchesSearch([svc.name, svc.desc, svc.pid, svc.state]);
  });

  const visibleContainers = CONTAINERS.filter((c) => {
    const typeMatch = filterType === 'all' || filterType === 'docker';
    return typeMatch && matchesSearch([c.name, c.image]);
  });

  const handleRestartService = (name: string) => {
    setServiceAction((prev) => ({ ...prev, [name]: 'pending' }));
    window.setTimeout(() => {
      setServiceAction((prev) => ({ ...prev, [name]: 'done' }));
      setRecoveredServices((prev) => ({ ...prev, [name]: true }));
      window.setTimeout(() => {
        setServiceAction((prev) => ({ ...prev, [name]: 'idle' }));
      }, 1500);
    }, 800);
  };

  const handleTriggerCron = (name: string) => {
    setCronAction((prev) => ({ ...prev, [name]: 'pending' }));
    window.setTimeout(() => {
      setCronAction((prev) => ({ ...prev, [name]: 'done' }));
      setClearedCron((prev) => ({ ...prev, [name]: true }));
      window.setTimeout(() => {
        setCronAction((prev) => ({ ...prev, [name]: 'idle' }));
      }, 1500);
    }, 700);
  };

  return (
    <div className="flex flex-col w-full gap-space-lg pb-space-xl pt-space-md">
      {/* Top Sector Header & Quick Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md shadow-sm">
        <div className="flex items-center gap-space-md">
          <div className="w-2 h-8 rounded-full bg-primary-container" />
          <div>
            <div className="flex items-center gap-space-sm">
              <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Sector 09 // Applications &amp; Services
              </span>
              <span className="px-space-sm py-0.5 rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
                {isLiveStream ? 'LIVE · 5s' : 'PAUSED'}
              </span>
            </div>
            <p className="font-mono-data text-mono-data text-on-surface-variant mt-0.5">
              HOST: {profile.shortName} • OS: {profile.osLabel} • LIVE TELEMETRY
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm">
          <div className="relative">
            <span className="material-symbols-outlined text-[16px] text-on-surface-variant absolute left-2.5 top-1/2 -translate-y-1/2">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter services, ports, PIDs..."
              className="bg-surface-container-lowest text-on-surface font-mono-data text-mono-data pl-8 pr-3 py-1.5 rounded-lg w-60 focus:outline-none focus:bg-surface-container-high transition-colors"
            />
          </div>
          <div className="flex items-center bg-surface-container-lowest rounded-lg p-space-xs gap-space-xs">
            {[
              { id: 'all' as ServiceFilter, label: 'ALL (24)' },
              { id: 'win' as ServiceFilter, label: 'WIN SVC (12)' },
              { id: 'docker' as ServiceFilter, label: 'DOCKER/WSL2 (7)' },
              { id: 'degraded' as ServiceFilter, label: 'ALERTS (2)' },
            ].map((btn) => {
              const active = filterType === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setFilterType(btn.id)}
                  className={`px-space-sm py-1 rounded font-button-label text-button-label cursor-pointer transition-colors ${
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* KPI Summary Strip (4-Column Bento) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-sm flex items-center justify-between">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div>
            <div className="flex items-center gap-space-sm">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                Windows Services
              </span>
              <span className="px-1.5 py-0.5 rounded bg-primary-container/20 text-primary font-badge-caps text-badge-caps">
                LIVE
              </span>
            </div>
            <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface mt-1 tabular-nums">
              {profile.servicesUp ?? 'UNAVAIL'}{' '}
              <span className="font-mono-data text-mono-data text-on-surface-variant">
                / {profile.servicesTotal ?? '—'}
              </span>
            </div>
            <div className="font-mono-data text-mono-data text-primary mt-1">
              {profile.servicesUp !== null && profile.servicesTotal !== null
                ? `${((profile.servicesUp / profile.servicesTotal) * 100).toFixed(1)}% DEMO • ${profile.servicesTotal - profile.servicesUp} STOPPED`
                : 'UNAVAILABLE (UNVERIFIED)'}
            </div>
          </div>
          <svg className="w-16 h-16 -rotate-90" viewBox="0 0 64 64">
            <circle
              className="text-surface-container-highest"
              cx="32"
              cy="32"
              fill="none"
              r="26"
              stroke="currentColor"
              strokeWidth="6"
            />
            <circle
              className="text-primary-container"
              cx="32"
              cy="32"
              fill="none"
              r="26"
              stroke="currentColor"
              strokeDasharray="163.36"
              strokeDashoffset="4.2"
              strokeLinecap="round"
              strokeWidth="6"
            />
          </svg>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-sm flex items-center justify-between">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div>
            <div className="flex items-center gap-space-sm">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                Docker &amp; WSL2
              </span>
              <span className="px-1.5 py-0.5 rounded bg-primary-container/20 text-primary font-badge-caps text-badge-caps">
                LIVE
              </span>
            </div>
            <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface mt-1 tabular-nums">
              7 <span className="font-mono-data text-mono-data text-on-surface-variant">ACTIVE</span>
            </div>
            <div className="font-mono-data text-mono-data text-secondary mt-1">18.4 GB RAM • 14.2% CPU</div>
          </div>
          <div className="flex items-end gap-1 h-12">
            <span className="w-2 h-5 rounded-sm bg-secondary-container/50" />
            <span className="w-2 h-8 rounded-sm bg-secondary-container/70" />
            <span className="w-2 h-11 rounded-sm bg-primary-container" />
            <span className="w-2 h-7 rounded-sm bg-secondary-container/80" />
            <span className="w-2 h-10 rounded-sm bg-primary-container" />
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-sm flex items-center justify-between">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-secondary-container to-transparent" />
          <div>
            <div className="flex items-center gap-space-sm">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                Listening Ports
              </span>
              <span className="px-1.5 py-0.5 rounded bg-secondary-container/30 text-secondary font-badge-caps text-badge-caps">
                CALCULATED
              </span>
            </div>
            <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface mt-1 tabular-nums">
              38 <span className="font-mono-data text-mono-data text-on-surface-variant">SOCKETS</span>
            </div>
            <div className="font-mono-data text-mono-data text-on-surface-variant mt-1">
              24 TCP • 14 UDP • 0 CONFLICTS
            </div>
          </div>
          <span className="material-symbols-outlined text-[36px] text-tertiary-fixed-dim">lan</span>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-sm flex items-center justify-between">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-error via-tertiary-container to-transparent" />
          <div>
            <div className="flex items-center gap-space-sm">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                Scheduled Jobs
              </span>
              <span
                className={`px-1.5 py-0.5 rounded font-badge-caps text-badge-caps ${
                  clearedCron['Model-Weights-Sync']
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-error-container text-on-error-container'
                }`}
              >
                {clearedCron['Model-Weights-Sync'] ? 'ALL OK' : '1 STALE'}
              </span>
            </div>
            <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface mt-1 tabular-nums">
              {clearedCron['Model-Weights-Sync'] ? 12 : 11}{' '}
              <span className="font-mono-data text-mono-data text-on-surface-variant">/ 12 OK</span>
            </div>
            <div
              className={`font-mono-data text-mono-data mt-1 ${
                clearedCron['Model-Weights-Sync'] ? 'text-primary' : 'text-error'
              }`}
            >
              {clearedCron['Model-Weights-Sync']
                ? 'SYNC-WEIGHTS COMPLETED'
                : 'SYNC-WEIGHTS OVERDUE (+14m)'}
            </div>
          </div>
          <span
            className={`material-symbols-outlined text-[36px] ${
              clearedCron['Model-Weights-Sync'] ? 'text-primary' : 'text-error'
            }`}
          >
            schedule
          </span>
        </div>
      </div>

      {/* Main Asymmetric Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        {/* Left Column (8 cols) */}
        <div className="xl:col-span-8 flex flex-col gap-gutter">
          {/* Panel 1: Running Windows Services */}
          <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
            <div className="flex flex-wrap items-center justify-between gap-space-sm mb-space-md">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-[18px] text-primary">dns</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Running Windows Services &amp; Daemons
                </h2>
              </div>
              <div className="flex items-center gap-space-sm">
                <span className="px-space-sm py-0.5 rounded bg-primary-container/20 text-primary font-badge-caps text-badge-caps">
                  LIVE
                </span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">SCM_HANDLE: 0x004A</span>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-surface-container-high text-on-surface-variant font-kpi-label text-kpi-label uppercase">
                    <th className="py-2 px-3 rounded-l-lg">Service Name</th>
                    <th className="py-2 px-3">PID</th>
                    <th className="py-2 px-3">State</th>
                    <th className="py-2 px-3">CPU %</th>
                    <th className="py-2 px-3">RAM</th>
                    <th className="py-2 px-3">Freshness</th>
                    <th className="py-2 px-3 rounded-r-lg text-right">Controls</th>
                  </tr>
                </thead>
                <tbody className="font-mono-data text-mono-data">
                  {visibleWinServices.map((svc) => {
                    const act = serviceAction[svc.name] ?? 'idle';
                    const isRecovered = recoveredServices[svc.name];
                    const isDegraded = svc.state === 'DEGRADED' && !isRecovered;
                    return (
                      <tr
                        key={svc.name}
                        className={`${
                          svc.striped ? 'bg-surface-container-low/50 ' : ''
                        }hover:bg-surface-container-high/60 transition-colors`}
                      >
                        <td className="py-2.5 px-3">
                          <div className={`font-bold ${isDegraded ? 'text-error' : 'text-on-surface'}`}>
                            {svc.name}
                          </div>
                          <div className="text-on-surface-variant text-[11px]">{svc.desc}</div>
                        </td>
                        <td className="py-2.5 px-3 text-on-surface-variant tabular-nums">{svc.pid}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full font-badge-caps text-badge-caps ${
                              isDegraded
                                ? 'bg-error-container text-on-error-container'
                                : 'bg-primary-container text-on-primary-container'
                            }`}
                          >
                            {isDegraded ? 'DEGRADED' : 'RUNNING'}
                          </span>
                        </td>
                        <td className={`py-2.5 px-3 tabular-nums ${svc.cpuColor}`}>{svc.cpu}</td>
                        <td className="py-2.5 px-3 text-on-surface tabular-nums">{svc.ram}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-1.5 py-0.5 rounded font-badge-caps text-badge-caps ${
                              isDegraded
                                ? 'bg-error-container text-on-error-container'
                                : svc.freshness === 'CALCULATED'
                                ? 'bg-secondary-container/30 text-secondary'
                                : 'bg-primary-container/20 text-primary'
                            }`}
                          >
                            {isDegraded ? 'STALE' : isRecovered ? 'LIVE' : svc.freshness}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={act === 'pending'}
                            onClick={() => handleRestartService(svc.name)}
                            className={`px-2 py-1 rounded font-button-label text-button-label inline-flex items-center gap-1 transition-colors cursor-pointer ${
                              isDegraded
                                ? 'bg-error-container hover:bg-error text-on-error-container hover:text-on-error'
                                : 'bg-surface-container-lowest hover:bg-surface-container-high text-primary'
                            }`}
                          >
                            <span
                              className={`material-symbols-outlined text-[14px] ${
                                act === 'pending' ? 'animate-spin' : ''
                              }`}
                            >
                              {act === 'pending'
                                ? 'sync'
                                : act === 'done'
                                ? 'check'
                                : isDegraded
                                ? 'restart_alt'
                                : 'refresh'}
                            </span>
                            {act === 'pending'
                              ? 'Restarting'
                              : act === 'done'
                              ? 'Online'
                              : isDegraded
                              ? 'Recover'
                              : 'Restart'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                  {visibleWinServices.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-on-surface-variant">
                        No Windows services match the active filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Panel 2: Docker & WSL2 Containers */}
          <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
            <div className="flex flex-wrap items-center justify-between gap-space-sm mb-space-md">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-[18px] text-secondary">deployed_code</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Docker &amp; WSL2 Containers
                </h2>
              </div>
              <div className="flex items-center gap-space-sm">
                <span className="px-space-sm py-0.5 rounded bg-primary-container/20 text-primary font-badge-caps text-badge-caps">
                  LIVE
                </span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">
                  ENGINE: 26.1.4 • WSL2
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
              {visibleContainers.map((c) => (
                <div
                  key={c.name}
                  className="bg-surface-container-low rounded-lg p-space-md flex flex-col justify-between gap-space-sm"
                >
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="font-mono-data text-mono-data text-on-surface font-bold">{c.name}</div>
                      <div className="font-mono-data text-[11px] text-on-surface-variant">{c.image}</div>
                    </div>
                    <span className={`px-1.5 py-0.5 rounded font-badge-caps text-badge-caps ${c.freshnessClass}`}>
                      {c.freshness}
                    </span>
                  </div>
                  <div className="flex items-center justify-between font-mono-data text-mono-data mt-1">
                    <span className="text-on-surface-variant">
                      CPU <span className="text-primary">{c.cpu}</span>
                    </span>
                    <span className="text-on-surface-variant">
                      RAM <span className="text-on-surface">{c.ram}</span>
                    </span>
                    <span className="text-on-surface-variant">
                      UP <span className="text-on-surface">{c.up}</span>
                    </span>
                  </div>
                  <div className="w-full h-1.5 rounded-full bg-surface-container-lowest overflow-hidden">
                    <div className={`h-full ${c.barColor} rounded-full`} style={{ width: `${c.barPct}%` }} />
                  </div>
                </div>
              ))}
              {visibleContainers.length === 0 && (
                <div className="md:col-span-2 py-6 text-center font-mono-data text-mono-data text-on-surface-variant">
                  No containers match the active filter.
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Right Column (4 cols) */}
        <div className="xl:col-span-4 flex flex-col gap-gutter">
          {/* Active Listening Ports */}
          <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
            <div className="flex items-center justify-between mb-space-md">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-[18px] text-tertiary-fixed-dim">hub</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Active Listening Ports
                </h2>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-secondary-container/30 text-secondary font-badge-caps text-badge-caps">
                CALCULATED
              </span>
            </div>
            <div className="space-y-space-xs font-mono-data text-mono-data">
              {LISTENING_PORTS.filter((p) => matchesSearch([p.bind, p.proto, p.proc])).map((port) => (
                <div
                  key={port.bind}
                  className="flex items-center justify-between bg-surface-container-low px-space-md py-2 rounded-lg"
                >
                  <div>
                    <span className="text-primary font-bold">{port.bind}</span>
                    <span className="text-on-surface-variant ml-2">{port.proto}</span>
                  </div>
                  <span className="text-on-surface">{port.proc}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Scheduled Jobs & Cron */}
          <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-error via-primary-container to-transparent" />
            <div className="flex items-center justify-between mb-space-md">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-[18px] text-primary">event_repeat</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Scheduled Jobs / Cron
                </h2>
              </div>
              <span
                className={`px-1.5 py-0.5 rounded font-badge-caps text-badge-caps ${
                  clearedCron['Model-Weights-Sync']
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-error-container text-on-error-container'
                }`}
              >
                {clearedCron['Model-Weights-Sync'] ? 'ALL OK' : '1 STALE'}
              </span>
            </div>
            <div className="space-y-space-sm">
              {[
                { name: 'Telemetry-Snapshot-15m', meta: 'LAST: 04m ago • EXIT 0', stale: false },
                { name: 'ECC-Memory-Scrub', meta: 'LAST: 02h ago • EXIT 0', stale: false },
                { name: 'Model-Weights-Sync', meta: 'OVERDUE +14m • STALE', stale: true },
              ].map((job) => {
                const act = cronAction[job.name] ?? 'idle';
                const isStillStale = job.stale && !clearedCron[job.name];
                return (
                  <div
                    key={job.name}
                    className={`rounded-lg p-space-md flex items-center justify-between ${
                      isStillStale ? 'bg-error-container/20' : 'bg-surface-container-low'
                    }`}
                  >
                    <div>
                      <div
                        className={`font-mono-data text-mono-data font-bold ${
                          isStillStale ? 'text-error' : 'text-on-surface'
                        }`}
                      >
                        {job.name}
                      </div>
                      <div
                        className={`font-mono-data text-[11px] ${
                          isStillStale ? 'text-on-error-container' : 'text-on-surface-variant'
                        }`}
                      >
                        {job.stale && clearedCron[job.name] ? 'LAST: just now • EXIT 0' : job.meta}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={act === 'pending'}
                      onClick={() => handleTriggerCron(job.name)}
                      className={`px-2 py-1 rounded font-button-label text-button-label transition-colors cursor-pointer ${
                        isStillStale
                          ? 'bg-error-container hover:bg-error text-on-error-container hover:text-on-error'
                          : 'bg-surface-container-high hover:bg-primary-container hover:text-on-primary-container text-primary'
                      }`}
                    >
                      {act === 'pending'
                        ? 'Running...'
                        : act === 'done'
                        ? 'Done'
                        : isStillStale
                        ? 'Force'
                        : 'Run'}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Per-Process RAM Footprint */}
          <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
            <div className="flex items-center justify-between mb-space-md">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-[18px] text-primary">memory</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Top RAM Footprint ({profile.ramTotalGb} GB ECC)
                </h2>
              </div>
              <span className="px-1.5 py-0.5 rounded bg-primary-container/20 text-primary font-badge-caps text-badge-caps">
                LIVE
              </span>
            </div>
            <div className="space-y-space-sm font-mono-data text-mono-data">
              <div>
                <div className="flex justify-between text-on-surface mb-1">
                  <span>vLLM-Inference-Svc</span>
                  <span>11.2 GB (17.5%)</span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                  <div className="h-full bg-primary-container rounded-full" style={{ width: '58%' }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-on-surface mb-1">
                  <span>ollama-gpu-worker</span>
                  <span>6.4 GB (10.0%)</span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                  <div className="h-full bg-secondary-container rounded-full" style={{ width: '34%' }} />
                </div>
              </div>
              <div>
                <div className="flex justify-between text-on-surface mb-1">
                  <span>Docker-Desktop-Backend</span>
                  <span>4.8 GB (7.5%)</span>
                </div>
                <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                  <div className="h-full bg-tertiary-container rounded-full" style={{ width: '26%' }} />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
