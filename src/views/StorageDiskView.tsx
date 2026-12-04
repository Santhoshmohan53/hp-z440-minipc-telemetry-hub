import React from 'react';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { formatMetricValue } from '../data/telemetryData';
import { MachineId, MachineProfile } from '../types/telemetry';

interface StorageDiskViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  liveTick: number;
  isLiveStream: boolean;
}

export const StorageDiskView: React.FC<StorageDiskViewProps> = ({
  profile,
  liveConnected = false,
}) => {
  const drives = profile.storageDrives;

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              03 // Storage &amp; Disk Health
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} · TOTAL: {profile.storageTotalGb !== null ? `${profile.storageTotalGb} GB` : 'UNAVAILABLE'}
          </span>
        </div>
        <DataQualityBadge
          quality={liveConnected && profile.storagePct !== null ? 'LIVE' : 'UNAVAILABLE'}
          labelOverride={liveConnected && profile.storagePct !== null ? 'LIVE' : 'OFFLINE'}
        />
      </div>

      {!liveConnected && <OfflineNoticeBanner subsystem="Storage & Disk I/O" />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">CAPACITY USED</div>
          <div className="font-kpi-value text-kpi-value text-on-surface mt-1">
            {liveConnected ? formatMetricValue(profile.storagePct, '%', 1) : 'UNAVAILABLE'}
          </div>
          <div className="font-mono-data text-[11px] text-on-surface-variant mt-1">
            {liveConnected && profile.storageUsedGb !== null && profile.storageTotalGb !== null
              ? `${profile.storageUsedGb} / ${profile.storageTotalGb} GB`
              : 'UNAVAILABLE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">READ THROUGHPUT</div>
          <div className="font-kpi-value text-kpi-value text-on-surface mt-1">
            {liveConnected ? formatMetricValue(profile.storageReadMbps, 'MB/s', 2) : 'UNAVAILABLE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">WRITE THROUGHPUT</div>
          <div className="font-kpi-value text-kpi-value text-on-surface mt-1">
            {liveConnected ? formatMetricValue(profile.storageWriteMbps, 'MB/s', 2) : 'UNAVAILABLE'}
          </div>
        </div>
        <div className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25">
          <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">SMART TELEMETRY</div>
          <div className="font-kpi-value text-kpi-value text-on-surface-variant mt-1">UNAVAILABLE</div>
          <div className="font-mono-data text-[11px] text-on-surface-variant mt-1">
            SMART wear/temp not exported
          </div>
        </div>
      </div>

      <section className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25 flex flex-col gap-space-md">
        <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
          Verified Physical Drives ({drives.length})
        </h2>
        {drives.length === 0 ? (
          <div className="font-mono-data text-mono-data text-on-surface-variant">
            No verified drive inventory for this host.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
            {drives.map((d) => (
              <div
                key={d.id}
                className="bg-surface-container-low rounded-lg p-space-md border border-outline-variant/20 flex items-center justify-between gap-4"
              >
                <div>
                  <div className="font-mono-data font-bold text-on-surface">{d.name}</div>
                  <div className="font-mono-data text-[11px] text-on-surface-variant">
                    {d.role} · {d.interfaceLabel} · {d.capacityGb ?? '—'} GB
                  </div>
                </div>
                <DataQualityBadge
                  quality={liveConnected ? 'LIVE' : 'UNAVAILABLE'}
                  labelOverride={liveConnected ? 'INVENTORY' : 'OFFLINE'}
                />
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
