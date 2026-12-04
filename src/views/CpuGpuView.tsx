import React from 'react';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { formatMetricValue } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface CpuGpuViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const CpuGpuView: React.FC<CpuGpuViewProps> = ({
  profile,
  liveConnected = false,
  timeWindow,
}) => {
  const isVerified = profile.verifiedInventory;
  const cpuAggregate = liveConnected && profile.cpuUtil !== null ? +profile.cpuUtil.toFixed(1) : null;
  const ringCircumference = 251.2;
  const ringOffset =
    cpuAggregate !== null ? +(ringCircumference * (1 - Math.min(100, cpuAggregate) / 100)).toFixed(1) : ringCircumference;

  const vramPct =
    liveConnected && profile.gpuVramUsed !== null && profile.gpuVramTotal
      ? Math.round((profile.gpuVramUsed / profile.gpuVramTotal) * 100)
      : null;

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md shadow-sm">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              02 // CPU &amp; GPU Performance
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            {isVerified
              ? `${profile.cpuModel.toUpperCase()} (${profile.cpuTopology}) · ${profile.gpuModel.toUpperCase()}${
                  profile.gpuVramTotal ? ` (${profile.gpuVramTotal}GB)` : ''
                }`
              : 'UNAVAILABLE (UNVERIFIED HARDWARE)'}
          </span>
        </div>
        <div className="flex items-center gap-space-sm">
          <span className="font-mono-data text-[11px] text-on-surface-variant">WINDOW: {timeWindow.toUpperCase()}</span>
          <DataQualityBadge
            quality={liveConnected ? 'LIVE' : 'UNAVAILABLE'}
            labelOverride={liveConnected ? 'LIVE' : 'OFFLINE'}
          />
        </div>
      </div>

      {!liveConnected && (
        <OfflineNoticeBanner subsystem="CPU & GPU Live Telemetry" />
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        {/* CPU Aggregate */}
        <section className="xl:col-span-6 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex items-center justify-between gap-space-sm">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-primary text-[18px]">memory</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  CPU Aggregate &amp; Execution
                </h2>
              </div>
              <DataQualityBadge
                quality={liveConnected && cpuAggregate !== null ? 'LIVE' : 'UNAVAILABLE'}
                labelOverride={liveConnected && cpuAggregate !== null ? 'LIVE' : 'UNAVAILABLE'}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-space-md items-center">
              <div className="sm:col-span-4 flex items-center justify-center bg-surface-container-low rounded-xl p-space-md">
                <div className="relative w-24 h-24 flex items-center justify-center">
                  <svg className="w-full h-full -rotate-90" viewBox="0 0 100 100">
                    <circle className="text-surface-container-highest" cx="50" cy="50" fill="none" r="40" stroke="currentColor" strokeWidth="9" />
                    <circle
                      className="text-primary-container"
                      cx="50"
                      cy="50"
                      fill="none"
                      r="40"
                      stroke="currentColor"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringOffset}
                      strokeLinecap="round"
                      strokeWidth="9"
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="font-kpi-value text-kpi-value text-on-surface">
                      {cpuAggregate !== null ? `${cpuAggregate}%` : 'N/A'}
                    </span>
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">TOTAL</span>
                  </div>
                </div>
              </div>

              <div className="sm:col-span-8 grid grid-cols-2 gap-space-sm">
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">AVG CLOCK</span>
                  <span className="font-kpi-value text-kpi-value text-on-surface">
                    {liveConnected ? formatMetricValue(profile.cpuClock, 'GHz', 2) : 'UNAVAILABLE'}
                  </span>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">PACKAGE TEMP</span>
                  <span className="font-kpi-value text-kpi-value text-on-surface">
                    {liveConnected ? formatMetricValue(profile.cpuTemp, '°C', 1) : 'UNAVAILABLE'}
                  </span>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">PACKAGE POWER</span>
                  <span className="font-kpi-value text-kpi-value text-on-surface">
                    {liveConnected ? formatMetricValue(profile.cpuPower, 'W', 0) : 'UNAVAILABLE'}
                  </span>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">TOPOLOGY</span>
                  <span className="font-kpi-value text-kpi-value text-on-surface">{profile.cpuTopology}</span>
                </div>
              </div>
            </div>

            <div className="bg-surface-container-low rounded-lg p-space-md border border-outline-variant/20 font-mono-data text-[11px] text-on-surface-variant">
              Per-core utilization breakdown: <span className="text-on-surface">UNAVAILABLE</span> (collector reports aggregate CPU % only).
            </div>
          </div>
        </section>

        {/* GPU Compute & VRAM */}
        <section className="xl:col-span-6 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex items-center justify-between gap-space-sm">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-secondary text-[18px]">developer_board</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  GPU Compute &amp; VRAM ({profile.gpuModel})
                </h2>
              </div>
              <DataQualityBadge
                quality={liveConnected && profile.gpuLoad !== null ? 'LIVE' : 'UNAVAILABLE'}
                labelOverride={liveConnected && profile.gpuLoad !== null ? 'LIVE' : 'UNAVAILABLE'}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-space-sm">
              <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">GPU LOAD</span>
                <span className="font-kpi-value text-kpi-value text-on-surface">
                  {liveConnected ? formatMetricValue(profile.gpuLoad, '%', 0) : 'UNAVAILABLE'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">VRAM USED</span>
                <span className="font-kpi-value text-kpi-value text-on-surface">
                  {liveConnected && profile.gpuVramUsed !== null
                    ? `${profile.gpuVramUsed.toFixed(2)} / ${profile.gpuVramTotal ?? '?'} GB`
                    : 'UNAVAILABLE'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">GPU TEMP</span>
                <span className="font-kpi-value text-kpi-value text-on-surface">
                  {liveConnected ? formatMetricValue(profile.gpuTemp, '°C', 0) : 'UNAVAILABLE'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">GPU POWER</span>
                <span className="font-kpi-value text-kpi-value text-on-surface">
                  {liveConnected ? formatMetricValue(profile.gpuPower, 'W', 0) : 'UNAVAILABLE'}
                </span>
              </div>
            </div>

            <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-2">
              <div className="flex items-center justify-between font-mono-data text-[11px]">
                <span className="text-on-surface-variant">VRAM ALLOCATION PRESSURE</span>
                <span className="text-on-surface">{vramPct !== null ? `${vramPct}%` : 'UNAVAILABLE'}</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-highest overflow-hidden">
                <div
                  className="h-full bg-secondary transition-all"
                  style={{ width: `${vramPct ?? 0}%` }}
                />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
