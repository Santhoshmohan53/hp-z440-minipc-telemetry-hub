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
    labelColor: 'text-primary',
    dotColor: 'bg-primary-container',
    statusText: '100% OK',
    statusColor: 'text-on-surface',
    avgText: '42ms avg',
    inspectorTitle: 'Stage 01. Ingest — Payload validation & schema normalization',
    inspectorMeta: 'Throughput: 440 tasks/min | Queue: 0',
  },
  {
    key: 'embed',
    label: '02. Embed',
    labelColor: 'text-primary',
    dotColor: 'bg-primary-container',
    statusText: '99.2% OK',
    statusColor: 'text-on-surface',
    avgText: '185ms avg',
    inspectorTitle: 'Stage 02. Embed — BGE-Large vectorization on GPU-0',
    inspectorMeta: 'Throughput: 425 tasks/min | Queue: 4',
  },
  {
    key: 'router',
    label: '03. Router',
    labelColor: 'text-primary',
    dotColor: 'bg-primary-container',
    dotPulse: true,
    statusText: '98.1% OK',
    statusColor: 'text-on-surface',
    avgText: '64ms avg',
    inspectorTitle: 'Stage 03. Router — Active dispatch to 14 worker threads',
    inspectorMeta: 'Throughput: 412 tasks/min | Queue: 18',
  },
  {
    key: 'tools',
    label: '04. Tools',
    labelColor: 'text-error',
    dotColor: 'bg-error',
    statusText: '2 Retries',
    statusColor: 'text-error',
    avgText: '890ms avg',
    inspectorTitle: 'Stage 04. Tools — External API & sandbox execution (2 retries)',
    inspectorMeta: 'Throughput: 390 tasks/min | Queue: 24',
  },
  {
    key: 'commit',
    label: '05. Commit',
    labelColor: 'text-secondary',
    dotColor: 'bg-secondary-container',
    statusText: '96.4% OK',
    statusColor: 'text-on-surface',
    avgText: '239ms avg',
    inspectorTitle: 'Stage 05. Commit — State persistence & audit log flush',
    inspectorMeta: 'Throughput: 388 tasks/min | Queue: 2',
  },
];

const LOG_ENTRIES = [
  {
    timestamp: '14:22:09.412',
    agent: 'coder-v4-alpha',
    agentColor: 'text-primary',
    level: 'INFO' as const,
    levelColor: 'text-primary',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
    duration: '1.12s',
    durationColor: 'text-on-surface',
    message: 'Completed AST_REFACTOR on module telemetry_parser.py',
    messageColor: 'text-on-surface',
  },
  {
    timestamp: '14:22:07.105',
    agent: 'qa-verifier-01',
    agentColor: 'text-error',
    level: 'WARN' as const,
    levelColor: 'text-tertiary',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
    duration: '2.95s',
    durationColor: 'text-on-surface',
    message: 'Tool timeout in SANDBOX_EXEC; scheduling retry #2',
    messageColor: 'text-on-surface',
  },
  {
    timestamp: '14:22:04.889',
    agent: 'rag-indexer-02',
    agentColor: 'text-secondary',
    level: 'INFO' as const,
    levelColor: 'text-primary',
    freshness: 'CALCULATED',
    freshnessClass: 'bg-secondary-container text-on-secondary-container',
    duration: '0.84s',
    durationColor: 'text-on-surface',
    message: 'Upserted 256 embeddings to Qdrant collection z440_docs',
    messageColor: 'text-on-surface',
  },
  {
    timestamp: '14:21:58.204',
    agent: 'qa-verifier-01',
    agentColor: 'text-error',
    level: 'ERROR' as const,
    levelColor: 'text-error',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
    duration: '4.01s',
    durationColor: 'text-error',
    message: 'AssertionError in test_pipeline_commit: expected 200, got 503',
    messageColor: 'text-error',
  },
  {
    timestamp: '14:21:55.019',
    agent: 'log-triage-bot',
    agentColor: 'text-tertiary',
    level: 'INFO' as const,
    levelColor: 'text-primary',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-tertiary-container text-on-tertiary-container',
    duration: '0.48s',
    durationColor: 'text-on-surface',
    message: 'Synthetic load spike injected: +15% queue depth',
    messageColor: 'text-on-surface',
  },
];

export const AgentsWorkflowsView: React.FC<AgentsWorkflowsViewProps> = ({
  machine,
  timeWindow,
  liveTick,
  isLiveStream,
}) => {
  const [selectedDagNode, setSelectedDagNode] = useState<DagNodeKey>('router');
  const [logFilter, setLogFilter] = useState<LogLevelFilter>('ALL');
  const [retryCount, setRetryCount] = useState<number>(7);

  const activeStage = DAG_STAGES.find((s) => s.key === selectedDagNode) ?? DAG_STAGES[2];
  const visibleLogs =
    logFilter === 'ALL' ? LOG_ENTRIES : LOG_ENTRIES.filter((entry) => entry.level === logFilter);

  const queueDepth = Math.max(
    42,
    (machine === 'z440' ? 128 : 84) + (isLiveStream ? (liveTick % 5) - 2 : 0),
  );

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl opacity-55 grayscale">
      <div className="mt-4 rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
        <span>INACTIVE SUBSYSTEM — NO AGENT WORKFLOW COLLECTOR FEED CONNECTED</span>
        <span className="px-2 py-0.5 rounded bg-surface-container-high font-badge-caps text-[9px] uppercase">INACTIVE</span>
      </div>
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
          <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase flex items-center gap-space-xs">
            <span
              className={`w-1.5 h-1.5 rounded-full bg-on-primary-container ${isLiveStream ? 'animate-pulse' : ''}`}
            />
            INACTIVE
          </span>
          <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
            CALCULATED
          </span>
          <span className="px-space-sm py-space-xs rounded-full bg-tertiary-container text-on-tertiary-container font-badge-caps text-badge-caps uppercase">
            INACTIVE
          </span>
          <button
            type="button"
            onClick={() => setRetryCount(0)}
            className="px-space-md py-space-xs rounded-lg bg-surface-container-high hover:bg-surface-bright text-on-surface font-button-label text-button-label transition-colors flex items-center gap-space-xs cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">refresh</span>Flush Retries
          </button>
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
            <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps">
              INACTIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
              14<span className="text-on-surface-variant font-mono-data text-mono-data">/16</span>
            </span>
            <svg className="w-16 h-6 text-primary-container" fill="none" viewBox="0 0 64 24">
              <path
                d="M2 18 L12 14 L22 16 L32 8 L42 10 L52 4 L62 6"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            </svg>
          </div>
          <span className="font-mono-data text-mono-data text-primary">87.5% pool utilization</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Queue Depth
            </span>
            <span className="px-space-xs py-0.5 rounded bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps">
              CALC
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
              {queueDepth}
            </span>
            <span className="font-mono-data text-mono-data text-secondary">+14/min</span>
          </div>
          <div className="w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
            <div className="h-full bg-secondary-container rounded-full" style={{ width: '64%' }} />
          </div>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Step Completion
            </span>
            <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps">
              INACTIVE
            </span>
          </div>
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">96.4%</span>
            <svg className="w-9 h-9 -rotate-90 text-primary-container" viewBox="0 0 36 36">
              <circle cx="18" cy="18" fill="none" r="14" stroke="currentColor" strokeOpacity="0.18" strokeWidth="4" />
              <circle
                cx="18"
                cy="18"
                fill="none"
                r="14"
                stroke="currentColor"
                strokeDasharray="88"
                strokeDashoffset="4"
                strokeLinecap="round"
                strokeWidth="4"
              />
            </svg>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">1,842 / 1,910 steps</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Avg Duration
            </span>
            <span className="px-space-xs py-0.5 rounded bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps">
              CALC
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">1.42s</span>
            <span className="font-mono-data text-mono-data text-primary">-0.18s</span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">p95: 3.10s</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Retry Count
            </span>
            <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps">
              INACTIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
              {retryCount}
            </span>
            <span className="font-mono-data text-mono-data text-tertiary">{timeWindow} window</span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">Backoff: exponential</span>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm relative overflow-hidden">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-error to-transparent" />
          <div className="flex items-center justify-between gap-space-xs">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
              Failure Count
            </span>
            <span className="px-space-xs py-0.5 rounded bg-error-container text-on-error-container font-badge-caps text-badge-caps">
              INACTIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-error tabular-nums">2</span>
            <span className="font-mono-data text-mono-data text-error">0.10%</span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">Last: 4m 12s ago</span>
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
              { label: 'CRITICAL', count: '12 tasks', pct: 18, textColor: 'text-error', barColor: 'bg-error' },
              {
                label: 'HIGH PRIORITY',
                count: '46 tasks',
                pct: 52,
                textColor: 'text-primary',
                barColor: 'bg-primary-container',
              },
              {
                label: 'NORMAL',
                count: '54 tasks',
                pct: 68,
                textColor: 'text-secondary',
                barColor: 'bg-secondary-container',
              },
              {
                label: 'BATCH / IDLE',
                count: '16 tasks',
                pct: 24,
                textColor: 'text-on-surface-variant',
                barColor: 'bg-surface-bright',
              },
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
            4 Primary Workers Shown
          </span>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
          {[
            {
              name: 'coder-v4-alpha',
              nameColor: 'text-primary',
              badge: 'INACTIVE',
              badgeClass: 'bg-primary-container text-on-primary-container',
              step: 'Step: AST_REFACTOR',
              pct: 84,
              pctColor: 'text-on-surface',
              barColor: 'bg-primary-container',
              vram: 'VRAM: 6.2 GB',
              dur: 'Dur: 1.12s',
            },
            {
              name: 'rag-indexer-02',
              nameColor: 'text-secondary',
              badge: 'CALC',
              badgeClass: 'bg-secondary-container text-on-secondary-container',
              step: 'Step: VECTOR_UPSERT',
              pct: 62,
              pctColor: 'text-on-surface',
              barColor: 'bg-secondary-container',
              vram: 'VRAM: 3.8 GB',
              dur: 'Dur: 0.84s',
            },
            {
              name: 'qa-verifier-01',
              nameColor: 'text-error',
              badge: 'RETRY',
              badgeClass: 'bg-error-container text-on-error-container',
              step: 'Step: SANDBOX_EXEC',
              pct: 41,
              pctColor: 'text-error',
              barColor: 'bg-error',
              vram: 'VRAM: 2.1 GB',
              dur: 'Dur: 2.95s',
            },
            {
              name: 'log-triage-bot',
              nameColor: 'text-tertiary',
              badge: 'SIM',
              badgeClass: 'bg-tertiary-container text-on-tertiary-container',
              step: 'Step: ANOMALY_SCAN',
              pct: 95,
              pctColor: 'text-on-surface',
              barColor: 'bg-tertiary-container',
              vram: 'VRAM: 1.4 GB',
              dur: 'Dur: 0.48s',
            },
          ].map((agent) => (
            <div key={agent.name} className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
              <div className="flex items-center justify-between">
                <span className={`font-mono-data text-mono-data ${agent.nameColor} font-bold`}>
                  {agent.name}
                </span>
                <span className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps ${agent.badgeClass}`}>
                  {agent.badge}
                </span>
              </div>
              <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
                <span>{agent.step}</span>
                <span className={agent.pctColor}>{agent.pct}%</span>
              </div>
              <div className="w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
                <div className={`h-full ${agent.barColor} rounded-full`} style={{ width: `${agent.pct}%` }} />
              </div>
              <div className="flex justify-between font-mono-data text-mono-data text-on-surface-variant">
                <span>{agent.vram}</span>
                <span>{agent.dur}</span>
              </div>
            </div>
          ))}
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
              {visibleLogs.map((row) => (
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
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
