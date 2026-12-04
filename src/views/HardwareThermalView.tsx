import React from 'react';
import { DataQualityBadge, OfflineNoticeBanner } from '../components/DataQualityBadge';
import { formatMetricValue } from '../data/telemetryData';
import { MachineId, MachineProfile } from '../types/telemetry';

interface HardwareThermalViewProps {
  machine: MachineId;
  profile: MachineProfile;
  liveConnected?: boolean;
  liveTick: number;
  isLiveStream: boolean;
}

export const HardwareThermalView: React.FC<HardwareThermalViewProps> = ({
  machine,
  profile,
  liveConnected = false,
}) => {
  const isZ440 = machine === 'z440';

  const nodes = [
    {
      id: 'cpu',
      title: `CPU PACKAGE (${profile.cpuModel})`,
      hasLive: liveConnected && profile.cpuTemp !== null,
      desc: isZ440
        ? `${profile.cpuTopology} · ${profile.cpuTdp ?? 140}W TDP · TjMax 84°C.`
        : 'MiniPC host processor.',
      temp: liveConnected ? formatMetricValue(profile.cpuTemp, '°C', 1) : 'UNAVAILABLE',
      power: liveConnected ? formatMetricValue(profile.cpuPower, 'W', 1) : 'UNAVAILABLE',
      headroom:
        liveConnected && profile.cpuTemp !== null ? `+${(84 - profile.cpuTemp).toFixed(1)} °C` : 'UNAVAILABLE',
    },
    {
      id: 'gpu',
      title: `GPU (${profile.gpuModel})`,
      hasLive: liveConnected && profile.gpuTemp !== null,
      desc: isZ440 ? `VRAM Capacity: ${profile.gpuVramTotal ?? 2} GB GDDR5.` : 'No discrete GPU sensor.',
      temp: liveConnected ? formatMetricValue(profile.gpuTemp, '°C', 1) : 'UNAVAILABLE',
      power: liveConnected ? formatMetricValue(profile.gpuPower, 'W', 1) : 'UNAVAILABLE',
      headroom:
        liveConnected && profile.gpuTemp !== null ? `+${(88 - profile.gpuTemp).toFixed(1)} °C` : 'UNAVAILABLE',
    },
    {
      id: 'ecc',
      title: `SYSTEM RAM (${profile.ramSpec})`,
      hasLive: false,
      desc: `${profile.ramTotalGb ?? 'UNAVAILABLE'} GB installed. DIMM temperature sensors not connected.`,
      temp: 'UNAVAILABLE (NO SENSOR)',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
    },
    {
      id: 'vrm',
      title: 'VRM MOSFET BANK',
      hasLive: false,
      desc: 'Motherboard VRM thermal probe not exposed by collector.',
      temp: 'UNAVAILABLE (NO SENSOR)',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
    },
    {
      id: 'chipset',
      title: isZ440 ? 'INTEL C612 PCH' : 'MINIPC CHIPSET',
      hasLive: false,
      desc: 'PCH thermal sensor not exposed by collector.',
      temp: 'UNAVAILABLE (NO SENSOR)',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
    },
    {
      id: 'psu',
      title: isZ440 ? 'HP 700W 80+ GOLD PSU' : 'EXTERNAL DC ADAPTER',
      hasLive: false,
      desc: 'PSU PMBus wattage/temp telemetry not connected.',
      temp: 'UNAVAILABLE (NO SENSOR)',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
    },
  ];

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              01 // Hardware &amp; Thermal Diagnostics
            </span>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.name.toUpperCase()} ({profile.shortName})
          </span>
        </div>
        <DataQualityBadge
          quality={liveConnected ? 'LIVE' : 'UNAVAILABLE'}
          labelOverride={liveConnected ? 'PARTIAL LIVE' : 'OFFLINE'}
        />
      </div>

      {!liveConnected && <OfflineNoticeBanner subsystem="Hardware & Thermal Sensors" />}

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter">
        {nodes.map((n) => (
          <section
            key={n.id}
            className="bg-surface-container rounded-xl p-space-lg border border-outline-variant/25 flex flex-col gap-space-sm"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-panel-heading text-panel-heading uppercase text-on-surface">{n.title}</h3>
              <DataQualityBadge
                quality={n.hasLive ? 'LIVE' : 'UNAVAILABLE'}
                labelOverride={n.hasLive ? 'LIVE' : 'UNAVAILABLE'}
              />
            </div>
            <p className="text-[12px] text-on-surface-variant">{n.desc}</p>
            <div className="grid grid-cols-3 gap-2 pt-2 font-mono-data text-mono-data">
              <div className="bg-surface-container-low rounded p-2">
                <div className="text-[10px] text-on-surface-variant">TEMP</div>
                <div className="text-on-surface truncate">{n.temp}</div>
              </div>
              <div className="bg-surface-container-low rounded p-2">
                <div className="text-[10px] text-on-surface-variant">POWER</div>
                <div className="text-on-surface truncate">{n.power}</div>
              </div>
              <div className="bg-surface-container-low rounded p-2">
                <div className="text-[10px] text-on-surface-variant">HEADROOM</div>
                <div className="text-on-surface truncate">{n.headroom}</div>
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
};
