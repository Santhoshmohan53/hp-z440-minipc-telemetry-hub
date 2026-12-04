import React, { useState } from 'react';
import { formatMetricValue, MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile } from '../types/telemetry';

interface StorageDiskViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  liveTick: number;
  isLiveStream: boolean;
}

type DriveKey = 'nvme0n1' | 'nvme1n1' | 'sda' | 'sdb';

const SMART_DATA: Record<
  DriveKey,
  { freshness: string; badgeClass: string; rows: [string, string, string][] }
> = {
  nvme0n1: {
    freshness: 'LIVE',
    badgeClass: 'bg-primary-container/20 text-primary',
    rows: [
      ['Available Spare', '100%', 'text-primary'],
      ['Percentage Used (Wear)', '4%', 'text-on-surface'],
      ['Media & Data Integrity Errors', '0', 'text-primary'],
      ['Power-On Hours', '4,128 hrs', 'text-on-surface'],
      ['Unsafe Shutdowns', '3', 'text-on-surface'],
      ['Temperature Sensor 2', '58 °C (Controller)', 'text-error'],
    ],
  },
  nvme1n1: {
    freshness: 'LIVE',
    badgeClass: 'bg-primary-container/20 text-primary',
    rows: [
      ['Available Spare', '100%', 'text-primary'],
      ['Percentage Used (Wear)', '1%', 'text-primary'],
      ['Media & Data Integrity Errors', '0', 'text-primary'],
      ['Power-On Hours', '11,240 hrs', 'text-on-surface'],
      ['Unsafe Shutdowns', '1', 'text-on-surface'],
      ['Temperature Sensor 2', '44 °C (Controller)', 'text-on-surface'],
    ],
  },
  sda: {
    freshness: 'LIVE',
    badgeClass: 'bg-tertiary-container/25 text-tertiary',
    rows: [
      ['Reallocated Sector Count', '0', 'text-primary'],
      ['Wear Leveling Count', '12%', 'text-tertiary'],
      ['Program Fail Count', '0', 'text-primary'],
      ['Power-On Hours', '9,812 hrs', 'text-on-surface'],
      ['Unexpected Power Loss', '5', 'text-on-surface'],
      ['Airflow Temperature', '38 °C', 'text-on-surface'],
    ],
  },
  sdb: {
    freshness: 'STALE',
    badgeClass: 'bg-surface-container-high text-on-surface-variant',
    rows: [
      ['Reallocated Sector Count', '0', 'text-primary'],
      ['Spin Retry Count', '0', 'text-primary'],
      ['Seek Error Rate', '0', 'text-primary'],
      ['Power-On Hours', '18,420 hrs', 'text-on-surface'],
      ['Load Cycle Count', '4,102', 'text-on-surface'],
      ['Drive Temperature', '35 °C', 'text-on-surface'],
    ],
  },
};

export const StorageDiskView: React.FC<StorageDiskViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
}) => {
  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const liveDisks = profile.disks ?? [];
  const [selectedDriveIdx, setSelectedDriveIdx] = useState<number>(0);
  const selectedLiveDisk = liveDisks[selectedDriveIdx] ?? liveDisks[0] ?? null;

  const totalIops = 'UNAVAILABLE';
  const totalMbps =
    liveConnected && (profile.storageReadMbps !== null || profile.storageWriteMbps !== null)
      ? ((profile.storageReadMbps ?? 0) + (profile.storageWriteMbps ?? 0)).toFixed(2)
      : 'UNAVAILABLE';
  const avgLat = formatMetricValue(profile.storageLatMs, 'ms', 2);
  const smart = selectedLiveDisk
    ? {
        freshness: selectedLiveDisk.smart_supported ? 'LIVE' : 'UNSUPPORTED',
        badgeClass: selectedLiveDisk.smart_supported
          ? 'bg-primary-container/20 text-primary'
          : 'bg-surface-container-high text-on-surface-variant',
        rows: [
          ['Model', selectedLiveDisk.model, 'text-on-surface'],
          ['Bus / Media', `${selectedLiveDisk.bus_type} / ${selectedLiveDisk.media_type}`, 'text-on-surface'],
          ['Capacity', `${selectedLiveDisk.capacity_gb ?? '—'} GB`, 'text-primary'],
          ['OS Health Status', selectedLiveDisk.health_status, 'text-primary'],
          ['SMART Status', selectedLiveDisk.smart_status, selectedLiveDisk.smart_supported ? 'text-primary' : 'text-on-surface-variant'],
        ] as [string, string, string][],
      }
    : {
        freshness: 'UNAVAILABLE',
        badgeClass: 'bg-surface-container-high text-on-surface-variant',
        rows: [['Status', 'No physical disk inventory available', 'text-on-surface-variant']] as [string, string, string][],
      };
  const [selectedDrive, setSelectedDrive] = useState<DriveKey>('nvme0n1');

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      {/* Sector Bar */}
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md shadow-sm">
        <div className="flex items-center gap-space-md min-w-0">
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded bg-primary-container text-on-primary-container">
            SECTOR 03 // STORAGE
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant truncate">
            NVMe / SATA / HDD / LVM2 / SMARTCTL
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded-full bg-primary-container/20 text-primary">
            LIVE
          </span>
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded-full bg-secondary-container/30 text-secondary">
            CALCULATED
          </span>
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded-full bg-tertiary-container/25 text-tertiary">
            LIVE
          </span>
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded-full bg-surface-container-high text-on-surface-variant">
            STALE
          </span>
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded-full bg-error-container/40 text-error">
            UNAVAILABLE
          </span>
        </div>
      </div>

      {/* 4-Column KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">Total Raw Capacity</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-secondary-container/30 text-secondary">
              CALCULATED
            </span>
          </div>
          <div className="flex items-end justify-between gap-space-sm">
            <div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface">640 GB</div>
              <div className="font-mono-data text-mono-data text-on-surface-variant">342 GB Used // 298 GB Free</div>
            </div>
            <svg className="w-12 h-12 shrink-0 text-primary-container" viewBox="0 0 48 48">
              <circle cx="24" cy="24" fill="none" r="19" stroke="currentColor" strokeOpacity="0.18" strokeWidth="5" />
              <circle
                cx="24"
                cy="24"
                fill="none"
                r="19"
                stroke="currentColor"
                strokeDasharray="119.38"
                strokeDashoffset="48.5"
                strokeLinecap="round"
                strokeWidth="5"
                transform="rotate(-90 24 24)"
              />
            </svg>
          </div>
          <div className="w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
            <div className="h-full bg-primary-container rounded-full" style={{ width: '59.4%' }} />
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">Aggregate IOPS (R/W)</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
              LIVE
            </span>
          </div>
          <div className="flex items-end justify-between gap-space-sm">
            <div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-primary">{totalIops}</div>
              <div className="font-mono-data text-mono-data text-on-surface-variant">34.1k Read // 14.8k Write</div>
            </div>
            <svg className="w-20 h-8 shrink-0 text-primary-container" viewBox="0 0 80 32">
              <polyline fill="none" points="2,24 14,18 26,22 38,10 50,15 62,7 78,12" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
            </svg>
          </div>
          <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
            <span>
              Queue Depth: <strong className="text-on-surface">12</strong>
            </span>
            <span>
              Peak: <strong className="text-primary">64.2k</strong>
            </span>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">Throughput (MB/s)</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
              LIVE
            </span>
          </div>
          <div className="flex items-end justify-between gap-space-sm">
            <div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-secondary">{totalMbps} MB/s</div>
              <div className="font-mono-data text-mono-data text-on-surface-variant">1,290 R // 552 W MB/s</div>
            </div>
            <svg className="w-20 h-8 shrink-0 text-secondary" viewBox="0 0 80 32">
              <polyline fill="none" points="2,26 14,20 26,14 38,19 50,9 62,13 78,6" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" />
            </svg>
          </div>
          <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
            <span>
              Avg Latency: <strong className="text-on-surface">{avgLat} ms</strong>
            </span>
            <span>
              PCIe Bus: <strong className="text-secondary">4.0 x4</strong>
            </span>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">Thermal &amp; Wear Index</span>
            <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
              LIVE
            </span>
          </div>
          <div className="flex items-end justify-between gap-space-sm">
            <div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface">41.5 °C</div>
              <div className="font-mono-data text-mono-data text-on-surface-variant">Max: 52°C (nvme0n1)</div>
            </div>
            <div className="flex items-center gap-space-xs px-space-sm py-space-xs rounded-lg bg-surface-container-high">
              <span className="material-symbols-outlined text-primary-container text-[18px]">verified_user</span>
              <span className="font-mono-data text-mono-data text-primary">96% HEALTH</span>
            </div>
          </div>
          <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
            <span>
              Total TBW: <strong className="text-on-surface">142.8 TB</strong>
            </span>
            <span>
              SMART Errors: <strong className="text-primary">0</strong>
            </span>
          </div>
        </div>
      </div>

      {/* Physical Drive Inventory Grid */}
      <div className="flex flex-col gap-space-md">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary-container text-[20px]">hard_drive</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              01 // Physical Drive Inventory &amp; Wear Matrix
            </h2>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">4 Physical Devices Detected</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
          {[
            {
              key: 'nvme0n1' as DriveKey,
              dev: 'C:\\ (OS)',
              devColor: 'text-primary',
              type: 'SATA',
              model: 'SanDisk 512GB OS Drive',
              bus: 'SATA / AHCI // LIVE',
              badge: 'LIVE',
              badgeClass: 'bg-secondary-container/35 text-secondary',
              cap: 'Capacity: 512 GB',
              free: '225 GB Free',
              barColor: 'bg-primary-container',
              pct: 68,
              temp: '52 °C',
              tempColor: 'text-error',
              m2Label: 'WEAR',
              m2Val: '4%',
              m2Color: 'text-primary',
              m3Label: 'TBW',
              m3Val: '48.2 TB',
              iops: '38.4k',
              lat: '0.18 ms',
              latColor: 'text-primary',
              qd: '8',
              topLine: 'from-primary-container',
            },
            {
              key: 'nvme1n1' as DriveKey,
              dev: '/dev/nvme1n1',
              devColor: 'text-secondary',
              type: 'NVMe',
              model: 'Intel Optane 900P 480GB',
              bus: 'PCIe 3.0 x4 // S/N: PHMB7482',
              badge: 'LIVE',
              badgeClass: 'bg-primary-container/20 text-primary',
              cap: 'Capacity: 480 GB',
              free: '210 GB Free',
              barColor: 'bg-secondary',
              pct: 56,
              temp: '41 °C',
              tempColor: 'text-on-surface',
              m2Label: 'WEAR',
              m2Val: '1%',
              m2Color: 'text-primary',
              m3Label: 'TBW',
              m3Val: '61.4 TB',
              iops: '8.2k',
              lat: '0.09 ms',
              latColor: 'text-primary',
              qd: '2',
              topLine: 'from-secondary-container',
            },
            {
              key: 'sda' as DriveKey,
              dev: '/dev/sda',
              devColor: 'text-tertiary',
              type: 'SATA SSD',
              model: 'Crucial MX500 1TB',
              bus: 'SATA III 6Gb/s // S/N: 2114E59A',
              badge: 'LIVE',
              badgeClass: 'bg-tertiary-container/25 text-tertiary',
              cap: 'Capacity: 1.00 TB',
              free: '190 GB Free',
              barColor: 'bg-tertiary-container',
              pct: 81,
              temp: '38 °C',
              tempColor: 'text-on-surface',
              m2Label: 'WEAR',
              m2Val: '12%',
              m2Color: 'text-tertiary',
              m3Label: 'TBW',
              m3Val: '33.2 TB',
              iops: '1.9k',
              lat: '0.64 ms',
              latColor: 'text-on-surface',
              qd: '1',
              topLine: 'from-tertiary-container',
            },
            {
              key: 'sdb' as DriveKey,
              dev: '/dev/sdb',
              devColor: 'text-on-surface',
              type: 'HDD 7200',
              model: 'WD Red Pro 8TB',
              bus: 'SATA III 6Gb/s // S/N: VAG82K1L',
              badge: 'STALE',
              badgeClass: 'bg-surface-container-high text-on-surface-variant',
              cap: 'Capacity: 8.00 TB',
              free: '3.62 TB Free',
              barColor: 'bg-on-surface-variant',
              pct: 54.7,
              temp: '35 °C',
              tempColor: 'text-on-surface',
              m2Label: 'WEAR',
              m2Val: 'N/A',
              m2Color: 'text-on-surface-variant',
              m3Label: 'POH',
              m3Val: '18.4k h',
              iops: '420',
              lat: '4.85 ms',
              latColor: 'text-error',
              qd: '1',
              topLine: 'from-outline',
            },
          ].map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => setSelectedDrive(d.key)}
              className={`relative overflow-hidden rounded-xl p-space-lg shadow-md flex flex-col gap-space-md transition-colors text-left cursor-pointer ${
                selectedDrive === d.key
                  ? 'bg-surface-container ring-1 ring-primary-container/50'
                  : 'bg-surface-container-low hover:bg-surface-container'
              }`}
            >
              <div className={`absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r ${d.topLine} to-transparent`} />
              <div className="flex items-start justify-between gap-space-sm w-full">
                <div className="min-w-0">
                  <div className="flex items-center gap-space-xs">
                    <span className={`font-mono-data text-mono-data ${d.devColor}`}>{d.dev}</span>
                    <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-surface-container-high text-on-surface-variant">
                      {d.type}
                    </span>
                  </div>
                  <div className="font-panel-heading text-panel-heading text-on-surface truncate mt-space-xs">
                    {d.model}
                  </div>
                  <div className="font-mono-data text-mono-data text-on-surface-variant">{d.bus}</div>
                </div>
                <span className={`font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded shrink-0 ${d.badgeClass}`}>
                  {d.badge}
                </span>
              </div>

              <div className="bg-surface-container-lowest rounded-lg p-space-sm flex flex-col gap-space-xs w-full">
                <div className="flex justify-between font-mono-data text-mono-data">
                  <span className="text-on-surface-variant">{d.cap}</span>
                  <span className={d.devColor}>{d.free}</span>
                </div>
                <div className="w-full h-1.5 bg-surface-container-high rounded-full overflow-hidden">
                  <div className={`h-full ${d.barColor} rounded-full`} style={{ width: `${d.pct}%` }} />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-space-xs text-center w-full">
                <div className="bg-surface-container-lowest rounded-lg p-space-xs">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">TEMP</div>
                  <div className={`font-mono-data text-mono-data ${d.tempColor}`}>{d.temp}</div>
                </div>
                <div className="bg-surface-container-lowest rounded-lg p-space-xs">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">{d.m2Label}</div>
                  <div className={`font-mono-data text-mono-data ${d.m2Color}`}>{d.m2Val}</div>
                </div>
                <div className="bg-surface-container-lowest rounded-lg p-space-xs">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">{d.m3Label}</div>
                  <div className="font-mono-data text-mono-data text-on-surface">{d.m3Val}</div>
                </div>
              </div>

              <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant pt-space-xs w-full">
                <span>
                  IOPS: <strong className="text-on-surface">{d.iops}</strong>
                </span>
                <span>
                  Lat: <strong className={d.latColor}>{d.lat}</strong>
                </span>
                <span>
                  QD: <strong className="text-on-surface">{d.qd}</strong>
                </span>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* Split Panel: I/O Telemetry + SMART Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <div className="xl:col-span-7 relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-lg">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary-container text-[20px]">speed</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                02 // Real-Time I/O &amp; Latency Stream
              </h2>
            </div>
            <div className="flex items-center gap-space-md">
              <span className="flex items-center gap-space-xs font-mono-data text-mono-data text-primary">
                <span className="w-2 h-2 rounded-full bg-primary-container" />
                Read MB/s
              </span>
              <span className="flex items-center gap-space-xs font-mono-data text-mono-data text-secondary">
                <span className="w-2 h-2 rounded-full bg-secondary" />
                Write MB/s
              </span>
              <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-primary-container/20 text-primary">
                LIVE
              </span>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl p-space-md">
            <svg className="w-full h-40" viewBox="0 0 600 160">
              <line stroke="#2e3545" strokeDasharray="4 4" strokeWidth="1" x1="0" x2="600" y1="30" y2="30" />
              <line stroke="#2e3545" strokeDasharray="4 4" strokeWidth="1" x1="0" x2="600" y1="75" y2="75" />
              <line stroke="#2e3545" strokeDasharray="4 4" strokeWidth="1" x1="0" x2="600" y1="120" y2="120" />
              <polyline
                fill="none"
                points="10,110 60,95 110,102 160,65 210,72 260,40 310,55 360,32 410,48 460,28 510,42 560,35 590,38"
                stroke="#00e5ff"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2.5"
              />
              <polyline
                fill="none"
                points="10,135 60,128 110,132 160,115 210,118 260,96 310,104 360,88 410,98 460,82 510,92 560,85 590,89"
                stroke="#adc6ff"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            </svg>
            <div className="flex justify-between font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
              <span>-60s</span>
              <span>-45s</span>
              <span>-30s</span>
              <span>-15s</span>
              <span className="text-primary">NOW</span>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-sm">
            {[
              { dev: '/dev/nvme0n1', color: 'text-primary', lat: 'R: 0.14 ms // W: 0.22 ms', mbps: '1,420 MB/s', qd: 'QD: 8' },
              { dev: '/dev/nvme1n1', color: 'text-secondary', lat: 'R: 0.08 ms // W: 0.10 ms', mbps: '285 MB/s', qd: 'QD: 2' },
              { dev: '/dev/sda', color: 'text-tertiary', lat: 'R: 0.52 ms // W: 0.76 ms', mbps: '98 MB/s', qd: 'QD: 1' },
              { dev: '/dev/sdb', color: 'text-on-surface', lat: 'R: 4.10 ms // W: 5.60 ms', mbps: '39 MB/s', qd: 'QD: 1' },
            ].map((row) => (
              <div key={row.dev} className="bg-surface-container-low rounded-lg p-space-md flex items-center justify-between">
                <div>
                  <div className={`font-mono-data text-mono-data ${row.color}`}>{row.dev}</div>
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">{row.lat}</div>
                </div>
                <div className="text-right">
                  <div className="font-kpi-value text-kpi-value text-on-surface">{row.mbps}</div>
                  <div className="font-mono-data text-mono-data text-on-surface-variant">{row.qd}</div>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* SMART Inspector */}
        <div className="xl:col-span-5 relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-tertiary text-[20px]">fact_check</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">03 // SMART Attributes</h2>
            </div>
            <span className={`font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded ${smart.badgeClass}`}>
              {smart.freshness}
            </span>
          </div>

          <div className="flex flex-wrap gap-space-xs bg-surface-container-lowest p-space-xs rounded-lg">
            {(['nvme0n1', 'nvme1n1', 'sda', 'sdb'] as DriveKey[]).map((drive) => (
              <button
                key={drive}
                type="button"
                onClick={() => setSelectedDrive(drive)}
                className={`flex-1 px-space-sm py-space-xs rounded font-mono-data text-mono-data transition-colors cursor-pointer ${
                  selectedDrive === drive
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-high'
                }`}
              >
                {drive}
              </button>
            ))}
          </div>

          <div className="flex flex-col gap-space-xs">
            {smart.rows.map(([label, val, color]) => (
              <div key={label} className="bg-surface-container-low rounded-lg px-space-md py-space-sm flex items-center justify-between">
                <span className="font-body-base text-body-base text-on-surface-variant">{label}</span>
                <span className={`font-mono-data text-mono-data ${color}`}>{val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Logical Volume & Mountpoint Inventory */}
      <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
        <div className="flex flex-wrap items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-secondary text-[20px]">folder_managed</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              04 // Logical Volume &amp; Mountpoint Inventory
            </h2>
          </div>
          <span className="font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded bg-secondary-container/30 text-secondary">
            CALCULATED
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-high text-on-surface-variant font-kpi-label text-kpi-label uppercase">
                <th className="px-space-md py-space-sm rounded-l-lg">Logical Volume / Device</th>
                <th className="px-space-md py-space-sm">Mountpoint</th>
                <th className="px-space-md py-space-sm">FS Type</th>
                <th className="px-space-md py-space-sm">Capacity</th>
                <th className="px-space-md py-space-sm">Used %</th>
                <th className="px-space-md py-space-sm">Free Space</th>
                <th className="px-space-md py-space-sm rounded-r-lg text-right">Freshness</th>
              </tr>
            </thead>
            <tbody className="font-mono-data text-mono-data">
              {[
                { dev: 'SanDisk 512GB OS', devColor: 'text-primary', mnt: 'C:\\', fs: 'NTFS', cap: '512 GB', used: '56.0%', free: '225 GB', fresh: 'LIVE', freshClass: 'bg-secondary-container/35 text-secondary' },
                { dev: 'Kingston 128GB Backup', devColor: 'text-secondary', mnt: 'D:\\', fs: 'NTFS', cap: '128 GB', used: '43.0%', free: '73 GB', fresh: 'LIVE', freshClass: 'bg-secondary-container/35 text-secondary' },
              ].map((row) => (
                <tr key={row.dev} className="hover:bg-surface-container-low transition-colors">
                  <td className={`px-space-md py-space-sm ${row.devColor}`}>{row.dev}</td>
                  <td className="px-space-md py-space-sm text-on-surface">{row.mnt}</td>
                  <td className="px-space-md py-space-sm text-on-surface-variant">{row.fs}</td>
                  <td className="px-space-md py-space-sm text-on-surface">{row.cap}</td>
                  <td className={`px-space-md py-space-sm ${row.devColor}`}>{row.used}</td>
                  <td className="px-space-md py-space-sm text-on-surface">{row.free}</td>
                  <td className="px-space-md py-space-sm text-right">
                    <span className={`font-badge-caps text-badge-caps uppercase px-space-xs py-space-xs rounded ${row.freshClass}`}>
                      {row.fresh}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
