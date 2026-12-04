import React from 'react';
import type { LiveBaselinesPayload } from '../App';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface BaselinesHistoryViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  liveBaselines?: LiveBaselinesPayload | null;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const BaselinesHistoryView: React.FC<BaselinesHistoryViewProps> = ({
  profile,
  liveConnected = false,
  liveBaselines = null,
  timeWindow,
}) => {
  const hasLiveBaselines = Boolean(liveConnected && liveBaselines?.ready && liveBaselines.metrics.length > 0);
  const metrics = hasLiveBaselines ? liveBaselines!.metrics : [];

  return (
    <div className="flex flex-col w-full gap-gutter pb-space-xl pt-space-md">
      {/* Sub-header */}
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              11 // Baselines &amp; Historical Analytics
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} · WINDOW: {timeWindow.toUpperCase()}
          </span>
        </div>
        <DataQualityBadge
          quality={hasLiveBaselines ? 'LIVE' : 'UNAVAILABLE'}
          labelOverride={hasLiveBaselines ? `LIVE · ${liveBaselines?.sample_count ?? 0} SAMPLES` : 'OFFLINE'}
        />
      </div>

      {!hasLiveBaselines ? (
        <OfflineNoticeBanner
          subsystem="Baselines & Rolling Sigma"
          detail={
            liveConnected
              ? `Collector connected but baseline window is warming up (${liveBaselines?.sample_count ?? 0} samples collected).`
              : 'Collector (:8085) is offline. Historical baseline series and z-score drift metrics are UNAVAILABLE.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter">
          {metrics.map((m) => {
            const z = Number.isFinite(m.z_score) ? m.z_score : 0;
            const absZ = Math.abs(z);
            const badgeTone =
              absZ >= 2.5
                ? 'bg-error-container text-on-error-container'
                : absZ >= 1.5
                ? 'bg-tertiary-container text-on-tertiary-container'
                : 'bg-secondary-container text-on-secondary-container';
            return (
              <div
                key={m.label}
                className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25 flex flex-col gap-space-sm"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
                    {m.label}
                  </span>
                  <span className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps ${badgeTone}`}>
                    {z >= 0 ? '+' : ''}
                    {z.toFixed(2)}σ
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 font-mono-data text-mono-data pt-1">
                  <div>
                    <div className="text-[10px] text-on-surface-variant uppercase">Current</div>
                    <div className="text-on-surface font-bold">
                      {m.current !== null && Number.isFinite(m.current) ? m.current.toFixed(2) : 'UNAVAIL'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-on-surface-variant uppercase">Mean</div>
                    <div className="text-primary">{m.mean.toFixed(2)}</div>
                  </div>
                  <div>
                    <div className="text-[10px] text-on-surface-variant uppercase">Std Dev</div>
                    <div className="text-on-surface-variant">{m.std.toFixed(2)}</div>
                  </div>
                </div>
                <div className="text-[11px] font-mono-data text-on-surface-variant">
                  Samples: {m.samples} · Window: {liveBaselines?.sample_window_hours}h / {liveBaselines?.target_window_hours}h
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
