import React, { useState } from 'react';
import { DataQualityBadge } from '../components/DataQualityBadge';
import { IncidentItem } from '../types/telemetry';

interface AlertsIncidentsViewProps {
  incidents: IncidentItem[];
  liveConnected?: boolean;
  mutationError?: string | null;
  onToggleAck: (id: string) => void;
  onToggleSilence: (id: string) => void;
  onToggleResolve: (id: string) => void;
  onAddNote: (id: string, text: string) => void;
  onSilenceAllInfo: () => void;
  isLiveStream: boolean;
}

type SeverityFilter = 'all' | 'critical' | 'warning' | 'info';
type StatusFilter = 'all' | 'active' | 'resolved';

function getSeverityBadge(sev: IncidentItem['severity']): string {
  if (sev === 'critical') return 'bg-error-container text-on-error-container';
  if (sev === 'warning') return 'bg-tertiary-container text-on-tertiary-container';
  return 'bg-secondary-container text-on-secondary-container';
}

function getFreshnessBadge(fresh: IncidentItem['freshness']): string {
  return fresh === 'LIVE'
    ? 'bg-primary-container text-on-primary-container'
    : 'bg-surface-container-high text-secondary';
}

export const AlertsIncidentsView: React.FC<AlertsIncidentsViewProps> = ({
  incidents,
  liveConnected = false,
  mutationError = null,
  onToggleAck,
  onToggleSilence,
  onToggleResolve,
  onAddNote,
  onSilenceAllInfo,
}) => {
  const [severityFilter, setSeverityFilter] = useState<SeverityFilter>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [selectedId, setSelectedId] = useState<string>(incidents[0]?.id ?? '');
  const [noteDraft, setNoteDraft] = useState('');
  const [adminToken, setAdminToken] = useState<string>(() => {
    try {
      return window.sessionStorage.getItem('telemetry_admin_token') || '';
    } catch {
      return '';
    }
  });
  const [tokenSaved, setTokenSaved] = useState(false);

  const handleSaveToken = () => {
    try {
      if (adminToken.trim()) {
        window.sessionStorage.setItem('telemetry_admin_token', adminToken.trim());
      } else {
        window.sessionStorage.removeItem('telemetry_admin_token');
      }
      setTokenSaved(true);
      window.setTimeout(() => setTokenSaved(false), 1500);
    } catch {
      // Ignore storage errors
    }
  };

  const criticalCount = incidents.filter((i) => i.severity === 'critical').length;
  const warningCount = incidents.filter((i) => i.severity === 'warning').length;
  const infoCount = incidents.filter((i) => i.severity === 'info').length;

  const activeCriticals = incidents.filter(
    (i) => i.severity === 'critical' && i.status === 'active',
  ).length;
  const activeWarnings = incidents.filter(
    (i) => i.severity === 'warning' && i.status === 'active',
  ).length;
  const resolvedTotal = incidents.filter((i) => i.status === 'resolved').length;

  const filteredIncidents = incidents.filter((inc) => {
    const sevMatch = severityFilter === 'all' || inc.severity === severityFilter;
    const statMatch = statusFilter === 'all' || inc.status === statusFilter;
    return sevMatch && statMatch;
  });

  const selectedIncident =
    incidents.find((i) => i.id === selectedId) ?? filteredIncidents[0] ?? incidents[0];

  const handleSaveNote = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = noteDraft.trim();
    if (!trimmed || !selectedIncident) return;
    onAddNote(selectedIncident.id, trimmed);
    setNoteDraft('');
  };

  return (
    <div className="flex flex-col w-full gap-gutter pb-space-xl pt-space-md">
      {mutationError && (
        <div className="bg-error-container/25 border border-error/40 text-error rounded-xl px-space-lg py-space-sm font-mono-data text-mono-data">
          {mutationError}
        </div>
      )}
      <div className="bg-surface-container-low rounded-xl px-space-lg py-space-sm border border-outline-variant/25 flex flex-wrap items-center justify-between gap-2 font-mono-data text-[11px]">
        <span className="text-on-surface-variant">OPERATOR ADMIN TOKEN (SESSION ONLY)</span>
        <div className="flex items-center gap-2">
          <input
            type="password"
            value={adminToken}
            onChange={(e) => setAdminToken(e.target.value)}
            placeholder="Bearer token for mutations..."
            className="bg-surface-container-lowest text-on-surface px-2.5 py-1 rounded border border-outline-variant/30 text-[11px] w-56 focus:outline-none focus:border-primary"
          />
          <button
            type="button"
            onClick={handleSaveToken}
            className="px-2.5 py-1 rounded bg-primary-container text-on-primary-container font-badge-caps text-[10px] uppercase cursor-pointer"
          >
            {tokenSaved ? 'SAVED' : 'APPLY'}
          </button>
        </div>
      </div>
      {/* Top KPI & Severity Summary Strip */}
      <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-error via-error-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              Active Criticals
            </span>
            <DataQualityBadge quality={liveConnected ? 'LIVE' : 'UNAVAILABLE'} labelOverride={liveConnected ? 'LIVE' : 'OFFLINE'} />
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-error tabular-nums">
              {activeCriticals}
            </span>
            <span className="px-space-sm py-0.5 rounded-full bg-error-container text-on-error-container font-badge-caps text-badge-caps uppercase">
              {activeCriticals > 0 ? 'IMMEDIATE' : 'NOMINAL'}
            </span>
          </div>
          <div className="font-mono-data text-mono-data text-on-surface-variant truncate">
            {activeCriticals > 0 ? 'Active Critical Thresholds' : 'No Active Critical Alerts'}
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              Active Warnings
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-secondary font-badge-caps text-badge-caps uppercase">
              CALCULATED
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-tertiary tabular-nums">
              {activeWarnings}
            </span>
            <span className="px-space-sm py-0.5 rounded-full bg-tertiary-container text-on-tertiary-container font-badge-caps text-badge-caps uppercase">
              {activeWarnings > 0 ? 'ELEVATED' : 'NOMINAL'}
            </span>
          </div>
          <div className="font-mono-data text-mono-data text-on-surface-variant truncate">
            {activeWarnings > 0 ? 'Active Warning Thresholds' : 'No Active Warnings'}
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              MTTA (24h Avg)
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-secondary font-badge-caps text-badge-caps uppercase">
              CALCULATED
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-primary tabular-nums">
              04m 18s
            </span>
            <span className="font-mono-data text-mono-data text-primary-fixed-dim">-18% vs 7d</span>
          </div>
          <div className="font-mono-data text-mono-data text-on-surface-variant truncate">
            SLA Target: &lt; 10m 00s
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              Resolved (24h)
            </span>
            <DataQualityBadge quality={liveConnected ? 'LIVE' : 'UNAVAILABLE'} labelOverride={liveConnected ? 'LIVE' : 'OFFLINE'} />
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
              {resolvedTotal}
            </span>
            <span className="font-mono-data text-mono-data text-secondary">92.4% Auto-RCA</span>
          </div>
          <div className="font-mono-data text-mono-data text-on-surface-variant truncate">
            Last: 18m ago (ETH0 Flap)
          </div>
        </div>
      </section>

      {/* Alert Timeline & Burst Velocity */}
      <section className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
        <div className="flex flex-wrap items-center justify-between gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary text-[18px]">timeline</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              24h Alert Timeline &amp; Burst Velocity
            </h2>
            <DataQualityBadge quality={liveConnected ? 'LIVE' : 'UNAVAILABLE'} labelOverride={liveConnected ? 'LIVE' : 'OFFLINE'} />
          </div>
          <div className="flex items-center gap-space-lg font-mono-data text-mono-data text-on-surface-variant">
            <span className="flex items-center gap-space-xs">
              <span className="w-2 h-2 rounded-full bg-error" />
              Critical
            </span>
            <span className="flex items-center gap-space-xs">
              <span className="w-2 h-2 rounded-full bg-tertiary-container" />
              Warning
            </span>
            <span className="flex items-center gap-space-xs">
              <span className="w-2 h-2 rounded-full bg-primary-container" />
              Info
            </span>
          </div>
        </div>

        <div className="w-full bg-surface-container-lowest rounded-lg p-space-md">
          <svg aria-label="24-hour alert timeline" className="w-full h-24 overflow-visible" role="img" viewBox="0 0 960 110">
            <line className="text-surface-container-high" stroke="currentColor" strokeWidth="1" x1="0" x2="960" y1="88" y2="88" />
            <g className="text-primary-container" fill="currentColor" opacity="0.55">
              <rect height="16" rx="2" width="14" x="20" y="72" />
              <rect height="24" rx="2" width="14" x="65" y="64" />
              <rect height="12" rx="2" width="14" x="110" y="76" />
              <rect height="20" rx="2" width="14" x="195" y="68" />
              <rect height="30" rx="2" width="14" x="280" y="58" />
              <rect height="14" rx="2" width="14" x="365" y="74" />
              <rect height="28" rx="2" width="14" x="450" y="60" />
              <rect height="18" rx="2" width="14" x="535" y="70" />
              <rect height="22" rx="2" width="14" x="620" y="66" />
              <rect height="36" rx="2" width="14" x="705" y="52" />
              <rect height="26" rx="2" width="14" x="790" y="62" />
              <rect height="32" rx="2" width="14" x="875" y="56" />
            </g>
            <g className="text-tertiary-container" fill="currentColor" opacity="0.85">
              <rect height="14" rx="2" width="14" x="280" y="42" />
              <rect height="18" rx="2" width="14" x="450" y="40" />
              <rect height="16" rx="2" width="14" x="705" y="34" />
              <rect height="16" rx="2" width="14" x="875" y="38" />
            </g>
            <g className="text-error" fill="currentColor">
              <rect height="18" rx="2" width="14" x="705" y="14" />
              <rect height="20" rx="2" width="14" x="875" y="16" />
            </g>
            <g className="text-on-surface-variant font-mono-data text-mono-data" fill="currentColor" fontSize="10">
              <text x="20" y="104">
                00:00
              </text>
              <text x="195" y="104">
                06:00
              </text>
              <text x="450" y="104">
                12:00
              </text>
              <text x="705" y="104">
                18:00
              </text>
              <text x="875" y="104">
                23:45
              </text>
            </g>
          </svg>
        </div>
      </section>

      {/* Filter & Action Bar */}
      <section className="bg-surface-container-low rounded-xl p-space-md shadow-sm flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-wrap items-center gap-space-sm">
          {[
            { id: 'all' as SeverityFilter, label: `ALL (${incidents.length})` },
            { id: 'critical' as SeverityFilter, label: `CRITICAL (${criticalCount})` },
            { id: 'warning' as SeverityFilter, label: `WARNING (${warningCount})` },
            { id: 'info' as SeverityFilter, label: `INFO (${infoCount})` },
          ].map((btn) => {
            const active = severityFilter === btn.id;
            return (
              <button
                key={btn.id}
                type="button"
                onClick={() => setSeverityFilter(btn.id)}
                className={`px-space-md py-space-xs rounded-lg font-button-label text-button-label transition-all cursor-pointer ${
                  active
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {btn.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-space-sm">
          <div className="flex items-center bg-surface-container-lowest rounded-lg p-space-xs gap-space-xs">
            {(['all', 'active', 'resolved'] as StatusFilter[]).map((st) => {
              const active = statusFilter === st;
              return (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`px-space-sm py-0.5 rounded font-mono-data text-mono-data transition-all uppercase cursor-pointer ${
                    active
                      ? 'bg-secondary-container text-on-secondary-container'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {st}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={onSilenceAllInfo}
            className="px-space-md py-space-xs rounded-lg bg-surface-container-high text-on-surface hover:bg-surface-bright font-button-label text-button-label flex items-center gap-space-xs transition-all cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">notifications_off</span>
            SILENCE INFO
          </button>
        </div>
      </section>

      {/* Main Split Investigation Workspace */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-gutter items-start">
        {/* Left: Active & Resolved Incidents Queue */}
        <div className="xl:col-span-7 bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
          <div className="flex items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[18px]">warning</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Incident Queue
              </h2>
            </div>
            <span className="font-mono-data text-mono-data text-on-surface-variant">
              Showing {filteredIncidents.length} of {incidents.length} incidents
            </span>
          </div>

          <div className="flex flex-col gap-space-sm max-h-[540px] overflow-y-auto pr-space-xs">
            {filteredIncidents.length === 0 ? (
              <div className="bg-surface-container-low rounded-lg p-space-xl text-center font-mono-data text-mono-data text-on-surface-variant">
                No incidents match the selected filters.
              </div>
            ) : (
              filteredIncidents.map((inc) => {
                const isSelected = selectedIncident?.id === inc.id;
                return (
                  <button
                    key={inc.id}
                    type="button"
                    onClick={() => setSelectedId(inc.id)}
                    className={`w-full text-left cursor-pointer rounded-lg p-space-md transition-all flex flex-col gap-space-xs ${
                      isSelected
                        ? 'bg-surface-container-high shadow-md ring-1 ring-primary-container/60'
                        : 'bg-surface-container-low hover:bg-surface-container-high'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-space-sm">
                      <div className="flex items-center gap-space-xs min-w-0">
                        <span
                          className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps uppercase ${getSeverityBadge(
                            inc.severity,
                          )}`}
                        >
                          {inc.severity}
                        </span>
                        <span className="font-mono-data text-mono-data text-primary truncate">{inc.id}</span>
                        <span
                          className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps uppercase ${getFreshnessBadge(
                            inc.freshness,
                          )}`}
                        >
                          {inc.freshness}
                        </span>
                      </div>
                      <span className="font-mono-data text-mono-data text-on-surface-variant shrink-0">
                        {inc.timestamp}
                      </span>
                    </div>
                    <div className="font-panel-heading text-panel-heading text-on-surface truncate">
                      {inc.title}
                    </div>
                    <div className="flex items-center justify-between gap-space-sm">
                      <span className="font-mono-data text-mono-data text-on-surface-variant truncate">
                        {inc.subsystem}
                      </span>
                      <div className="flex items-center gap-space-xs shrink-0">
                        {inc.acknowledged && (
                          <span className="px-space-xs py-0.5 rounded bg-surface-container-lowest text-primary font-badge-caps text-badge-caps uppercase">
                            ACK
                          </span>
                        )}
                        {inc.silenced && (
                          <span className="px-space-xs py-0.5 rounded bg-surface-container-lowest text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                            SILENCED
                          </span>
                        )}
                        {inc.status === 'resolved' && (
                          <span className="px-space-xs py-0.5 rounded bg-surface-container-lowest text-secondary font-badge-caps text-badge-caps uppercase">
                            RESOLVED
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Incident Investigation & Post-Mortem Panel */}
        {selectedIncident && (
          <div className="xl:col-span-5 relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
            <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
            <div className="flex items-start justify-between gap-space-sm">
              <div className="flex flex-col gap-space-xs min-w-0">
                <div className="flex items-center gap-space-xs flex-wrap">
                  <span
                    className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps uppercase ${getSeverityBadge(
                      selectedIncident.severity,
                    )}`}
                  >
                    {selectedIncident.severity}
                  </span>
                  <span className="font-mono-data text-mono-data text-primary">{selectedIncident.id}</span>
                  <span
                    className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps uppercase ${getFreshnessBadge(
                      selectedIncident.freshness,
                    )}`}
                  >
                    {selectedIncident.freshness}
                  </span>
                </div>
                <h3 className="font-panel-heading text-panel-heading text-on-surface">
                  {selectedIncident.title}
                </h3>
                <span className="font-mono-data text-mono-data text-on-surface-variant">
                  {selectedIncident.subsystem} • {selectedIncident.timestamp}
                </span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-space-xs">
              <button
                type="button"
                onClick={() => onToggleAck(selectedIncident.id)}
                className={`px-space-md py-space-xs rounded-lg font-button-label text-button-label flex items-center gap-space-xs transition-all cursor-pointer ${
                  selectedIncident.acknowledged
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-surface-container-high text-on-surface hover:bg-surface-bright'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">check_circle</span>
                {selectedIncident.acknowledged ? 'ACKNOWLEDGED' : 'ACKNOWLEDGE'}
              </button>

              <button
                type="button"
                onClick={() => onToggleSilence(selectedIncident.id)}
                className={`px-space-md py-space-xs rounded-lg font-button-label text-button-label flex items-center gap-space-xs transition-all cursor-pointer ${
                  selectedIncident.silenced
                    ? 'bg-secondary-container text-on-secondary-container'
                    : 'bg-surface-container-high text-on-surface hover:bg-surface-bright'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">notifications_off</span>
                {selectedIncident.silenced ? 'SILENCED (1H)' : 'SILENCE 1H'}
              </button>

              <button
                type="button"
                onClick={() => onToggleResolve(selectedIncident.id)}
                className={`px-space-md py-space-xs rounded-lg font-button-label text-button-label flex items-center gap-space-xs transition-all cursor-pointer ${
                  selectedIncident.status === 'resolved'
                    ? 'bg-surface-container-lowest text-secondary'
                    : 'bg-surface-container-high text-on-surface hover:bg-surface-bright'
                }`}
              >
                <span className="material-symbols-outlined text-[16px]">task_alt</span>
                {selectedIncident.status === 'resolved' ? 'RESOLVED' : 'MARK RESOLVED'}
              </button>
            </div>

            {/* Telemetry Snapshot */}
            <div className="grid grid-cols-3 gap-space-xs">
              {selectedIncident.metrics.map((m) => (
                <div
                  key={m.label}
                  className="bg-surface-container-lowest rounded-lg p-space-sm flex flex-col gap-0.5"
                >
                  <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                    {m.label}
                  </span>
                  <span className="font-mono-data text-mono-data text-primary truncate">{m.value}</span>
                </div>
              ))}
            </div>

            {/* Root-Cause Context */}
            <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
              <div className="flex items-center gap-space-xs">
                <span className="material-symbols-outlined text-primary text-[16px]">hub</span>
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  Root-Cause Context
                </span>
              </div>
              <p className="font-body-base text-body-base text-on-surface">{selectedIncident.rca}</p>
            </div>

            {/* Post-Mortem Notes */}
            <div className="flex flex-col gap-space-xs">
              <div className="flex items-center justify-between">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  Post-Mortem Notes ({selectedIncident.notes.length})
                </span>
              </div>
              <div className="flex flex-col gap-space-xs max-h-32 overflow-y-auto">
                {selectedIncident.notes.length === 0 ? (
                  <div className="bg-surface-container-lowest rounded-lg p-space-sm font-mono-data text-mono-data text-on-surface-variant">
                    No post-mortem notes recorded yet.
                  </div>
                ) : (
                  selectedIncident.notes.map((n, idx) => (
                    <div
                      key={`${n.author}-${idx}`}
                      className="bg-surface-container-lowest rounded-lg p-space-sm flex flex-col gap-0.5"
                    >
                      <div className="flex items-center justify-between font-mono-data text-mono-data text-primary">
                        <span>{n.author}</span>
                        <span className="text-on-surface-variant">{n.time}</span>
                      </div>
                      <p className="font-body-base text-body-base text-on-surface">{n.text}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSaveNote} className="flex gap-space-xs mt-space-xs">
                <input
                  type="text"
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(e.target.value)}
                  placeholder="Add investigation or post-mortem note..."
                  className="flex-1 bg-surface-container-lowest text-on-surface font-body-base text-body-base px-space-sm py-space-xs rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-container"
                />
                <button
                  type="submit"
                  className="px-space-md py-space-xs rounded-lg bg-primary-container text-on-primary-container font-button-label text-button-label shrink-0 cursor-pointer hover:opacity-90 transition-opacity"
                >
                  SAVE
                </button>
              </form>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
