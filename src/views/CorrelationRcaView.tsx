import React from 'react';
import type { LiveCorrelationPair } from '../App';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface CorrelationRcaViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  liveCorrelations?: LiveCorrelationPair[];
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const CorrelationRcaView: React.FC<CorrelationRcaViewProps> = ({
  profile,
  liveConnected = false,
  liveCorrelations = [],
  timeWindow,
}) => {
  const hasLive = Boolean(liveConnected && liveCorrelations.length > 0);

  return (
    <div className="flex flex-col w-full gap-gutter pb-space-xl pt-space-md">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              12 // Correlation &amp; Root-Cause Analysis
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} · WINDOW: {timeWindow.toUpperCase()}
          </span>
        </div>
        <DataQualityBadge
          quality={hasLive ? 'LIVE' : 'UNAVAILABLE'}
          labelOverride={hasLive ? `LIVE · ${liveCorrelations.length} PAIRS` : 'OFFLINE'}
        />
      </div>

      {!hasLive ? (
        <OfflineNoticeBanner
          subsystem="Pearson Correlation Matrix"
          detail={
            liveConnected
              ? 'Collector connected, awaiting sufficient snapshot pairs to compute Pearson correlations.'
              : 'Collector (:8085) is offline. Correlation pairs and RCA telemetry are UNAVAILABLE.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter">
          {liveCorrelations.map((pair, idx) => {
            const absR = Math.abs(pair.r);
            const tone =
              absR >= 0.7
                ? 'bg-primary-container text-on-primary-container'
                : absR >= 0.4
                ? 'bg-secondary-container text-on-secondary-container'
                : 'bg-surface-container-high text-on-surface-variant';
            return (
              <div
                key={`${pair.x_label}-${pair.y_label}-${idx}`}
                className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25 flex flex-col gap-space-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-data text-mono-data font-bold text-on-surface truncate">
                    {pair.x_label} ↔ {pair.y_label}
                  </span>
                  <span className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps shrink-0 ${tone}`}>
                    r = {pair.r >= 0 ? '+' : ''}
                    {pair.r.toFixed(3)}
                  </span>
                </div>
                <div className="flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
                  <span>
                    {pair.strength} ({pair.direction})
                  </span>
                  <span>
                    n = {pair.n}
                    {pair.p_value !== undefined ? ` · p=${pair.p_value.toFixed(4)}` : ''}
                  </span>
                </div>
                {pair.cross_host && (
                  <span className="self-start px-space-xs py-0.5 rounded bg-tertiary-container/25 text-tertiary font-badge-caps text-[10px]">
                    CROSS-HOST
                  </span>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
