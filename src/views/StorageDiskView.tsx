import React, { useState } from 'react';
import { MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile } from '../types/telemetry';

interface StorageDiskViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  liveTick: number;
  isLiveStream: boolean;
}

export const StorageDiskView: React.FC<StorageDiskViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
}) => {
  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const liveDisks = profile.disks ?? [];
  const liveVolumes = profile.volumes ?? [];
  const perDiskIo = profile.perDiskIo ?? {};
  const [selectedDriveIdx, setSelectedDriveIdx] = useState<number>(0);
  const selectedDisk = liveDisks[selectedDriveIdx] ?? liveDisks[0] ?? null;

  const physTotalGb = liveDisks.length > 0
    ? liveDisks.reduce((acc, d) => acc + (d.capacity_gb ?? 0), 0)
    : null;
  const volTotalGb = profile.storageTotalGb;
  const volUsedGb = profile.storageUsedGb;
  const volFreeGb = volTotalGb != null && volUsedGb != null ? +(volTotalGb - volUsedGb).toFixed(1) : null;
  const volUsedPct = profile.storagePct;

  const readMbps = liveConnected ? (profile.storageReadMbps ?? null) : null;
  const writeMbps = liveConnected ? (profile.storageWriteMbps ?? null) : null;
  const readIops = liveConnected ? (profile.storageReadIops ?? null) : null;
  const writeIops = liveConnected ? (profile.storageWriteIops ?? null) : null;
  const readLatMs = liveConnected ? (profile.storageReadLatMs ?? null) : null;
  const writeLatMs = liveConnected ? (profile.storageWriteLatMs ?? null) : null;
  const queueDepth = liveConnected ? (profile.storageQueueDepth ?? null) : null;

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      {/* Sector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md shadow-sm">
        <div className="flex items-center gap-space-md min-w-0">
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded bg-primary-container text-on-primary-container">
            SECTOR 03 // STORAGE &amp; DISK
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant truncate">
            Source: Windows Storage APIs + IOCTL_DISK_PERFORMANCE ({profile.sampledAtIso || 'No sample'})
          </span>
        </div>
        <span
          className={`font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded-full ${
            liveConnected && liveDisks.length > 0
              ? 'bg-primary-container/20 text-primary'
              : 'bg-surface-container-high text-on-surface-variant'
          }`}
        >
          {liveConnected && liveDisks.length > 0 ? 'LIVE' : 'UNSUPPORTED / OFFLINE'}
        </span>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">CAPACITY (VOL / PHYS)</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-secondary-container/30 text-secondary">
              {volTotalGb != null ? 'DERIVED' : 'UNSUPPORTED'}
            </span>
          </div>
          <div>
            <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface">
              {volTotalGb != null ? `${volTotalGb.toFixed(1)} GB` : 'UNSUPPORTED'}
            </div>
            <div className="font-mono-data text-mono-data text-on-surface-variant mt-1">
              {volUsedGb != null && volFreeGb != null
                ? `${volUsedGb.toFixed(1)} GB Used // ${volFreeGb.toFixed(1)} GB Free`
                : 'Logical volume inventory unavailable'}
            </div>
            <div className="font-mono-data text-[11px] text-on-surface-variant mt-1">
              Physical Raw: {physTotalGb != null ? `${physTotalGb.toFixed(1)} GB` : 'UNSUPPORTED'}
            </div>
          </div>
          <div className="w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
            <div className="h-full bg-primary-container rounded-full" style={{ width: `${volUsedPct ?? 0}%` }} />
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">READ / WRITE THROUGHPUT</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
              {readMbps != null ? 'LIVE' : 'UNSUPPORTED'}
            </span>
          </div>
          <div>
            <div className="font-kpi-value-hero text-kpi-value-hero text-secondary">
              {readMbps != null && writeMbps != null ? `${(readMbps + writeMbps).toFixed(2)} MB/s` : 'UNSUPPORTED'}
            </div>
            <div className="font-mono-data text-mono-data text-on-surface-variant mt-1">
              {readMbps != null && writeMbps != null
                ? `READ THROUGHPUT: ${readMbps.toFixed(2)} MB/s // WRITE THROUGHPUT: ${writeMbps.toFixed(2)} MB/s`
                : 'Waiting for IOCTL counter delta'}
            </div>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">READ / WRITE IOPS</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
              {readIops != null ? 'LIVE' : 'UNSUPPORTED'}
            </span>
          </div>
          <div>
            <div className="font-kpi-value-hero text-kpi-value-hero text-primary">
              {readIops != null && writeIops != null ? `${(readIops + writeIops).toFixed(1)}` : 'UNSUPPORTED'}
            </div>
            <div className="font-mono-data text-mono-data text-on-surface-variant mt-1">
              {readIops != null && writeIops != null
                ? `READ IOPS: ${readIops.toFixed(1)} // WRITE IOPS: ${writeIops.toFixed(1)}`
                : 'IOPS counters unavailable'}
            </div>
          </div>
          <div className="font-mono-data text-mono-data text-on-surface-variant">
            DISK QUEUE DEPTH: <strong className="text-on-surface">{queueDepth != null ? queueDepth : 'UNSUPPORTED'}</strong>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">AVERAGE LATENCY</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-surface-container-high text-on-surface-variant">
              {readLatMs != null || writeLatMs != null ? 'LIVE' : 'UNSUPPORTED'}
            </span>
          </div>
          <div className="flex flex-col gap-1">
            <div className="font-mono-data text-mono-data text-on-surface">
              AVERAGE READ LATENCY: <strong className="text-primary">{readLatMs != null ? `${readLatMs} ms` : 'UNSUPPORTED'}</strong>
            </div>
            <div className="font-mono-data text-mono-data text-on-surface">
              AVERAGE WRITE LATENCY: <strong className="text-secondary">{writeLatMs != null ? `${writeLatMs} ms` : 'UNSUPPORTED'}</strong>
            </div>
          </div>
        </div>
      </div>

      {/* Physical Disk Inventory */}
      <div className="flex flex-col gap-space-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary-container text-[20px]">hard_drive</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              PHYSICAL DISK INVENTORY
            </h2>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            {liveDisks.length} Physical Devices Detected
          </span>
        </div>

        {liveDisks.length === 0 ? (
          <div className="bg-surface-container rounded-xl p-space-lg font-mono-data text-mono-data text-on-surface-variant">
            No physical disk inventory received from Windows Storage APIs.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter">
            {liveDisks.map((d, idx) => {
              const io = perDiskIo[d.device_id];
              const isSelected = selectedDisk?.device_id === d.device_id;
              return (
                <button
                  key={`${d.device_id}-${d.model}`}
                  type="button"
                  onClick={() => setSelectedDriveIdx(idx)}
                  className={`relative overflow-hidden rounded-xl p-space-lg shadow-md flex flex-col gap-space-sm transition-colors text-left cursor-pointer ${
                    isSelected ? 'bg-surface-container ring-1 ring-primary-container/50' : 'bg-surface-container-low hover:bg-surface-container'
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span className="font-mono-data text-mono-data text-primary">PhysicalDrive{d.device_id}</span>
                    <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
                      {d.health_status}
                    </span>
                  </div>
                  <div className="font-panel-heading text-sm text-on-surface truncate">MODEL: {d.model}</div>
                  <div className="font-mono-data text-[11px] text-on-surface-variant">
                    BUS TYPE: {d.bus_type} · MEDIA: {d.media_type}
                  </div>
                  <div className="font-mono-data text-[11px] text-on-surface-variant">
                    CAPACITY: {d.capacity_gb != null ? `${d.capacity_gb.toFixed(1)} GB` : 'UNSUPPORTED'}
                    {d.serial ? ` · S/N: ${d.serial}` : ''}
                  </div>
                  <div className="grid grid-cols-2 gap-2 pt-2 border-t border-outline-variant/15 font-mono-data text-[11px] w-full">
                    <div>R/W MB/s: {io ? `${io.read_mbps}/${io.write_mbps}` : 'UNSUPPORTED'}</div>
                    <div>R/W IOPS: {io ? `${io.read_iops}/${io.write_iops}` : 'UNSUPPORTED'}</div>
                    <div>QD: {io ? io.queue_depth : 'UNSUPPORTED'}</div>
                    <div>SMART: {d.smart_supported ? d.smart_status : 'NOT EXPOSED BY DEVICE'}</div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* SMART Support & Attributes */}
      <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="flex items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-tertiary text-[20px]">fact_check</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              SMART SUPPORT &amp; SMART HEALTH
            </h2>
          </div>
          <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-surface-container-high text-on-surface-variant">
            {selectedDisk?.smart_supported ? 'LIVE' : 'NOT EXPOSED BY DEVICE'}
          </span>
        </div>
        {selectedDisk ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-space-sm font-mono-data text-mono-data">
            <div className="bg-surface-container-low rounded-lg p-space-md flex justify-between">
              <span className="text-on-surface-variant">MODEL</span>
              <span className="text-on-surface">{selectedDisk.model}</span>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-md flex justify-between">
              <span className="text-on-surface-variant">SMART SUPPORT</span>
              <span className="text-on-surface">{selectedDisk.smart_supported ? 'SUPPORTED' : 'NOT EXPOSED BY DEVICE'}</span>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-md flex justify-between">
              <span className="text-on-surface-variant">SMART HEALTH</span>
              <span className={selectedDisk.smart_supported ? 'text-primary' : 'text-on-surface-variant'}>
                {selectedDisk.smart_supported ? selectedDisk.smart_status : 'NOT EXPOSED BY DEVICE'}
              </span>
            </div>
          </div>
        ) : (
          <div className="font-mono-data text-mono-data text-on-surface-variant">No physical disk selected.</div>
        )}
      </div>

      {/* Logical Volume Inventory */}
      <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="flex flex-wrap items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-secondary text-[20px]">folder_managed</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              LOGICAL VOLUME INVENTORY
            </h2>
          </div>
          <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
            {liveVolumes.length > 0 ? 'LIVE · WINDOWS' : 'UNSUPPORTED'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-high text-on-surface-variant font-kpi-label text-kpi-label uppercase">
                <th className="px-space-md py-space-sm rounded-l-lg">Drive</th>
                <th className="px-space-md py-space-sm">Label</th>
                <th className="px-space-md py-space-sm">Physical Disk</th>
                <th className="px-space-md py-space-sm">CAPACITY</th>
                <th className="px-space-md py-space-sm">Used %</th>
                <th className="px-space-md py-space-sm rounded-r-lg text-right">Free Space</th>
              </tr>
            </thead>
            <tbody className="font-mono-data text-mono-data">
              {liveVolumes.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-space-md py-space-md text-on-surface-variant">
                    No logical volumes reported by collector.
                  </td>
                </tr>
              ) : (
                liveVolumes.map((v) => (
                  <tr key={v.drive} className="hover:bg-surface-container-low transition-colors">
                    <td className="px-space-md py-space-sm text-primary font-bold">{v.drive}</td>
                    <td className="px-space-md py-space-sm text-on-surface">{v.label || '—'}</td>
                    <td className="px-space-md py-space-sm text-on-surface-variant">
                      {v.physical_disk_id != null ? `PhysicalDrive${v.physical_disk_id}` : 'UNMAPPED'}
                    </td>
                    <td className="px-space-md py-space-sm text-on-surface">{v.total_gb.toFixed(1)} GB</td>
                    <td className="px-space-md py-space-sm text-secondary">{v.used_pct.toFixed(1)}%</td>
                    <td className="px-space-md py-space-sm text-right text-on-surface">{v.free_gb.toFixed(1)} GB</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
