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

export const AppsServicesView: React.FC<AppsServicesViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
}) => {
  const [search, setSearch] = useState('');
  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const winSvcs = profile.winServices;
  const svcList = profile.winServicesList ?? [];
  const monitoredEndpoints = Object.entries(profile.services ?? {});
  const tasks = profile.scheduledTasks ?? [];
  const containerRt = profile.containerRuntime;
  const procs = profile.processes ?? [];

  const filteredSvcs = svcList.filter((s) =>
    !search.trim()
      ? true
      : s.name.toLowerCase().includes(search.toLowerCase()) ||
        s.display_name.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono-data text-[11px] text-on-surface-variant">
        <span>
          APPS &amp; SERVICES // Windows Services, Scheduled Tasks &amp; Telemetry Endpoints ({profile.sampledAtIso || 'No sample'})
        </span>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Filter Windows services..."
          className="bg-surface-container-lowest text-on-surface px-3 py-1 rounded border border-outline-variant/30 text-[11px]"
        />
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-gutter">
        {[
          { label: 'WINDOWS SERVICES', val: winSvcs?.total != null ? String(winSvcs.total) : 'UNSUPPORTED' },
          { label: 'RUNNING', val: winSvcs?.running != null ? String(winSvcs.running) : 'UNSUPPORTED' },
          { label: 'STOPPED', val: winSvcs?.stopped != null ? String(winSvcs.stopped) : 'UNSUPPORTED' },
          {
            label: 'START / STOP PENDING',
            val:
              winSvcs?.start_pending != null || winSvcs?.stop_pending != null
                ? `${winSvcs.start_pending ?? 0} / ${winSvcs.stop_pending ?? 0}`
                : 'UNSUPPORTED',
          },
          {
            label: 'SCHEDULED TASKS',
            val: liveConnected ? String(tasks.length) : 'UNSUPPORTED',
          },
          {
            label: 'CONTAINER RUNTIME',
            val: containerRt?.installed ? (containerRt.runtime || 'INSTALLED') : 'NOT INSTALLED / NOT CONFIGURED',
          },
        ].map((k) => (
          <div key={k.label} className="bg-surface-container rounded-xl p-space-md flex flex-col gap-1">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">{k.label}</span>
            <span className="font-mono-data text-mono-data text-on-surface truncate">{k.val}</span>
          </div>
        ))}
      </div>

      {/* Telemetry Collector & Local Service Endpoints */}
      <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
          TELEMETRY COLLECTOR &amp; HUB ENDPOINTS
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-space-sm font-mono-data text-[11px]">
          <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-1">
            <div className="flex justify-between">
              <span className="text-primary font-bold">minipc_hub (:8085)</span>
              <span className={liveConnected ? 'text-primary' : 'text-error'}>{liveConnected ? 'RUNNING' : 'STOPPED'}</span>
            </div>
            <span className="text-on-surface-variant">MiniPC Telemetry Hub /health</span>
          </div>
          {monitoredEndpoints.map(([name, svc]) => (
            <div key={name} className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-1">
              <div className="flex justify-between">
                <span className="text-on-surface font-bold">{name} (:{svc.port})</span>
                <span className={svc.online ? 'text-primary' : (svc.listening ? 'text-error' : 'text-on-surface-variant')}>
                  {svc.online ? 'RUNNING' : (svc.listening ? 'FAILED' : 'STOPPED')}
                </span>
              </div>
              <span className="text-on-surface-variant">
                SERVICE PROCESS ID: {svc.pid ?? '—'} · HTTP: {svc.http_status ?? '—'}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Windows Services Table */}
      <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="flex items-center justify-between">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
            WINDOWS SERVICES ({filteredSvcs.length})
          </h2>
          <span className="font-badge-caps text-badge-caps px-2 py-0.5 rounded bg-primary-container/20 text-primary">
            {svcList.length > 0 ? 'LIVE · Win32_Service' : 'UNSUPPORTED'}
          </span>
        </div>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-left border-collapse font-mono-data text-[11px]">
            <thead>
              <tr className="bg-surface-container-high text-on-surface-variant uppercase">
                <th className="px-3 py-2">Service Name</th>
                <th className="px-3 py-2">Display Name</th>
                <th className="px-3 py-2">State</th>
                <th className="px-3 py-2">Startup</th>
                <th className="px-3 py-2 text-right">SERVICE PROCESS ID</th>
                <th className="px-3 py-2 text-right">PROCESS CPU</th>
                <th className="px-3 py-2 text-right">PROCESS MEMORY</th>
              </tr>
            </thead>
            <tbody>
              {filteredSvcs.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-4 text-on-surface-variant">
                    No Windows services reported by collector.
                  </td>
                </tr>
              ) : (
                filteredSvcs.map((s) => (
                  <tr key={s.name} className="border-b border-outline-variant/10 hover:bg-surface-container-low">
                    <td className="px-3 py-1.5 text-primary">{s.name}</td>
                    <td className="px-3 py-1.5 text-on-surface truncate max-w-[220px]">{s.display_name}</td>
                    <td className="px-3 py-1.5">
                      <span className={s.state === 'Running' ? 'text-primary' : 'text-on-surface-variant'}>
                        {s.state.toUpperCase()}
                      </span>
                    </td>
                    <td className="px-3 py-1.5 text-on-surface-variant">{s.startup_type}</td>
                    <td className="px-3 py-1.5 text-right">{s.pid > 0 ? s.pid : '—'}</td>
                    <td className="px-3 py-1.5 text-right">{s.cpu_sec != null ? `${s.cpu_sec}s` : '—'}</td>
                    <td className="px-3 py-1.5 text-right">{s.ram_mb != null ? `${s.ram_mb} MB` : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Scheduled Tasks & Top Processes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter">
        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-sm">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
            SCHEDULED TASKS (WINDOWS TASK SCHEDULER)
          </h2>
          {tasks.length === 0 ? (
            <div className="font-mono-data text-mono-data text-on-surface-variant">
              No scheduled tasks reported by collector.
            </div>
          ) : (
            <div className="flex flex-col gap-1 font-mono-data text-[11px]">
              {tasks.map((t) => (
                <div key={t.name} className="bg-surface-container-low rounded px-3 py-2 flex flex-col gap-0.5">
                  <div className="flex justify-between">
                    <span className="text-primary font-bold truncate">{t.name}</span>
                    <span className="text-on-surface">{t.state.toUpperCase()}</span>
                  </div>
                  <div className="flex justify-between text-on-surface-variant text-[10px]">
                    <span>LAST RUN: {t.last_run || 'NEVER'}</span>
                    <span>NEXT RUN: {t.next_run || 'NONE'}</span>
                    <span>TASK FAILURE COUNT: {t.failure_count ?? 0}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-sm">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
            TOP PROCESSES (CPU &amp; MEMORY)
          </h2>
          {procs.length === 0 ? (
            <div className="font-mono-data text-mono-data text-on-surface-variant">
              No process memory telemetry reported.
            </div>
          ) : (
            <div className="flex flex-col gap-1 font-mono-data text-[11px]">
              {procs.slice(0, 10).map((p) => (
                <div key={p.pid} className="bg-surface-container-low rounded px-3 py-1.5 flex justify-between">
                  <span className="text-on-surface">{p.name} (PID {p.pid})</span>
                  <span className="text-primary">CPU: {p.cpu_sec}s · RAM: {p.ram_mb} MB</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
