import React from 'react';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface AppsServicesViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const AppsServicesView: React.FC<AppsServicesViewProps> = ({
  profile,
  liveConnected = false,
  timeWindow,
}) => {
  const hasServiceCount = liveConnected && profile.servicesUp !== null && profile.servicesTotal !== null;

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              09 // Applications &amp; Services
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} · WINDOW: {timeWindow.toUpperCase()}
          </span>
        </div>
        <DataQualityBadge
          quality={hasServiceCount ? 'LIVE' : 'UNAVAILABLE'}
          labelOverride={hasServiceCount ? `${profile.servicesUp}/${profile.servicesTotal} UP` : 'OFFLINE'}
        />
      </div>

      {!liveConnected && <OfflineNoticeBanner subsystem="Host Services & Daemons" />}

      <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter">
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">SERVICES ONLINE</div>
          <div className="font-kpi-value text-kpi-value text-primary mt-1">
            {hasServiceCount ? `${profile.servicesUp} / ${profile.servicesTotal}` : 'UNAVAILABLE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">INFERENCE MODEL</div>
          <div className="font-kpi-value text-kpi-value text-on-surface mt-1 truncate">
            {liveConnected ? profile.activeModel : 'UNAVAILABLE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">PROCESS TELEMETRY</div>
          <div className="font-kpi-value text-kpi-value text-on-surface-variant mt-1">UNAVAILABLE</div>
        </div>
      </div>

      <section className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
        <div className="flex items-center justify-between mb-space-sm">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
            Per-Service PID, CPU &amp; Memory Breakdown
          </h2>
          <DataQualityBadge quality="UNAVAILABLE" labelOverride="NO FEED" />
        </div>
        <p className="font-mono-data text-[12px] text-on-surface-variant">
          Individual Windows service PIDs and per-daemon resource metrics are not currently streamed to the web dashboard.
        </p>
      </section>
    </div>
  );
};
