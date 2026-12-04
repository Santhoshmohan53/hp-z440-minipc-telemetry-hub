import React from 'react';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { formatMetricValue } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface NetworkOsViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const NetworkOsView: React.FC<NetworkOsViewProps> = ({
  profile,
  liveConnected = false,
  timeWindow,
}) => {
  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              08 // Network &amp; Operating System
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} · OS: {profile.osLabel} · WINDOW: {timeWindow.toUpperCase()}
          </span>
        </div>
        <DataQualityBadge
          quality={liveConnected && profile.netRxMbps !== null ? 'LIVE' : 'UNAVAILABLE'}
          labelOverride={liveConnected && profile.netRxMbps !== null ? 'LIVE' : 'OFFLINE'}
        />
      </div>

      {!liveConnected && <OfflineNoticeBanner subsystem="Network Interfaces & OS Kernel" />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">AGGREGATE RX</div>
          <div className="font-kpi-value text-kpi-value text-primary mt-1">
            {liveConnected ? formatMetricValue(profile.netRxMbps, 'Mbps', 2) : 'UNAVAILABLE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">AGGREGATE TX</div>
          <div className="font-kpi-value text-kpi-value text-secondary mt-1">
            {liveConnected ? formatMetricValue(profile.netTxMbps, 'Mbps', 2) : 'UNAVAILABLE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">HOST UPTIME</div>
          <div className="font-kpi-value text-kpi-value text-on-surface mt-1">
            {liveConnected ? profile.uptime : 'OFFLINE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">OPERATING SYSTEM</div>
          <div className="font-kpi-value text-kpi-value text-on-surface mt-1">{profile.osLabel}</div>
        </div>
      </div>

      <section className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
        <div className="flex items-center justify-between mb-space-sm">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
            Per-NIC &amp; Port Exposure Table
          </h2>
          <DataQualityBadge quality="UNAVAILABLE" labelOverride="NOT EXPORTED" />
        </div>
        <p className="font-mono-data text-[12px] text-on-surface-variant">
          Detailed per-interface packet loss, DNS latency, and firewall port bindings are not exported by the `/api/telemetry` summary feed.
        </p>
      </section>
    </div>
  );
};
