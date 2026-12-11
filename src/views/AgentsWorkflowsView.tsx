import React, { useState } from 'react';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface AgentsWorkflowsViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type DagNodeKey = 'ingest' | 'embed' | 'router' | 'tools' | 'commit';
type LogLevelFilter = 'ALL' | 'INFO' | 'WARN' | 'ERROR';

const DAG_STAGES: {
  key: DagNodeKey;
  label: string;
  labelColor: string;
  dotColor: string;
  dotPulse?: boolean;
  statusText: string;
  statusColor: string;
  avgText: string;
  inspectorTitle: string;
  inspectorMeta: string;
}[] = [
  {
    key: 'ingest',
    label: '01. Ingest',
    labelColor: 'text-on-surface-variant',
    dotColor: 'bg-outline',
    statusText: 'UNAVAILABLE',
    statusColor: 'text-on-surface-variant',
    avgText: 'NOT IMPLEMENTED',
    inspectorTitle: 'Stage 01. Ingest — No workflow collector feed connected',
    inspectorMeta: 'Throughput: UNAVAILABLE | Queue: UNAVAILABLE',
  },
  {
    key: 'embed',
    label: '02. Embed',
    labelColor: 'text-on-surface-variant',
    dotColor: 'bg-outline',
    statusText: 'UNAVAILABLE',
    statusColor: 'text-on-surface-variant',
    avgText: 'NOT IMPLEMENTED',
    inspectorTitle: 'Stage 02. Embed — No workflow collector feed connected',
    inspectorMeta: 'Throughput: UNAVAILABLE | Queue: UNAVAILABLE',
  },
  {
    key: 'router',
    label: '03. Router',
    labelColor: 'text-on-surface-variant',
    dotColor: 'bg-outline',
    statusText: 'UNAVAILABLE',
    statusColor: 'text-on-surface-variant',
    avgText: 'NOT IMPLEMENTED',
    inspectorTitle: 'Stage 03. Router — No workflow collector feed connected',
    inspectorMeta: 'Throughput: UNAVAILABLE | Queue: UNAVAILABLE',
  },
  {
    key: 'tools',
    label: '04. Tools',
    labelColor: 'text-on-surface-variant',
    dotColor: 'bg-outline',
    statusText: 'UNAVAILABLE',
    statusColor: 'text-on-surface-variant',
    avgText: 'NOT IMPLEMENTED',
    inspectorTitle: 'Stage 04. Tools — No workflow collector feed connected',
    inspectorMeta: 'Throughput: UNAVAILABLE | Queue: UNAVAILABLE',
  },
  {
    key: 'commit',
    label: '05. Commit',
    labelColor: 'text-on-surface-variant',
    dotColor: 'bg-outline',
    statusText: 'UNAVAILABLE',
    statusColor: 'text-on-surface-variant',
    avgText: 'NOT IMPLEMENTED',
    inspectorTitle: 'Stage 05. Commit — No workflow collector feed connected',
    inspectorMeta: 'Throughput: UNAVAILABLE | Queue: UNAVAILABLE',
  },
];

const LOG_ENTRIES: {
  timestamp: string;
  agent: string;
  agentColor: string;
  level: 'INFO' | 'WARN' | 'ERROR';
  levelColor: string;
  freshness: string;
  freshnessClass: string;
  duration: string;
  durationColor: string;
  message: string;
  messageColor: string;
}[] = [];

export const AgentsWorkflowsView: React.FC<AgentsWorkflowsViewProps> = ({
  profile,
  timeWindow,
}) => {
  const [selectedDagNode, setSelectedDagNode] = useState<DagNodeKey>('router');
  const [logFilter, setLogFilter] = useState<LogLevelFilter>('ALL');

  const activeStage = DAG_STAGES.find((s) => s.key === selectedDagNode) ?? DAG_STAGES[2];
  const visibleLogs =
    logFilter === 'ALL' ? LOG_ENTRIES : LOG_ENTRIES.filter((entry) => entry.level === logFilter);
  const discoveredProcs = profile?.agents?.discovered_processes ?? [];

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="mt-4 rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
        <span>NOT CONFIGURED · NO AGENT ORCHESTRATOR ({discoveredProcs.length} local agent processes discovered)</span>
        <span className="px-2 py-0.5 rounded bg-surface-container-high font-badge-caps text-[9px] uppercase">NOT CONFIGURED</span>
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-gutter">
        {[
          { label: 'ACTIVE AGENTS', val: profile?.agents?.configured ? String(discoveredProcs.length) : 'NOT CONFIGURED' },
          { label: 'IDLE AGENTS', val: 'NOT CONFIGURED' },
          { label: 'FAILED AGENTS', val: 'NOT CONFIGURED' },
          { label: 'TASK QUEUE / ACTIVE WORKFLOWS', val: 'NOT CONFIGURED' },
          { label: 'COMPLETED TASKS', val: 'NOT CONFIGURED' },
          { label: 'FAILED TASKS', val: 'NOT CONFIGURED' },
          { label: 'LAST HEARTBEAT', val: 'NOT CONFIGURED' },
          { label: 'AGENT REGISTRY', val: `${discoveredProcs.length} PROC` },
        ].map((k) => (
          <div key={k.label} className="bg-surface-container rounded-xl p-space-md">
            <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">{k.label}</div>
            <div className="font-mono-data text-mono-data text-on-surface mt-1">{k.val}</div>
          </div>
        ))}
      </div>
      {discoveredProcs.length > 0 && (
        <div className="bg-surface-container rounded-xl p-space-lg">
          <div className="font-panel-heading text-panel-heading uppercase text-on-surface mb-2">
            AGENT REGISTRY (DISCOVERED LOCAL PROCESSES — NO ORCHESTRATOR)
          </div>
          <div className="flex flex-col gap-1 font-mono-data text-mono-data">
            {discoveredProcs.map((p) => (
              <div key={p.pid} className="flex justify-between bg-surface-container-low rounded px-3 py-1.5">
                <span className="text-primary">{p.name} (PID {p.pid})</span>
                <span className="text-on-surface-variant">CPU: {p.cpu_sec}s · RAM: {p.ram_mb} MB</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {/* Sector Header & Freshness Legend */}
      <div className="flex flex-wrap items-center justify-between gap-space-md pt-space-md">
        <div className="flex items-center gap-space-md min-w-0">
          <span className="px-space-sm py-space-xs rounded-lg bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
            06 // WORKFLOWS
          </span>
          <span className="font-panel-heading text-panel-heading uppercase text-on-surface truncate">
            Agents &amp; Workflow Execution
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant hidden sm:inline">
            ORCHESTRATOR v4.2.1 · {timeWindow.toUpperCase()}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
            NOT IMPLEMENTED
          </span>
        </div>
      </div>

      {/* Top KPI Strip (6 columns) */}
      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-gutter">
        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Active Agents
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps">
              UNAVAIL
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">UNAVAIL</span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">No orchestrator feed</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Queue Depth
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps">
              UNAVAIL
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">
              UNAVAIL
            </span>
          </div>
          <div className="w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden" />
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Step Completion
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps">
              UNAVAIL
            </span>
          </div>
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">UNAVAIL</span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">NOT IMPLEMENTED</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Avg Duration
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps">
              UNAVAIL
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">UNAVAIL</span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">p95: —</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Retry Count
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps">
              UNAVAIL
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">
              UNAVAIL
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">NOT IMPLEMENTED</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-error to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Failure Count
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps">
              UNAVAIL
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">UNAVAIL</span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">NOT IMPLEMENTED</span>
        </div>
      </div>

      {/* Asymmetric Split: Execution DAG (8 cols) + Queue Breakdown (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <div className="xl:col-span-8 bg-surface-container rounded-xl p-space-xl shadow-md flex flex-col gap-space-lg relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[20px]">account_tree</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Execution DAG // Pipeline Status
              </h2>
            </div>
            <div className="flex items-center gap-space-sm">
              <span className="px-space-sm py-space-xs rounded bg-surface-container-low font-mono-data text-mono-data text-on-surface-variant">
                DAG_ID: wf-z440-prod-09
              </span>
              <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps">
                INACTIVE
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-5 gap-space-md items-center bg-surface-container-lowest rounded-xl p-space-lg">
            {DAG_STAGES.map((stage) => {
              const selected = selectedDagNode === stage.key;
              return (
                <button
                  key={stage.key}
                  type="button"
                  onClick={() => setSelectedDagNode(stage.key)}
                  className={`text-left rounded-lg p-space-md flex flex-col gap-space-xs transition-all cursor-pointer ${
                    selected
                      ? 'bg-surface-bright ring-1 ring-primary-container shadow-md'
                      : 'bg-surface-container-high hover:bg-surface-bright shadow-sm'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className={`font-kpi-label text-kpi-label uppercase ${stage.labelColor}`}>
                      {stage.label}
                    </span>
                    <span
                      className={`w-2 h-2 rounded-full ${stage.dotColor} ${stage.dotPulse ? 'animate-pulse' : ''}`}
                    />
                  </div>
                  <span className={`font-mono-data text-mono-data ${stage.statusColor}`}>{stage.statusText}</span>
                  <span className="font-mono-data text-mono-data text-on-surface-variant">{stage.avgText}</span>
                </button>
              );
            })}
          </div>

          <div className="bg-surface-container-low rounded-lg p-space-md flex flex-wrap items-center justify-between gap-space-md">
            <div className="flex items-center gap-space-md min-w-0">
              <span className="material-symbols-outlined text-primary text-[18px]">info</span>
              <span className="font-mono-data text-mono-data text-on-surface">{activeStage.inspectorTitle}</span>
            </div>
            <span className="font-mono-data text-mono-data text-on-surface-variant">{activeStage.inspectorMeta}</span>
          </div>
        </div>

        {/* Queue Breakdown */}
        <div className="xl:col-span-4 bg-surface-container rounded-xl p-space-xl shadow-md flex flex-col justify-between gap-space-lg relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-secondary text-[20px]">layers</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Queue Breakdown
              </h2>
            </div>
            <span className="px-space-xs py-0.5 rounded bg-tertiary-container text-on-tertiary-container font-badge-caps text-badge-caps">
              INACTIVE
            </span>
          </div>
          <div className="flex flex-col gap-space-md">
            {[
              { label: 'CRITICAL', count: 'UNAVAILABLE', pct: 0, textColor: 'text-on-surface-variant', barColor: 'bg-outline' },
              { label: 'HIGH PRIORITY', count: 'UNAVAILABLE', pct: 0, textColor: 'text-on-surface-variant', barColor: 'bg-outline' },
              { label: 'NORMAL', count: 'UNAVAILABLE', pct: 0, textColor: 'text-on-surface-variant', barColor: 'bg-outline' },
              { label: 'BATCH / IDLE', count: 'UNAVAILABLE', pct: 0, textColor: 'text-on-surface-variant', barColor: 'bg-outline' },
            ].map((q) => (
              <div key={q.label} className="flex flex-col gap-space-xs">
                <div className="flex justify-between font-mono-data text-mono-data">
                  <span className={q.textColor}>{q.label}</span>
                  <span className="text-on-surface">{q.count}</span>
                </div>
                <div className="w-full h-2 bg-surface-container-lowest rounded-full overflow-hidden">
                  <div className={`h-full ${q.barColor} rounded-full`} style={{ width: `${q.pct}%` }} />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Active Agent Workloads */}
      <div className="flex flex-col gap-space-md">
        <div className="flex items-center justify-between">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
            Active Agent Workloads
          </h2>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            NOT IMPLEMENTED
          </span>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg shadow-md font-mono-data text-mono-data text-on-surface-variant text-center">
          NOT IMPLEMENTED — No active agent orchestrator feed connected to collector.
        </div>
      </div>

      {/* Live Agent Execution Log */}
      <div className="bg-surface-container rounded-xl p-space-xl shadow-md flex flex-col gap-space-md relative overflow-hidden">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
        <div className="flex flex-wrap items-center justify-between gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary text-[20px]">terminal</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              Live Agent Execution Log
            </h2>
          </div>
          <div className="flex items-center gap-space-xs bg-surface-container-low p-space-xs rounded-lg">
            {(['ALL', 'INFO', 'WARN', 'ERROR'] as LogLevelFilter[]).map((lvl) => {
              const active = logFilter === lvl;
              return (
                <button
                  key={lvl}
                  type="button"
                  onClick={() => setLogFilter(lvl)}
                  className={`px-space-sm py-space-xs rounded font-button-label text-button-label cursor-pointer transition-colors ${
                    active
                      ? 'bg-secondary-container text-on-secondary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-high'
                  }`}
                >
                  {lvl}
                </button>
              );
            })}
          </div>
        </div>
        <div className="bg-surface-container-lowest rounded-lg overflow-x-auto max-h-80">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-high sticky top-0">
              <tr className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                <th className="py-space-sm px-space-md">Timestamp</th>
                <th className="py-space-sm px-space-md">Agent</th>
                <th className="py-space-sm px-space-md">Level</th>
                <th className="py-space-sm px-space-md">Freshness</th>
                <th className="py-space-sm px-space-md">Duration</th>
                <th className="py-space-sm px-space-md">Message</th>
              </tr>
            </thead>
            <tbody className="font-mono-data text-mono-data">
              {visibleLogs.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-space-md px-space-md text-center text-on-surface-variant">
                    NOT IMPLEMENTED — No agent execution log collector connected.
                  </td>
                </tr>
              ) : (
                visibleLogs.map((row) => (
                  <tr key={`${row.timestamp}-${row.agent}`} className="hover:bg-surface-container-low transition-colors">
                    <td className="py-space-sm px-space-md text-on-surface-variant tabular-nums">{row.timestamp}</td>
                    <td className={`py-space-sm px-space-md ${row.agentColor}`}>{row.agent}</td>
                    <td className={`py-space-sm px-space-md ${row.levelColor}`}>{row.level}</td>
                    <td className="py-space-sm px-space-md">
                      <span className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps ${row.freshnessClass}`}>
                        {row.freshness}
                      </span>
                    </td>
                    <td className={`py-space-sm px-space-md ${row.durationColor} tabular-nums`}>{row.duration}</td>
                    <td className={`py-space-sm px-space-md ${row.messageColor}`}>{row.message}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
