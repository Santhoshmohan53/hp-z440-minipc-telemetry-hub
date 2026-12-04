import React, { useState } from 'react';
import type { ApiMetricsSummary } from '../App';
import { formatMetricValue } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface RuntimeApiViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  apiMetrics?: ApiMetricsSummary | null;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type EndpointScope = 'all' | 'local' | 'hub';

interface EndpointRow {
  method: 'POST' | 'GET' | 'PUT';
  methodClass: string;
  path: string;
  target: string;
  scope: Exclude<EndpointScope, 'all'>;
  reqPerSec: string;
  p50: string;
  p95: string;
  p95Color?: string;
  p99: string;
  p99Color?: string;
  okPct: string;
  warnPct: string;
  errPct: string;
  status: 'HEALTHY' | 'DEGRADED';
  striped: boolean;
}

const ENDPOINTS: EndpointRow[] = [
  {
    method: 'POST',
    methodClass: 'bg-primary-container/20 text-primary',
    path: '/v1/chat/completions',
    target: 'LOCAL:8080',
    scope: 'local',
    reqPerSec: '412.6',
    p50: '6.1ms',
    p95: '24.8ms',
    p99: '78.2ms',
    p99Color: 'text-tertiary-fixed-dim',
    okPct: '99.4%',
    warnPct: '0.5%',
    errPct: '0.1%',
    status: 'HEALTHY',
    striped: true,
  },
  {
    method: 'GET',
    methodClass: 'bg-secondary-container/30 text-secondary',
    path: '/api/v1/telemetry/stream',
    target: 'LOCAL:8080',
    scope: 'local',
    reqPerSec: '284.0',
    p50: '1.8ms',
    p95: '5.4ms',
    p99: '12.1ms',
    okPct: '100%',
    warnPct: '0.0%',
    errPct: '0.0%',
    status: 'HEALTHY',
    striped: false,
  },
  {
    method: 'POST',
    methodClass: 'bg-primary-container/20 text-primary',
    path: '/hub/v2/embeddings',
    target: 'HUB:8443',
    scope: 'hub',
    reqPerSec: '218.4',
    p50: '8.9ms',
    p95: '41.2ms',
    p95Color: 'text-tertiary-fixed-dim',
    p99: '118.5ms',
    p99Color: 'text-error',
    okPct: '97.2%',
    warnPct: '1.9%',
    errPct: '0.9%',
    status: 'DEGRADED',
    striped: true,
  },
  {
    method: 'GET',
    methodClass: 'bg-secondary-container/30 text-secondary',
    path: '/hub/v1/nodes/heartbeat',
    target: 'HUB:8443',
    scope: 'hub',
    reqPerSec: '196.0',
    p50: '2.1ms',
    p95: '6.8ms',
    p99: '14.2ms',
    okPct: '99.9%',
    warnPct: '0.1%',
    errPct: '0.0%',
    status: 'HEALTHY',
    striped: false,
  },
  {
    method: 'POST',
    methodClass: 'bg-primary-container/20 text-primary',
    path: '/v1/vector/upsert',
    target: 'LOCAL:6333',
    scope: 'local',
    reqPerSec: '164.2',
    p50: '4.7ms',
    p95: '15.9ms',
    p99: '39.4ms',
    okPct: '99.1%',
    warnPct: '0.8%',
    errPct: '0.1%',
    status: 'HEALTHY',
    striped: true,
  },
  {
    method: 'PUT',
    methodClass: 'bg-tertiary-container/30 text-tertiary-fixed-dim',
    path: '/hub/v1/cache/invalidate',
    target: 'HUB:8443',
    scope: 'hub',
    reqPerSec: '88.5',
    p50: '3.4ms',
    p95: '11.2ms',
    p99: '28.0ms',
    okPct: '98.8%',
    warnPct: '1.2%',
    errPct: '0.0%',
    status: 'HEALTHY',
    striped: false,
  },
];

const ERROR_TRACES = [
  {
    time: '14:22:09.412',
    traceId: 'tr_9f8a21c4',
    status: '503',
    statusClass: 'bg-error-container text-on-error-container',
    endpoint: 'POST /hub/v2/embeddings',
    source: 'minipc-hub-01',
    unit: 'ms (118.5)',
    diagnostic: 'FRESH (2s) • Upstream worker queue saturated (442/512)',
    diagClass: 'text-error',
    striped: true,
  },
  {
    time: '14:21:54.108',
    traceId: 'tr_7c3d10b9',
    status: '429',
    statusClass: 'bg-secondary-container text-on-secondary-container',
    endpoint: 'POST /v1/chat/completions',
    source: 'z440-local-api',
    unit: 'req/s (1004)',
    diagnostic: 'FRESH (17s) • Token bucket burst limit exceeded by client_04',
    diagClass: 'text-secondary',
    striped: false,
  },
  {
    time: '14:20:11.884',
    traceId: 'tr_4e1b99a2',
    status: '504',
    statusClass: 'bg-error-container text-on-error-container',
    endpoint: 'POST /v1/vector/upsert',
    source: 'z440-qdrant',
    unit: 'ms (5002.0)',
    diagnostic: 'AGING (2m) • HNSW index lock timeout during batch flush',
    diagClass: 'text-on-surface-variant',
    striped: true,
  },
];

export const RuntimeApiView: React.FC<RuntimeApiViewProps> = ({
  liveConnected = false,
  apiMetrics = null,
  timeWindow,
  isLiveStream,
}) => {
  const [scope, setScope] = useState<EndpointScope>('all');
  const reqRate = apiMetrics?.rps ?? 0;

  const liveRouteRows: EndpointRow[] = (apiMetrics?.routes ?? []).map((r, idx) => ({
    method: r.path.includes('incidents') ? 'POST' : 'GET',
    methodClass: 'bg-primary-container/20 text-primary',
    path: r.path,
    target: 'MINIPC:8085',
    scope: 'hub',
    reqPerSec: r.rps.toFixed(3),
    p50: '—',
    p95: r.p95_ms !== null ? `${r.p95_ms}ms` : 'UNAVAIL',
    p99: '—',
    okPct: r.count > 0 ? `${(((r.count - r.errors) * 100) / r.count).toFixed(1)}%` : '—',
    warnPct: '0%',
    errPct: r.count > 0 ? `${((r.errors * 100) / r.count).toFixed(1)}%` : '0%',
    status: r.errors > 0 ? 'DEGRADED' : 'HEALTHY',
    striped: idx % 2 === 1,
  }));

  const visibleEndpoints =
    scope === 'local' ? [] : liveRouteRows;

  return (
    <div className="flex flex-col w-full py-space-lg gap-space-xl">
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
        <span>
          {apiMetrics
            ? `LIVE COLLECTOR API (:8085) — ${apiMetrics.total_requests} REQUESTS · AVG ${formatMetricValue(apiMetrics.avg_latency_ms, 'ms', 2)} · P95 ${formatMetricValue(apiMetrics.p95_latency_ms, 'ms', 2)} · 5XX ${apiMetrics.error_count}`
            : 'COLLECTOR API (:8085) — WAITING FOR INSTRUMENTATION DATA'}
        </span>
        <span className="px-2 py-0.5 rounded bg-surface-container-high font-badge-caps text-[9px] uppercase">
          {liveConnected && apiMetrics ? 'LIVE' : 'UNAVAILABLE'}
        </span>
      </div>
      {/* Sub-header & KPI Section */}
      <section className="flex flex-col gap-space-md">
        <div className="flex flex-wrap items-center justify-between gap-space-md">
          <div className="flex flex-wrap items-center gap-space-md">
            <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
              SECTOR 05 // RUNTIME &amp; API
            </span>
            <span className="font-mono-data text-mono-data text-on-surface-variant">
              INGRESS: 127.0.0.1:8080 • HUB: 10.0.4.12:8443
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-space-sm">
            {[
              { id: 'all' as EndpointScope, label: 'ALL ENDPOINTS (14)' },
              { id: 'local' as EndpointScope, label: 'LOCAL Z440 (8)' },
              { id: 'hub' as EndpointScope, label: 'MINIPC HUB (6)' },
            ].map((btn) => {
              const active = scope === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setScope(btn.id)}
                  className={`px-space-md py-space-xs rounded-lg font-button-label text-button-label transition-all cursor-pointer ${
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'bg-surface-container-low text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                  }`}
                >
                  {btn.label}
                </button>
              );
            })}
            <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-primary font-badge-caps text-badge-caps flex items-center gap-space-xs">
              <span
                className={`w-2 h-2 rounded-full bg-primary-container ${isLiveStream ? 'animate-pulse' : ''}`}
              />
              {isLiveStream ? 'INACTIVE • NO FEED' : 'STREAM PAUSED'}
            </span>
          </div>
        </div>

        {/* 4 KPI Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
          {/* Aggregate Request Rate */}
          <div className="relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col justify-between gap-space-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  AGGREGATE REQUEST RATE
                </span>
                <div className="flex items-baseline gap-space-sm">
                  <span className="font-kpi-value-hero text-kpi-value-hero text-primary tabular-nums">
                    {reqRate.toLocaleString()}
                  </span>
                  <span className="font-mono-data text-mono-data text-on-surface-variant">req/s</span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-primary font-badge-caps text-badge-caps">
                +12.4%
              </span>
            </div>
            <div className="w-full h-12 text-primary-container">
              <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 240 48">
                <defs>
                  <linearGradient id="reqGradRuntime" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.35" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
                  </linearGradient>
                </defs>
                <path
                  d="M0,38 L20,34 L40,36 L60,26 L80,28 L100,19 L120,22 L140,14 L160,18 L180,10 L200,15 L220,8 L240,12 L240,48 L0,48 Z"
                  fill="url(#reqGradRuntime)"
                />
                <path
                  d="M0,38 L20,34 L40,36 L60,26 L80,28 L100,19 L120,22 L140,14 L160,18 L180,10 L200,15 L220,8 L240,12"
                  fill="none"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                />
              </svg>
            </div>
            <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
              <span>LOCAL: 940 req/s</span>
              <span>HUB: 542 req/s</span>
            </div>
          </div>

          {/* HTTP Status Distribution */}
          <div className="relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col justify-between gap-space-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  HTTP STATUS DISTRIBUTION
                </span>
                <div className="flex items-baseline gap-space-sm">
                  <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
                    {apiMetrics && apiMetrics.total_requests > 0
                      ? `${(((apiMetrics.total_requests - apiMetrics.error_count) * 100) / apiMetrics.total_requests).toFixed(1)}%`
                      : 'UNAVAIL'}
                  </span>
                  <span className="font-mono-data text-mono-data text-primary">OK</span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-error-container text-on-error-container font-badge-caps text-badge-caps">
                {apiMetrics ? `${apiMetrics.error_count} 5xx` : 'UNAVAIL'}
              </span>
            </div>
            <div className="flex flex-col gap-space-xs">
              <div className="w-full h-3 rounded-full bg-surface-container-lowest overflow-hidden flex">
                <div className="h-full bg-primary-container" style={{ width: apiMetrics && apiMetrics.total_requests > 0 ? '100%' : '0%' }} />
              </div>
              <div className="flex items-center justify-between font-mono-data text-mono-data">
                <span className="text-primary">Total: {apiMetrics?.total_requests ?? 'UNAVAIL'}</span>
                <span className="text-error">5xx: {apiMetrics?.error_count ?? 'UNAVAIL'}</span>
              </div>
            </div>
            <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
              <span>AVG: {formatMetricValue(apiMetrics?.avg_latency_ms, 'ms', 2)}</span>
              <span>P95: {formatMetricValue(apiMetrics?.p95_latency_ms, 'ms', 2)}</span>
            </div>
          </div>

          {/* Global Latency */}
          <div className="relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col justify-between gap-space-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-tertiary-container to-transparent" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  GLOBAL LATENCY (P50 / P95 / P99)
                </span>
                <div className="flex items-baseline gap-space-sm">
                  <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
                    18.4
                  </span>
                  <span className="font-mono-data text-mono-data text-on-surface-variant">ms P95</span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-secondary font-badge-caps text-badge-caps">
                SLA &lt; 50ms
              </span>
            </div>
            <div className="grid grid-cols-3 gap-space-sm">
              <div className="rounded-lg bg-surface-container-low p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant">P50</span>
                <span className="font-kpi-value text-kpi-value text-primary tabular-nums">4.2ms</span>
              </div>
              <div className="rounded-lg bg-surface-container-low p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant">P95</span>
                <span className="font-kpi-value text-kpi-value text-secondary tabular-nums">18.4ms</span>
              </div>
              <div className="rounded-lg bg-surface-container-low p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant">P99</span>
                <span className="font-kpi-value text-kpi-value text-tertiary-fixed-dim tabular-nums">64.9ms</span>
              </div>
            </div>
            <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
              <span>MAX SPIKE: 142ms</span>
              <span>UNIT: ms (HISTOGRAM)</span>
            </div>
          </div>

          {/* Stream & Queue Saturation */}
          <div className="relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col justify-between gap-space-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  STREAM &amp; QUEUE SATURATION
                </span>
                <div className="flex items-baseline gap-space-sm">
                  <span className="font-kpi-value-hero text-kpi-value-hero text-primary tabular-nums">42</span>
                  <span className="font-mono-data text-mono-data text-on-surface-variant">WS/SSE ACTIVE</span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-primary font-badge-caps text-badge-caps">
                QUEUE 31%
              </span>
            </div>
            <div className="flex flex-col gap-space-xs">
              <div className="flex justify-between font-mono-data text-mono-data text-on-surface-variant">
                <span>WORKER QUEUE DEPTH</span>
                <span className="text-on-surface">158 / 512 SLOTS</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-surface-container-lowest overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-primary-container to-secondary-container rounded-full"
                  style={{ width: '31%' }}
                />
              </div>
            </div>
            <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
              <span>SSE DROPS: 0</span>
              <span>BACKPRESSURE: NOMINAL</span>
            </div>
          </div>
        </div>
      </section>

      {/* Endpoint Matrix + Stream Health */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <div className="xl:col-span-8 relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[18px]">api</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                LOCAL &amp; HUB API ENDPOINT MATRIX
              </h2>
            </div>
            <div className="flex items-center gap-space-md font-mono-data text-mono-data text-on-surface-variant">
              <span>SORT: REQ/S DESC</span>
              <span>FRESHNESS: &lt; 1.2s</span>
            </div>
          </div>
          <div className="overflow-x-auto max-h-[420px]">
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 bg-surface-container-high z-10">
                <tr className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  <th className="py-space-sm px-space-md rounded-tl-lg">ENDPOINT &amp; METHOD</th>
                  <th className="py-space-sm px-space-sm">TARGET</th>
                  <th className="py-space-sm px-space-sm text-right">REQ/S</th>
                  <th className="py-space-sm px-space-sm text-right">P50</th>
                  <th className="py-space-sm px-space-sm text-right">P95</th>
                  <th className="py-space-sm px-space-sm text-right">P99</th>
                  <th className="py-space-sm px-space-sm text-right">2XX / 4XX / 5XX</th>
                  <th className="py-space-sm px-space-md rounded-tr-lg text-right">STATUS</th>
                </tr>
              </thead>
              <tbody className="font-mono-data text-mono-data">
                {visibleEndpoints.map((ep) => (
                  <tr
                    key={`${ep.method}-${ep.path}`}
                    className={`${ep.striped ? 'bg-surface-container-low/60 ' : ''}hover:bg-surface-container-high/80 transition-colors`}
                  >
                    <td className="py-space-sm px-space-md text-on-surface">
                      <span className={`px-space-xs py-0.5 rounded mr-space-xs ${ep.methodClass}`}>
                        {ep.method}
                      </span>
                      {ep.path}
                    </td>
                    <td className="py-space-sm px-space-sm text-on-surface-variant">{ep.target}</td>
                    <td className="py-space-sm px-space-sm text-right text-primary tabular-nums">
                      {ep.reqPerSec}
                    </td>
                    <td className="py-space-sm px-space-sm text-right tabular-nums">{ep.p50}</td>
                    <td className={`py-space-sm px-space-sm text-right tabular-nums ${ep.p95Color ?? ''}`}>
                      {ep.p95}
                    </td>
                    <td className={`py-space-sm px-space-sm text-right tabular-nums ${ep.p99Color ?? ''}`}>
                      {ep.p99}
                    </td>
                    <td className="py-space-sm px-space-sm text-right tabular-nums">
                      <span className="text-primary">{ep.okPct}</span> /{' '}
                      <span className="text-secondary">{ep.warnPct}</span> /{' '}
                      <span className={ep.errPct === '0.0%' ? 'text-on-surface-variant' : 'text-error'}>
                        {ep.errPct}
                      </span>
                    </td>
                    <td className="py-space-sm px-space-md text-right">
                      <span
                        className={`px-space-sm py-0.5 rounded-full font-badge-caps text-badge-caps ${
                          ep.status === 'HEALTHY'
                            ? 'bg-primary-container text-on-primary-container'
                            : 'bg-error-container text-on-error-container'
                        }`}
                      >
                        {ep.status}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="xl:col-span-4 relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-secondary text-[18px]">sensors</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                WS / SSE STREAM HEALTH
              </h2>
            </div>
            <span className="px-space-sm py-0.5 rounded bg-surface-container-high text-primary font-badge-caps text-badge-caps">
              42 ACTIVE
            </span>
          </div>

          <div className="grid grid-cols-2 gap-space-sm">
            <div className="rounded-lg bg-surface-container-low p-space-md flex items-center gap-space-md">
              <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 64 64">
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
                    strokeDashoffset="6.5"
                    strokeLinecap="round"
                    strokeWidth="6"
                  />
                </svg>
                <span className="absolute font-mono-data text-mono-data text-primary tabular-nums">96%</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant truncate">
                  WS UPTIME
                </span>
                <span className="font-kpi-value text-kpi-value text-on-surface tabular-nums">28</span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">1.2k msg/s</span>
              </div>
            </div>

            <div className="rounded-lg bg-surface-container-low p-space-md flex items-center gap-space-md">
              <div className="relative w-16 h-16 shrink-0 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 64 64">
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
                    className="text-secondary"
                    cx="32"
                    cy="32"
                    fill="none"
                    r="26"
                    stroke="currentColor"
                    strokeDasharray="163.36"
                    strokeDashoffset="16.3"
                    strokeLinecap="round"
                    strokeWidth="6"
                  />
                </svg>
                <span className="absolute font-mono-data text-mono-data text-secondary tabular-nums">90%</span>
              </div>
              <div className="flex flex-col min-w-0">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant truncate">
                  SSE CHANNELS
                </span>
                <span className="font-kpi-value text-kpi-value text-on-surface tabular-nums">14</span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">0 drops</span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              RATE-LIMIT &amp; QUEUE SATURATION
            </span>
            <div className="rounded-lg bg-surface-container-low p-space-md flex flex-col gap-space-sm">
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface">TOKEN BUCKET (LOCAL)</span>
                <span className="text-primary tabular-nums">412 / 1000 req/s</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                <div className="h-full bg-primary-container rounded-full" style={{ width: '41.2%' }} />
              </div>
            </div>
            <div className="rounded-lg bg-surface-container-low p-space-md flex flex-col gap-space-sm">
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface">HUB INGRESS QUEUE</span>
                <span className="text-error tabular-nums">442 / 512 slots (86%)</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                <div className="h-full bg-error rounded-full" style={{ width: '86.3%' }} />
              </div>
            </div>
            <div className="rounded-lg bg-surface-container-low p-space-md flex flex-col gap-space-sm">
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface">CONN POOL SATURATION</span>
                <span className="text-secondary tabular-nums">64 / 256 conns</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                <div className="h-full bg-secondary-container rounded-full" style={{ width: '25%' }} />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Recent API Error Trace Log */}
      <section className="relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-error via-tertiary-container to-transparent" />
        <div className="flex flex-wrap items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-error text-[18px]">bug_report</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              RECENT API ERROR TRACE LOG
            </h2>
          </div>
          <div className="flex items-center gap-space-md font-mono-data text-mono-data text-on-surface-variant">
            <span>BUFFER: LAST 50 TRACES</span>
            <span className="text-primary">DATA STATE: INACTIVE</span>
          </div>
        </div>
        <div className="overflow-x-auto max-h-[320px]">
          <table className="w-full text-left border-collapse">
            <thead className="sticky top-0 bg-surface-container-high z-10">
              <tr className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                <th className="py-space-sm px-space-md rounded-tl-lg">TIMESTAMP</th>
                <th className="py-space-sm px-space-sm">TRACE ID</th>
                <th className="py-space-sm px-space-sm">STATUS</th>
                <th className="py-space-sm px-space-sm">ENDPOINT</th>
                <th className="py-space-sm px-space-sm">SOURCE</th>
                <th className="py-space-sm px-space-sm">UNIT</th>
                <th className="py-space-sm px-space-md rounded-tr-lg">FRESHNESS &amp; DIAGNOSTIC</th>
              </tr>
            </thead>
            <tbody className="font-mono-data text-mono-data">
              {ERROR_TRACES.map((trace) => (
                <tr
                  key={trace.traceId}
                  className={`${trace.striped ? 'bg-surface-container-low/60 ' : ''}hover:bg-surface-container-high/80 transition-colors`}
                >
                  <td className="py-space-sm px-space-md text-on-surface-variant tabular-nums">
                    {trace.time}
                  </td>
                  <td className="py-space-sm px-space-sm text-primary">{trace.traceId}</td>
                  <td className="py-space-sm px-space-sm">
                    <span className={`px-space-xs py-0.5 rounded ${trace.statusClass}`}>{trace.status}</span>
                  </td>
                  <td className="py-space-sm px-space-sm text-on-surface">{trace.endpoint}</td>
                  <td className="py-space-sm px-space-sm text-on-surface-variant">{trace.source}</td>
                  <td className="py-space-sm px-space-sm text-on-surface-variant">{trace.unit}</td>
                  <td className={`py-space-sm px-space-md ${trace.diagClass}`}>{trace.diagnostic}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
