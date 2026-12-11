import React, { useState } from 'react';
import { formatMetricValue, MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface CpuGpuViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const CpuGpuView: React.FC<CpuGpuViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
  timeWindow,
}) => {
  const [coreMode, setCoreMode] = useState<'util' | 'clock'>('util');
  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const isVerified = profile.verifiedInventory;

  const cpuAggregate =
    isVerified && liveConnected && profile.cpuUtil !== null
      ? profile.cpuUtil
      : null;
  const ringCircumference = 251.2;
  const ringOffset = +(ringCircumference * (1 - (cpuAggregate ?? 0) / 100)).toFixed(1);

  const perCorePct = profile.perCorePct ?? [];
  const perCoreMhz = profile.perCoreMhz ?? [];
  const coresList = perCorePct.length > 0
    ? perCorePct.map((pct, idx) => ({
        id: `T${String(idx).padStart(2, '0')}`,
        util: typeof pct === 'number' ? pct : null,
        ghz: perCoreMhz[idx] ? +(perCoreMhz[idx] / 1000).toFixed(2) : profile.cpuClock,
      }))
    : [];

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      {/* Sub-header */}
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
              ? `${profile.cpuModel.toUpperCase()} (${profile.cpuTopology}) · ${profile.gpuModel.toUpperCase()} (${profile.gpuVramTotal}GB)`
              : 'UNAVAILABLE (UNVERIFIED HARDWARE)'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
            {isVerified ? 'LIVE' : 'UNAVAILABLE'}
          </span>
          <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
            CALCULATED
          </span>
          <span className="px-space-sm py-space-xs rounded-full bg-tertiary-container text-on-tertiary-container font-badge-caps text-badge-caps uppercase">
            LIVE
          </span>
        </div>
      </div>

      {/* Top Bento Row */}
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
              <span className="px-space-sm py-space-xs rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                LIVE
              </span>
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
                      {cpuAggregate !== null ? `${cpuAggregate}%` : 'UNAVAIL'}
                    </span>
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">TOTAL</span>
                  </div>
                </div>
              </div>

              <div className="sm:col-span-8 grid grid-cols-2 gap-space-sm">
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">AVG CLOCK</span>
                    <span className="font-badge-caps text-badge-caps text-primary">LIVE</span>
                  </div>
                  <span className="font-kpi-value text-kpi-value text-on-surface">
                    {profile.cpuClock !== null ? profile.cpuClock.toFixed(2) : 'UNAVAIL'}{' '}
                    <span className="font-mono-data text-mono-data text-on-surface-variant">
                      {profile.cpuClock !== null ? 'GHz' : ''}
                    </span>
                  </span>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">IPC RATIO</span>
                    <span className="font-badge-caps text-badge-caps text-on-surface-variant">UNAVAIL</span>
                  </div>
                  <span className="font-kpi-value text-kpi-value text-on-surface-variant">
                    UNAVAILABLE
                  </span>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">CPU TEMP</span>
                    <span className="font-badge-caps text-badge-caps text-on-surface-variant">
                      {profile.cpuTemp !== null ? 'LIVE' : 'UNAVAIL'}
                    </span>
                  </div>
                  <span className="font-kpi-value text-kpi-value text-on-surface">
                    {formatMetricValue(profile.cpuTemp, '°C', 1)}
                  </span>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">PKG POWER</span>
                    <span className="font-badge-caps text-badge-caps text-on-surface-variant">
                      {profile.cpuPower !== null ? 'LIVE' : 'UNAVAIL'}
                    </span>
                  </div>
                  <span className="font-kpi-value text-kpi-value text-on-surface">
                    {profile.cpuPower !== null ? `${profile.cpuPower}W` : 'UNAVAILABLE'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* GPU Compute vs Memory Controller */}
        <section className="xl:col-span-6 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex items-center justify-between gap-space-sm">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-secondary text-[18px]">developer_board</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  GPU Compute vs Memory Controller
                </h2>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                LIVE
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
              <div className="bg-surface-container-low rounded-xl p-space-md flex flex-col gap-space-sm">
                <div className="flex items-center justify-between">
                  <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">GPU COMPUTE LOAD</span>
                  <span className="font-kpi-value text-kpi-value text-primary">
                    {formatMetricValue(profile.gpuLoad, '%', 0)}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-surface-container-lowest rounded-full overflow-hidden">
                  <div className="h-full bg-primary-container rounded-full" style={{ width: `${profile.gpuLoad ?? 0}%` }} />
                </div>
                <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
                  <span>TEMP {formatMetricValue(profile.gpuTemp, '°C', 0)}</span>
                  <span>NVML</span>
                </div>
              </div>

              <div className="bg-surface-container-low rounded-xl p-space-md flex flex-col gap-space-sm">
                <div className="flex items-center justify-between">
                  <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">PHYSICAL VRAM (NVML)</span>
                  <span className="font-kpi-value text-kpi-value text-secondary">
                    {profile.gpuVramUsed !== null && profile.gpuVramTotal ? `${profile.gpuVramUsed}/${profile.gpuVramTotal} GB` : 'UNAVAILABLE'}
                  </span>
                </div>
                <div className="w-full h-2.5 bg-surface-container-lowest rounded-full overflow-hidden">
                  <div
                    className="h-full bg-secondary-container rounded-full"
                    style={{
                      width: `${profile.gpuVramUsed !== null && profile.gpuVramTotal ? Math.round((profile.gpuVramUsed / profile.gpuVramTotal) * 100) : 0}%`,
                    }}
                  />
                </div>
                <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
                  <span>WDDM DED: {formatMetricValue(profile.wddmDedicatedMb, 'MB', 0)}</span>
                  <span>WDDM SHR: {formatMetricValue(profile.wddmSharedMb, 'MB', 0)}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-space-sm">
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">GPU POWER</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.gpuPower != null ? `${profile.gpuPower} W` : 'UNSUPPORTED'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">GPU DRIVER VERSION</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.gpuDriverVersion || 'UNSUPPORTED'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">CURRENT PCIe LINK</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.gpuPcieGenCurrent != null && profile.gpuPcieWidthCurrent != null
                    ? `Gen${profile.gpuPcieGenCurrent} x${profile.gpuPcieWidthCurrent}`
                    : 'UNVERIFIED'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">MAXIMUM SUPPORTED PCIe LINK</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.gpuPcieGenMax != null && profile.gpuPcieWidthMax != null
                    ? `Gen${profile.gpuPcieGenMax} x${profile.gpuPcieWidthMax}`
                    : 'UNSUPPORTED'}
                </span>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Per-Core Matrix */}
      <section className="bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
        <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
        <div className="p-space-lg flex flex-col gap-space-md">
          <div className="flex flex-wrap items-center justify-between gap-space-md">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[18px]">grid_view</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Per-Core Utilisation &amp; Clock Distribution ({profile.cpuTopology})
              </h2>
              <span className="px-space-sm py-space-xs rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                LIVE
              </span>
            </div>
            <div className="flex items-center bg-surface-container-low rounded-lg p-space-xs gap-space-xs">
              <button
                type="button"
                onClick={() => setCoreMode('util')}
                className={`px-space-sm py-space-xs rounded font-button-label text-button-label transition-all cursor-pointer ${
                  coreMode === 'util'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                UTIL %
              </button>
              <button
                type="button"
                onClick={() => setCoreMode('clock')}
                className={`px-space-sm py-space-xs rounded font-button-label text-button-label transition-all cursor-pointer ${
                  coreMode === 'clock'
                    ? 'bg-primary-container text-on-primary-container'
                    : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                CLOCK GHz
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-6 gap-space-sm">
            {coresList.length === 0 ? (
              <div className="col-span-full font-mono-data text-mono-data text-on-surface-variant py-space-sm">
                Per-thread utilization &amp; clock data UNAVAILABLE (waiting for live collector frame).
              </div>
            ) : (
              coresList.map((c) => {
                const utilVal = c.util ?? 0;
                const pct =
                  coreMode === 'util'
                    ? utilVal
                    : c.ghz !== null
                    ? Math.min(100, Math.max(10, Math.round((c.ghz / 4.0) * 100)))
                    : 0;
                const valText =
                  coreMode === 'util'
                    ? c.util !== null
                      ? `${c.util}%`
                      : 'UNAVAIL'
                    : c.ghz !== null
                    ? `${c.ghz.toFixed(2)}G`
                    : 'UNAVAIL';
                const barColor = utilVal > 85 ? 'bg-tertiary-container' : 'bg-primary-container';
                return (
                  <div
                    key={c.id}
                    className="bg-surface-container-low rounded-lg p-space-sm flex flex-col gap-space-xs hover:bg-surface-container-high transition-colors"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono-data text-mono-data text-on-surface-variant">{c.id}</span>
                      <span className="font-mono-data text-mono-data text-on-surface">{valText}</span>
                    </div>
                    <div className="w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
                      <div className={`h-full ${barColor} rounded-full transition-all`} style={{ width: `${pct}%` }} />
                    </div>
                    <div className="flex items-center justify-between font-kpi-label text-kpi-label text-on-surface-variant">
                      <span>{c.ghz !== null ? `${c.ghz.toFixed(2)}G` : '—'}</span>
                      <span>1T</span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </section>

      {/* C-State & CUDA/PCIe Row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <section className="xl:col-span-6 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-primary text-[18px]">speed</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Windows OS Processor Counters &amp; Inventory
                </h2>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                {liveConnected ? 'LIVE · WIN32' : 'STALE'}
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-space-sm">
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">BASE / MAX CLOCK</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.cpuBaseMhz != null ? `${(profile.cpuBaseMhz / 1000).toFixed(2)} GHz` : 'UNSUPPORTED'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">PROCESSOR QUEUE LEN</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.cpuQueueLen != null ? String(profile.cpuQueueLen) : 'UNSUPPORTED'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">CONTEXT SWITCHES / S</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.cpuContextSwitchesSec != null ? profile.cpuContextSwitchesSec.toLocaleString() : 'UNSUPPORTED'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">INTERRUPT RATE / S</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.cpuInterruptRate != null ? profile.cpuInterruptRate.toLocaleString() : 'UNSUPPORTED'}
                </span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">THROTTLE / UNCORE</span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">UNSUPPORTED</span>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm flex flex-col">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">CPU VCORE</span>
                <span className="font-mono-data text-mono-data text-on-surface">
                  {profile.cpuVcore != null ? `${profile.cpuVcore.toFixed(3)} V` : 'UNSUPPORTED'}
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="xl:col-span-6 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-tertiary text-[18px]">neurology</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  NVML GPU Utilization &amp; PCIe Hardware Identity
                </h2>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                {liveConnected && profile.gpuLoad != null ? 'LIVE · NVML' : 'UNSUPPORTED'}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-space-sm">
              {[
                {
                  label: 'GPU COMPUTE UTILIZATION',
                  val: profile.gpuLoad != null ? `${profile.gpuLoad}%` : 'UNSUPPORTED',
                  pct: profile.gpuLoad ?? 0,
                  text: 'text-primary',
                  bar: 'bg-primary-container',
                },
                {
                  label: 'GPU MEMORY UTILIZATION',
                  val: profile.gpuMemCtrlLoad != null ? `${profile.gpuMemCtrlLoad}%` : 'UNSUPPORTED',
                  pct: profile.gpuMemCtrlLoad ?? 0,
                  text: 'text-secondary',
                  bar: 'bg-secondary-container',
                },
              ].map((item) => (
                <div key={item.label} className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">{item.label}</span>
                    <span className={`font-mono-data text-mono-data ${item.text}`}>{item.val}</span>
                  </div>
                  <div className="w-full h-2 bg-surface-container-lowest rounded-full overflow-hidden">
                    <div className={`h-full ${item.bar} rounded-full`} style={{ width: `${item.pct}%` }} />
                  </div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-3 gap-space-sm font-mono-data text-[11px]">
              <div className="bg-surface-container-low rounded-lg p-space-sm">
                <div className="text-on-surface-variant text-[9px] uppercase">PCI BUS ID</div>
                <div className="text-on-surface">{profile.gpuPciBusId || 'UNSUPPORTED'}</div>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm">
                <div className="text-on-surface-variant text-[9px] uppercase">VENDOR / DEVICE</div>
                <div className="text-on-surface">
                  {profile.gpuPciVendorId && profile.gpuPciDeviceId
                    ? `${profile.gpuPciVendorId}:${profile.gpuPciDeviceId}`
                    : 'UNSUPPORTED'}
                </div>
              </div>
              <div className="bg-surface-container-low rounded-lg p-space-sm">
                <div className="text-on-surface-variant text-[9px] uppercase">NVML POWER</div>
                <div className="text-on-surface">
                  {profile.gpuPower != null ? `${profile.gpuPower} W` : 'UNSUPPORTED'}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>

      {/* Bottom Row: VRAM Allocation & Power/Temp History */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <section className="xl:col-span-5 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-secondary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-secondary text-[18px]">pie_chart</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  GPU MEMORY ({profile.gpuVramTotal !== null ? `${profile.gpuVramTotal.toFixed(1)} GB` : 'UNSUPPORTED'})
                </h2>
              </div>
              <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                {liveConnected && profile.gpuVramUsed !== null ? 'LIVE · NVML' : 'UNSUPPORTED'}
              </span>
            </div>

            <div className="w-full h-5 bg-surface-container-lowest rounded-full overflow-hidden flex">
              <div
                className="h-full bg-primary-container"
                style={{
                  width: `${
                    profile.gpuVramUsed != null && profile.gpuVramTotal
                      ? Math.min(100, Math.round((profile.gpuVramUsed / profile.gpuVramTotal) * 100))
                      : 0
                  }%`,
                }}
              />
            </div>

            <div className="flex flex-col gap-space-xs">
              {[
                {
                  dot: 'bg-primary-container',
                  label: 'GPU MEMORY USED',
                  val: profile.gpuVramUsed != null ? `${profile.gpuVramUsed.toFixed(2)} GB` : 'UNSUPPORTED',
                  valColor: 'text-on-surface',
                },
                {
                  dot: 'bg-surface-container-highest',
                  label: 'GPU MEMORY TOTAL',
                  val: profile.gpuVramTotal != null ? `${profile.gpuVramTotal.toFixed(2)} GB` : 'UNSUPPORTED',
                  valColor: 'text-primary',
                },
                {
                  dot: 'bg-secondary-container',
                  label: 'WDDM DEDICATED / SHARED',
                  val:
                    profile.wddmDedicatedMb != null
                      ? `${profile.wddmDedicatedMb} MB / ${profile.wddmSharedMb ?? 0} MB`
                      : 'UNSUPPORTED',
                  valColor: 'text-on-surface-variant',
                },
              ].map((row) => (
                <div
                  key={row.label}
                  className="flex items-center justify-between bg-surface-container-low rounded-lg px-space-md py-space-sm"
                >
                  <div className="flex items-center gap-space-sm">
                    <span className={`w-2.5 h-2.5 rounded-full ${row.dot}`} />
                    <span className="font-body-base text-body-base text-on-surface">{row.label}</span>
                  </div>
                  <span className={`font-mono-data text-mono-data ${row.valColor}`}>{row.val}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="xl:col-span-7 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex flex-wrap items-center justify-between gap-space-sm">
              <div className="flex items-center gap-space-sm">
                <span className="material-symbols-outlined text-primary text-[18px]">show_chart</span>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Power Limit &amp; Temperature History ({timeWindow})
                </h2>
              </div>
              <div className="flex items-center gap-space-md">
                <span className="flex items-center gap-space-xs font-mono-data text-mono-data text-primary">
                  <span className="w-2.5 h-0.5 bg-primary-container inline-block" /> {profile.gpuPower}W PWR
                </span>
                <span className="flex items-center gap-space-xs font-mono-data text-mono-data text-tertiary">
                  <span className="w-2.5 h-0.5 bg-tertiary-container inline-block" /> {profile.gpuTemp}°C TEMP
                </span>
                <span className="px-space-sm py-space-xs rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                  LIVE
                </span>
              </div>
            </div>

            <div className="bg-surface-container-lowest rounded-xl p-space-md">
              <svg className="w-full h-44 overflow-visible" viewBox="0 0 600 180">
                <line className="text-error" stroke="currentColor" strokeDasharray="4 4" strokeWidth="1" x1="0" x2="600" y1="25" y2="25" />
                <text className="text-error font-mono-data text-mono-data" fill="currentColor" x="4" y="18">
                  200W TDP
                </text>
                <path
                  className="text-primary-container/15"
                  d="M0,110 L50,95 L100,80 L150,88 L200,60 L250,48 L300,55 L350,40 L400,45 L450,38 L500,44 L550,36 L600,42 L600,170 L0,170 Z"
                  fill="currentColor"
                />
                <polyline
                  className="text-primary-container"
                  fill="none"
                  points="0,110 50,95 100,80 150,88 200,60 250,48 300,55 350,40 400,45 450,38 500,44 550,36 600,42"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                />
                <polyline
                  className="text-tertiary-container"
                  fill="none"
                  points="0,135 50,128 100,120 150,118 200,108 250,102 300,98 350,92 400,90 450,88 500,86 550,85 600,84"
                  stroke="currentColor"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth="2"
                />
              </svg>
              <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant pt-space-xs">
                <span>-60m</span>
                <span>-45m</span>
                <span>-30m</span>
                <span>-15m</span>
                <span>NOW</span>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
