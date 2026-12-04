import React from 'react';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { formatMetricValue } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface AiInferenceViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
  onToggleLiveStream: () => void;
}

export const AiInferenceView: React.FC<AiInferenceViewProps> = ({
  profile,
  liveConnected = false,
  timeWindow,
}) => {
  const hasLlamaLive = Boolean(liveConnected && profile.activeModel && profile.activeModel !== 'UNAVAILABLE');

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              04 // AI Inference &amp; Model Benchmarks
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} · WINDOW: {timeWindow.toUpperCase()}
          </span>
        </div>
        <DataQualityBadge
          quality={hasLlamaLive ? 'LIVE' : 'UNAVAILABLE'}
          labelOverride={hasLlamaLive ? 'LIVE (:8089)' : 'OFFLINE'}
        />
      </div>

      {!liveConnected && <OfflineNoticeBanner subsystem="AI Inference Runtime (:8089 / :8099)" />}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-gutter">
        <section className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25 flex flex-col gap-space-md">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-panel-heading text-panel-heading text-on-surface">
                llama.cpp Inference Server (:8089)
              </h3>
              <div className="font-mono-data text-[11px] text-on-surface-variant">
                Model: {hasLlamaLive ? profile.activeModel : 'UNAVAILABLE'}
              </div>
            </div>
            <DataQualityBadge
              quality={hasLlamaLive ? 'LIVE' : 'UNAVAILABLE'}
              labelOverride={hasLlamaLive ? 'LIVE' : 'UNAVAILABLE'}
            />
          </div>

          <div className="grid grid-cols-3 gap-space-sm">
            <div className="bg-surface-container-low rounded-lg p-space-md">
              <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">GEN SPEED</div>
              <div className="font-kpi-value text-kpi-value text-primary mt-1">
                {hasLlamaLive ? formatMetricValue(profile.tokensPerSec, 't/s', 1) : 'UNAVAILABLE'}
              </div>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-md">
              <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">PROMPT EVAL</div>
              <div className="font-kpi-value text-kpi-value text-on-surface mt-1">
                {hasLlamaLive ? formatMetricValue(profile.promptEvalTps, 't/s', 0) : 'UNAVAILABLE'}
              </div>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-md">
              <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">ACTIVE SLOTS</div>
              <div className="font-kpi-value text-kpi-value text-on-surface mt-1">
                {hasLlamaLive && profile.concurrentReq !== null ? `${profile.concurrentReq} req` : 'UNAVAILABLE'}
              </div>
            </div>
          </div>

          <div className="font-mono-data text-[11px] text-on-surface-variant">
            GPU VRAM Constraint: {profile.gpuModel} ({profile.gpuVramTotal ?? '—'} GB) · CPU AVX2 mode
          </div>
        </section>

        <section className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25 flex flex-col justify-between gap-space-md">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-panel-heading text-panel-heading text-on-surface">
                Embedding &amp; Auxiliary Runtimes
              </h3>
              <div className="font-mono-data text-[11px] text-on-surface-variant">
                nomic-embed (:8087) / Inference API (:8099)
              </div>
            </div>
            <DataQualityBadge quality="UNAVAILABLE" labelOverride="NO FEED" />
          </div>
          <p className="font-mono-data text-[12px] text-on-surface-variant">
            Per-runtime throughput for auxiliary endpoints is not exported by the collector stream. No synthetic or placeholder benchmarks are displayed.
          </p>
        </section>
      </div>
    </div>
  );
};
