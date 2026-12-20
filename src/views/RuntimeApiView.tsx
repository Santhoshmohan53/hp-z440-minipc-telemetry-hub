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
  method: string;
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

export const RuntimeApiView: React.FC<RuntimeApiViewProps> = ({
  liveConnected = false,
  apiMetrics = null,
  isLiveStream,
}) => {
  const [scope, setScope] = useState<EndpointScope>('all');
  const reqRate = apiMetrics?.rps ?? null;

  const liveRouteRows: EndpointRow[] = (apiMetrics?.routes ?? []).map((r, idx) => {
    const method = (r.method ?? 'GET').toUpperCase();
    const methodClass =
      method === 'POST'
        ? 'bg-primary-container/20 text-primary'
        : method === 'PATCH' || method === 'PUT'
        ? 'bg-tertiary-container/30 text-tertiary-fixed-dim'
        : 'bg-secondary-container/30 text-secondary';
    const c2xx = r.count_2xx ?? Math.max(0, r.count - r.errors);
    const c4xx = r.count_4xx ?? 0;
    const c5xx = r.count_5xx ?? r.errors;
    return {
      method,
      methodClass,
      path: r.path,
      target: 'MINIPC:8085',
      scope: 'hub',
      reqPerSec: r.rps.toFixed(3),
      p50: r.p50_ms !== null && r.p50_ms !== undefined ? `${r.p50_ms}ms` : 'UNAVAIL',
      p95: r.p95_ms !== null ? `${r.p95_ms}ms` : 'UNAVAIL',
      p99: r.p99_ms !== null && r.p99_ms !== undefined ? `${r.p99_ms}ms` : 'UNAVAIL',
      okPct: r.count > 0 ? `${((c2xx * 100) / r.count).toFixed(1)}%` : 'UNAVAIL',
      warnPct: r.count > 0 ? `${((c4xx * 100) / r.count).toFixed(1)}%` : 'UNAVAIL',
      errPct: r.count > 0 ? `${((c5xx * 100) / r.count).toFixed(1)}%` : 'UNAVAIL',
      status: c5xx > 0 ? 'DEGRADED' : 'HEALTHY',
      striped: idx % 2 === 1,
    };
  });

  const visibleEndpoints =
    scope === 'local' ? [] : liveRouteRows;

  const totReq = apiMetrics?.total_requests ?? 0;
  const g2xx = apiMetrics?.count_2xx ?? Math.max(0, totReq - (apiMetrics?.error_count ?? 0));
  const g4xx = apiMetrics?.count_4xx ?? 0;
  const g5xx = apiMetrics?.count_5xx ?? (apiMetrics?.error_count ?? 0);
  const gOkPct = totReq > 0 ? `${((g2xx * 100) / totReq).toFixed(1)}%` : 'UNAVAIL';

  return (
    <div className="flex flex-col w-full py-space-lg gap-space-xl">
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
        <span>
          {apiMetrics
            ? `INSTRUMENTED API REQUESTS (:8085) — TOTAL REQUESTS: ${apiMetrics.total_requests} · WINDOW: ${apiMetrics.window_sec ?? 60}s (n=${apiMetrics.sample_population ?? 0}) · DB: ${apiMetrics.db_write_status ?? 'OK'} · INGESTION: ${apiMetrics.collector_ingestion_status ?? 'UNKNOWN'}`
            : 'INSTRUMENTED API REQUESTS (:8085) — WAITING FOR INSTRUMENTATION DATA'}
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
              HUB: 192.168.137.50:8085 • LOCAL API: UNAVAILABLE
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-space-sm">
            {[
              { id: 'all' as EndpointScope, label: `ALL ENDPOINTS (${liveRouteRows.length})` },
              { id: 'local' as EndpointScope, label: 'LOCAL Z440 (0)' },
              { id: 'hub' as EndpointScope, label: `MINIPC HUB (${liveRouteRows.length})` },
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
              {liveConnected && apiMetrics ? (isLiveStream ? 'LIVE' : 'STREAM PAUSED') : 'UNAVAILABLE'}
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
                  REQUESTS / SECOND (INSTRUMENTED API REQUESTS)
                </span>
                <div className="flex items-baseline gap-space-sm">
                  <span className="font-kpi-value-hero text-kpi-value-hero text-primary tabular-nums">
                    {reqRate !== null ? reqRate.toFixed(3) : 'UNAVAIL'}
                  </span>
                  <span className="font-mono-data text-mono-data text-on-surface-variant">req/s</span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-primary font-badge-caps text-badge-caps">
                {liveConnected && apiMetrics ? 'LIVE (60s)' : 'UNAVAILABLE'}
              </span>
            </div>
            <div className="w-full h-12 flex items-center font-mono-data text-mono-data text-on-surface-variant">
              {apiMetrics ? `${apiMetrics.total_requests} total requests recorded since collector start` : 'UNAVAILABLE'}
            </div>
            <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
              <span>LOCAL: UNAVAILABLE</span>
              <span>HUB :8085: {reqRate !== null ? `${reqRate.toFixed(3)} req/s` : 'UNAVAIL'}</span>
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
                    {gOkPct}
                  </span>
                  <span className="font-mono-data text-mono-data text-primary">2XX</span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-error-container text-on-error-container font-badge-caps text-badge-caps">
                {apiMetrics ? `${g4xx} 4xx · ${g5xx} 5xx` : 'UNAVAIL'}
              </span>
            </div>
            <div className="flex flex-col gap-space-xs">
              <div className="w-full h-3 rounded-full bg-surface-container-lowest overflow-hidden flex">
                <div className="h-full bg-primary-container" style={{ width: totReq > 0 ? `${(g2xx * 100) / totReq}%` : '0%' }} />
                <div className="h-full bg-secondary" style={{ width: totReq > 0 ? `${(g4xx * 100) / totReq}%` : '0%' }} />
                <div className="h-full bg-error" style={{ width: totReq > 0 ? `${(g5xx * 100) / totReq}%` : '0%' }} />
              </div>
              <div className="flex items-center justify-between font-mono-data text-mono-data">
                <span className="text-primary">2XX RESPONSES: {apiMetrics ? g2xx : 'UNSUPPORTED'}</span>
                <span className="text-secondary">4XX RESPONSES: {apiMetrics ? g4xx : 'UNSUPPORTED'}</span>
                <span className="text-error">5XX RESPONSES: {apiMetrics ? g5xx : 'UNSUPPORTED'}</span>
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
                  P50 LATENCY / P95 LATENCY / P99 LATENCY (n={apiMetrics?.sample_population ?? 0})
                </span>
                <div className="flex items-baseline gap-space-sm">
                  <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
                    {apiMetrics?.p95_latency_ms !== null && apiMetrics?.p95_latency_ms !== undefined
                      ? apiMetrics.p95_latency_ms.toFixed(2)
                      : 'UNAVAIL'}
                  </span>
                  <span className="font-mono-data text-mono-data text-on-surface-variant">ms P95</span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-secondary font-badge-caps text-badge-caps">
                {apiMetrics ? 'LIVE' : 'UNAVAIL'}
              </span>
            </div>
            <div className="grid grid-cols-3 gap-space-sm">
              <div className="rounded-lg bg-surface-container-low p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant">P50</span>
                <span className="font-kpi-value text-kpi-value text-primary tabular-nums">
                  {formatMetricValue(apiMetrics?.p50_latency_ms, 'ms', 2)}
                </span>
              </div>
              <div className="rounded-lg bg-surface-container-low p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant">P95</span>
                <span className="font-kpi-value text-kpi-value text-secondary tabular-nums">
                  {formatMetricValue(apiMetrics?.p95_latency_ms, 'ms', 2)}
                </span>
              </div>
              <div className="rounded-lg bg-surface-container-low p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant">P99</span>
                <span className="font-kpi-value text-kpi-value text-tertiary-fixed-dim tabular-nums">
                  {formatMetricValue(apiMetrics?.p99_latency_ms, 'ms', 2)}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
              <span>AVG: {formatMetricValue(apiMetrics?.avg_latency_ms, 'ms', 2)}</span>
              <span>UNIT: ms (RING BUFFER)</span>
            </div>
          </div>

          {/* Active SSE, DB Write & Collector Ingestion */}
          <div className="relative overflow-hidden rounded-xl bg-surface-container/90 backdrop-blur-md p-space-lg shadow-md flex flex-col justify-between gap-space-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  ACTIVE SSE CONNECTIONS
                </span>
                <div className="flex items-baseline gap-space-sm">
                  <span className="font-kpi-value-hero text-kpi-value-hero text-primary tabular-nums">
                    {apiMetrics?.active_sse_connections != null ? apiMetrics.active_sse_connections : 'UNSUPPORTED'}
                  </span>
                </div>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-primary font-badge-caps text-badge-caps">
                {apiMetrics?.active_sse_connections != null ? 'LIVE' : 'UNSUPPORTED'}
              </span>
            </div>
            <div className="flex flex-col gap-1 font-mono-data text-[11px]">
              <div className="flex justify-between">
                <span className="text-on-surface-variant">DATABASE WRITE STATUS</span>
                <span className={apiMetrics?.db_write_status === 'OK' ? 'text-primary' : 'text-error'}>
                  {apiMetrics?.db_write_status ?? 'UNKNOWN'} (Q: {apiMetrics?.db_queue_depth ?? 0})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-on-surface-variant">COLLECTOR INGESTION STATUS</span>
                <span className="text-on-surface">{apiMetrics?.collector_ingestion_status ?? 'UNKNOWN'}</span>
              </div>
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
              <span>SORT: COUNT DESC</span>
              <span>WINDOW: 60s TRAILING</span>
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
            <span className="px-space-sm py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps">
              UNAVAILABLE
            </span>
          </div>

          <div className="grid grid-cols-2 gap-space-sm">
            <div className="rounded-lg bg-surface-container-low p-space-md flex items-center gap-space-md">
              <div className="flex flex-col min-w-0">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant truncate">
                  WS UPTIME
                </span>
                <span className="font-kpi-value text-kpi-value text-on-surface-variant tabular-nums">UNAVAIL</span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">No WS server</span>
              </div>
            </div>

            <div className="rounded-lg bg-surface-container-low p-space-md flex items-center gap-space-md">
              <div className="flex flex-col min-w-0">
                <span className="font-kpi-label text-kpi-label text-on-surface-variant truncate">
                  SSE CHANNELS
                </span>
                <span className="font-kpi-value text-kpi-value text-primary tabular-nums">
                  {apiMetrics?.active_sse_connections ?? 'UNAVAIL'}
                </span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">
                  {apiMetrics?.active_sse_connections !== undefined ? 'Active 1 Hz streams' : 'No gauge probe'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              RATE-LIMIT &amp; QUEUE SATURATION
            </span>
            <div className="rounded-lg bg-surface-container-low p-space-md font-mono-data text-mono-data text-on-surface-variant">
              UNAVAILABLE — Token bucket, ingress queue, and connection pool metrics are not instrumented.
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
            <span>NOT IMPLEMENTED</span>
            <span className="text-on-surface-variant">DATA STATE: UNAVAILABLE</span>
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
              <tr>
                <td colSpan={7} className="py-space-md px-space-md text-center text-on-surface-variant">
                  UNAVAILABLE — Per-request error trace buffer is not implemented on collector (:8085).
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
};
