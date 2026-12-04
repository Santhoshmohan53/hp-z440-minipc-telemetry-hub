import React from 'react';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface RuntimeApiViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const RuntimeApiView: React.FC<RuntimeApiViewProps> = ({
  profile,
  timeWindow,
}) => {
  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              05 // Runtime &amp; API Monitoring
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} · WINDOW: {timeWindow.toUpperCase()}
          </span>
        </div>
        <DataQualityBadge quality="UNAVAILABLE" labelOverride="NO FEED" />
      </div>

      <OfflineNoticeBanner
        subsystem="Runtime & API Route Telemetry"
        detail="Per-endpoint RPS, P50/P95/P99 latency, and HTTP status breakdowns are not yet exported by the collector (:8085)."
      />
    </div>
  );
};
