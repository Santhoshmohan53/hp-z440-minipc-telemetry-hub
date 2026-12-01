import React, { useState } from 'react';
import { MachineId, NavSectionId, TimeWindow } from '../types/telemetry';
import { MACHINE_PROFILES, TIME_WINDOW_MULTIPLIER } from '../data/telemetryData';
import { SegmentedStatusBar } from './cockpit/CockpitPrimitives';

interface TopologyThermalHeroProps {
  machine: MachineId;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
  liveConnected?: boolean;
  onNavigate: (id: NavSectionId) => void;
  compact?: boolean;
  colSpanClass?: string;
}

type HotspotKey = 'cpu' | 'vrm' | 'gpu' | 'ecc' | 'nvme' | 'chipset' | 'psu';

interface HotspotInfo {
  key: HotspotKey;
  label: string;
  pos: string;
  heatPos: string;
  heatColor: string;
  title: string;
  badge: string;
  desc: string;
  temp: string;
  power: string;
  headroom: string;
  targetTab: NavSectionId;
  statusColor: string;
}

export const TopologyThermalHero: React.FC<TopologyThermalHeroProps> = ({
  machine,
  timeWindow,
  liveTick,
  isLiveStream,
  liveConnected = false,
  onNavigate,
  compact = false,
  colSpanClass = 'col-span-1 lg:col-span-8',
}) => {
  const [selectedNode, setSelectedNode] = useState<HotspotKey>('gpu');
  const [thermalOverlayOn, setThermalOverlayOn] = useState(true);
  const [airflowOverlayOn, setAirflowOverlayOn] = useState(true);
  const [imgError, setImgError] = useState(false);

  const profile = MACHINE_PROFILES[machine];
  const isVerified = profile.verifiedInventory;
  const mult = liveConnected ? 1 : TIME_WINDOW_MULTIPLIER[timeWindow];
  const jitter = !liveConnected && isLiveStream && isVerified ? ((liveTick % 5) - 2) * 0.4 : 0;

  const cpuTemp = isVerified && profile.cpuTemp !== null ? +(profile.cpuTemp * (liveConnected ? 1 : 0.95 + mult * 0.05) + jitter * 0.4).toFixed(1) : null;
  const gpuTemp = isVerified && profile.gpuTemp !== null ? +(profile.gpuTemp * (liveConnected ? 1 : 0.95 + mult * 0.05) + jitter * 0.5).toFixed(1) : null;
  const vrmTemp = null;
  const diskTemp = null;
  const eccTemp = null;
  const pchTemp = null;
  const psuWattage = null;
  const psuCap = isVerified && machine === 'z440' ? 700 : null;
  const psuPct = psuWattage !== null && psuCap !== null ? Math.min(98, Math.round((psuWattage / psuCap) * 100)) : null;

  const hotspots: HotspotInfo[] = [
    {
      key: 'cpu',
      label: cpuTemp !== null ? `CPU ${Math.round(cpuTemp)}°C` : profile.cpuUtil !== null ? `CPU ${profile.cpuUtil}%` : 'CPU N/A',
      pos: 'top-[28%] left-[36%]',
      heatPos: 'top-[28%] left-[36%]',
      heatColor: 'rgba(0, 229, 255, 0.38)',
      title: `CPU · ${profile.cpuModel}`,
      badge: liveConnected && isVerified ? 'LIVE' : 'OFFLINE',
      desc: isVerified
        ? `${profile.cpuTopology} · ${profile.cpuUtil ?? '—'}% util${profile.cpuClock ? ` @ ${profile.cpuClock.toFixed(2)} GHz` : ''}`
        : 'CPU telemetry unavailable.',
      temp: cpuTemp !== null ? `${cpuTemp}°C` : 'N/A',
      power: profile.cpuPower !== null ? `${profile.cpuPower}W` : 'N/A',
      headroom: cpuTemp !== null ? `+${(84 - cpuTemp).toFixed(0)}°C` : 'N/A',
      targetTab: 'cpu-&-gpu',
      statusColor: liveConnected && isVerified ? 'bg-primary-container' : 'bg-on-surface-variant',
    },
    {
      key: 'vrm',
      label: 'VRM N/A',
      pos: 'top-[17%] left-[23%]',
      heatPos: 'top-[17%] left-[23%]',
      heatColor: 'rgba(228, 196, 255, 0.20)',
      title: 'VRM · NO SENSOR',
      badge: 'INACTIVE',
      desc: 'VRM sensor telemetry not connected.',
      temp: 'N/A',
      power: 'N/A',
      headroom: 'N/A',
      targetTab: 'hardware-&-thermal',
      statusColor: 'bg-on-surface-variant',
    },
    {
      key: 'gpu',
      label: gpuTemp !== null ? `GPU ${Math.round(gpuTemp)}°C` : 'GPU N/A',
      pos: 'top-[58%] left-[41%]',
      heatPos: 'top-[58%] left-[41%]',
      heatColor: 'rgba(255, 180, 171, 0.34)',
      title: `GPU · ${profile.gpuModel}`,
      badge: liveConnected && gpuTemp !== null ? 'LIVE' : 'INACTIVE',
      desc:
        gpuTemp !== null
          ? `Load ${profile.gpuLoad ?? 0}% · VRAM ${profile.gpuVramUsed?.toFixed(2) ?? '—'}/${profile.gpuVramTotal?.toFixed(0) ?? '—'}GB`
          : 'No discrete GPU sensor on this host.',
      temp: gpuTemp !== null ? `${gpuTemp}°C` : 'N/A',
      power: profile.gpuPower !== null ? `${profile.gpuPower}W` : 'N/A',
      headroom: gpuTemp !== null ? `+${(88 - gpuTemp).toFixed(0)}°C` : 'N/A',
      targetTab: 'cpu-&-gpu',
      statusColor: liveConnected && gpuTemp !== null ? 'bg-secondary' : 'bg-on-surface-variant',
    },
    {
      key: 'ecc',
      label: profile.ramPct !== null ? `RAM ${profile.ramPct}%` : 'RAM N/A',
      pos: 'top-[27%] left-[61%]',
      heatPos: 'top-[27%] left-[61%]',
      heatColor: 'rgba(173, 198, 255, 0.34)',
      title: isVerified ? `MEMORY (${profile.ramUsedGb}/${profile.ramTotalGb}G)` : 'MEMORY · UNAVAILABLE',
      badge: liveConnected && profile.ramPct !== null ? 'LIVE' : 'OFFLINE',
      desc: isVerified ? `${profile.ramSpec} · ${profile.ramFreeGb ?? '—'}GB free` : 'Memory telemetry unavailable.',
      temp: 'N/A',
      power: 'N/A',
      headroom: 'N/A',
      targetTab: 'memory-b0-b5',
      statusColor: liveConnected && profile.ramPct !== null ? 'bg-secondary' : 'bg-on-surface-variant',
    },
    {
      key: 'nvme',
      label: profile.storagePct !== null ? `DISK ${profile.storagePct}%` : 'DISK N/A',
      pos: 'top-[47%] left-[66%]',
      heatPos: 'top-[47%] left-[66%]',
      heatColor: 'rgba(0, 229, 255, 0.28)',
      title: isVerified ? `${profile.storageUsedGb}/${profile.storageTotalGb}GB USED` : 'STORAGE · UNAVAILABLE',
      badge: liveConnected && profile.storagePct !== null ? 'LIVE' : 'OFFLINE',
      desc: isVerified
        ? `${profile.storageReadMbps ?? 0}R / ${profile.storageWriteMbps ?? 0}W MB/s`
        : 'Storage telemetry unavailable.',
      temp: 'N/A',
      power: 'N/A',
      headroom: 'N/A',
      targetTab: 'storage-&-disk',
      statusColor: liveConnected && profile.storagePct !== null ? 'bg-primary-container' : 'bg-on-surface-variant',
    },
    {
      key: 'chipset',
      label: 'PCH N/A',
      pos: 'top-[69%] left-[59%]',
      heatPos: 'top-[69%] left-[59%]',
      heatColor: 'rgba(5, 102, 217, 0.20)',
      title: 'CHIPSET · NO SENSOR',
      badge: 'INACTIVE',
      desc: 'Chipset sensor telemetry not connected.',
      temp: 'N/A',
      power: 'N/A',
      headroom: 'N/A',
      targetTab: 'hardware-&-thermal',
      statusColor: 'bg-on-surface-variant',
    },
    {
      key: 'psu',
      label: 'PSU N/A',
      pos: 'top-[83%] left-[21%]',
      heatPos: 'top-[83%] left-[21%]',
      heatColor: 'rgba(0, 229, 255, 0.20)',
      title: 'PSU · NO SENSOR',
      badge: 'INACTIVE',
      desc: 'PSU sensor telemetry not connected.',
      temp: 'N/A',
      power: 'N/A',
      headroom: 'N/A',
      targetTab: 'hardware-&-thermal',
      statusColor: 'bg-on-surface-variant',
    },
  ];

  const activeInfo = hotspots.find((h) => h.key === selectedNode) ?? hotspots[0];

  return (
    <section
      id="section-topology"
      className={`${colSpanClass} relative bg-surface-container/95 rounded-xl border border-outline-variant/25 shadow-[0_8px_24px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(195,245,255,0.06)] overflow-hidden flex flex-col justify-between transition-colors hover:border-primary-container/35`}
    >
      <div className="h-[2px] w-full bg-gradient-to-r from-primary-container via-tertiary-container to-secondary-container" />
      <div className={`${compact ? 'px-2.5 pt-2 pb-2.5 gap-1.5' : 'p-space-md gap-space-sm'} flex flex-col flex-1`}>
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="material-symbols-outlined text-primary-container text-[16px]">view_in_ar</span>
            <h2 className="font-panel-heading text-[11.5px] leading-none tracking-[0.05em] uppercase text-on-surface truncate">
              <span className="text-on-surface-variant mr-1">01·02</span>
              3D Digital Twin &amp; Thermal Map · {profile.shortName}
            </h2>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setThermalOverlayOn((v) => !v)}
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-badge-caps uppercase transition-colors cursor-pointer whitespace-nowrap ${
                thermalOverlayOn
                  ? 'bg-primary-container text-on-primary-container'
                  : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
              }`}
            >
              IR {thermalOverlayOn ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => setAirflowOverlayOn((v) => !v)}
              className={`px-1.5 py-0.5 rounded text-[9.5px] font-badge-caps uppercase transition-colors cursor-pointer whitespace-nowrap ${
                airflowOverlayOn
                  ? 'bg-secondary-container text-on-secondary-container'
                  : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
              }`}
            >
              FLOW {airflowOverlayOn ? 'ON' : 'OFF'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('hardware-&-thermal')}
              className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface-container-high text-primary hover:bg-primary-container hover:text-on-primary-container text-[9.5px] font-badge-caps uppercase transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Inspect</span>
              <span className="material-symbols-outlined text-[11px]">arrow_outward</span>
            </button>
          </div>
        </div>

        {/* 3D Cutaway Viewport */}
        <div
          className={`relative w-full ${
            compact ? 'h-[188px]' : 'h-[320px]'
          } rounded-lg overflow-hidden bg-surface-container-lowest border border-outline-variant/20`}
        >
          {!imgError && isVerified ? (
            <img
              src="/src/assets/images/z440_topology_cutaway_1796056049473.jpg"
              alt="3D cutaway hardware digital twin of workstation chassis with thermal sensor overlay"
              referrerPolicy="no-referrer"
              onError={() => setImgError(true)}
              className="w-full h-full object-cover opacity-80"
            />
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-surface-container-lowest via-surface-container to-surface-container-low">
              <span className="material-symbols-outlined text-on-surface-variant text-[40px]">developer_board</span>
              <span className="font-mono-data text-[11px] text-on-surface-variant mt-1">
                {isVerified ? `${profile.shortName} DIGITAL TWIN SCHEMATIC` : `${profile.shortName} · INVENTORY UNAVAILABLE / UNVERIFIED`}
              </span>
            </div>
          )}

          {/* Cybernetic HUD Scrim & Corner Reticles */}
          <div className="absolute inset-0 bg-gradient-to-t from-surface-container-lowest/90 via-surface-container-lowest/15 to-transparent pointer-events-none" />
          <div className="absolute top-1.5 right-2 font-mono-data text-[9px] text-primary/80 uppercase pointer-events-none">
            DIGITAL TWIN · HOVER OR CLICK NODE
          </div>

          {/* Thermal IR Overlay */}
          <div
            className="absolute inset-0 transition-opacity duration-300 pointer-events-none"
            style={{ opacity: thermalOverlayOn ? 1 : 0 }}
          >
            {hotspots.map((node) => (
              <div
                key={`heat-${node.key}`}
                className={`absolute ${node.heatPos} -translate-x-1/2 -translate-y-1/2 w-24 h-24 rounded-full blur-xl`}
                style={{
                  background: `radial-gradient(circle, ${node.heatColor} 0%, rgba(12,19,34,0) 70%)`,
                }}
              />
            ))}
            <div className="absolute top-2 left-2 bg-surface-container-lowest/85 backdrop-blur-md rounded px-2 py-1 flex items-center gap-1.5 border border-outline-variant/25">
              <span className="font-kpi-label text-[8.5px] uppercase text-on-surface-variant">IR</span>
              <span className="font-mono-data text-[9px] text-secondary">25°</span>
              <div className="w-12 h-1.5 rounded-full bg-gradient-to-r from-secondary-container via-primary-container via-60% to-error" />
              <span className="font-mono-data text-[9px] text-error">85°</span>
            </div>
          </div>

          {/* Airflow Streamlines */}
          {airflowOverlayOn && (
            <svg
              className="absolute inset-0 w-full h-full pointer-events-none opacity-65"
              viewBox="0 0 600 260"
              preserveAspectRatio="none"
              aria-hidden="true"
            >
              <defs>
                <marker id="twin-airflow-arrow" markerWidth="6" markerHeight="6" refX="4" refY="3" orient="auto">
                  <path d="M0,0 L6,3 L0,6 Z" fill="#00e5ff" />
                </marker>
              </defs>
              <path
                d="M 565 88 C 470 84, 340 72, 225 74 C 140 74, 85 68, 32 58"
                fill="none"
                stroke="#00e5ff"
                strokeWidth="1.3"
                strokeDasharray="5 4"
                markerEnd="url(#twin-airflow-arrow)"
              />
              <path
                d="M 565 162 C 460 158, 360 150, 255 150 C 165 150, 95 148, 32 140"
                fill="none"
                stroke="#adc6ff"
                strokeWidth="1.3"
                strokeDasharray="5 4"
                markerEnd="url(#twin-airflow-arrow)"
              />
              <text x="488" y="76" fill="#9cf0ff" fontSize="9" fontFamily="JetBrains Mono, monospace">
                IN 24.8°C
              </text>
              <text x="14" y="48" fill="#ffb4ab" fontSize="9" fontFamily="JetBrains Mono, monospace">
                OUT 46.2°C
              </text>
            </svg>
          )}

          {/* Interactive Hotspots (click or hover to inspect) */}
          {hotspots.map((node) => {
            const active = selectedNode === node.key;
            return (
              <button
                key={node.key}
                type="button"
                onClick={() => setSelectedNode(node.key)}
                onMouseEnter={() => setSelectedNode(node.key)}
                className={`absolute ${node.pos} -translate-x-1/2 -translate-y-1/2 flex items-center gap-1 px-1.5 py-0.5 rounded-md backdrop-blur-md shadow-lg transition-transform cursor-pointer hover:scale-105 ${
                  active
                    ? 'bg-primary-container text-on-primary-container ring-1 ring-primary z-20'
                    : 'bg-surface-container-high/90 text-on-surface border border-outline-variant/35 z-10'
                }`}
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${active ? 'bg-on-primary-container' : node.statusColor}`} />
                <span className="font-mono-data text-[9.5px] leading-none whitespace-nowrap">{node.label}</span>
              </button>
            );
          })}

          {/* Floating Glass HUD Node Inspector */}
          <div className="absolute bottom-2 right-2 w-56 bg-surface-container-lowest/92 backdrop-blur-md rounded-lg p-2 shadow-xl border border-primary-container/30 z-20">
            <div className="flex items-center justify-between gap-1 mb-0.5">
              <span className="font-panel-heading text-[10px] text-primary uppercase truncate">
                {activeInfo.title}
              </span>
              <span className="font-badge-caps text-[8.5px] text-on-surface-variant uppercase shrink-0">
                {activeInfo.badge}
              </span>
            </div>
            <p className="font-body-base text-[10px] leading-[13px] text-on-surface-variant mb-1.5 line-clamp-2">
              {activeInfo.desc}
            </p>
            <div className="grid grid-cols-3 gap-1 mb-1.5 text-center">
              <div className="bg-surface-container-high/80 rounded px-1 py-0.5">
                <div className="font-kpi-label text-[8px] text-on-surface-variant">TEMP</div>
                <div className="font-mono-data text-[10px] text-on-surface tabular-nums">{activeInfo.temp}</div>
              </div>
              <div className="bg-surface-container-high/80 rounded px-1 py-0.5">
                <div className="font-kpi-label text-[8px] text-on-surface-variant">PWR</div>
                <div className="font-mono-data text-[10px] text-on-surface tabular-nums">{activeInfo.power}</div>
              </div>
              <div className="bg-surface-container-high/80 rounded px-1 py-0.5">
                <div className="font-kpi-label text-[8px] text-on-surface-variant">MARGIN</div>
                <div className="font-mono-data text-[10px] text-primary tabular-nums">{activeInfo.headroom}</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate(activeInfo.targetTab)}
              className="w-full py-0.5 px-1.5 rounded bg-surface-container-highest hover:bg-primary-container hover:text-on-primary-container text-primary font-badge-caps text-[9px] uppercase transition-colors cursor-pointer flex items-center justify-between"
            >
              <span>Drill-down Diagnostics</span>
              <span className="material-symbols-outlined text-[11px]">arrow_forward</span>
            </button>
          </div>
        </div>

        {/* Category 02: Integrated Thermal, Power Rails & Cooling Micro-Strip (No Sensor Feed — Inactive) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 opacity-45 grayscale">
          <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 flex flex-col justify-between gap-1">
            <SegmentedStatusBar
              percent={psuPct ?? 0}
              segments={10}
              label="PSU"
              rightText={psuWattage !== null ? `${Math.round(psuWattage)}W` : 'N/A'}
              tone="auto"
            />
            <span className="font-mono-data text-[9px] text-on-surface-variant truncate">
              {psuPct !== null ? `${psuPct}% · LIVE` : 'INACTIVE · NO SENSOR'}
            </span>
          </div>
          <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 flex flex-col justify-between">
            <span className="font-kpi-label text-[8.5px] uppercase text-on-surface-variant">RAILS / VCORE</span>
            <span className="font-mono-data text-[11px] text-on-surface-variant tabular-nums">
              N/A
            </span>
            <span className="font-mono-data text-[9px] text-on-surface-variant truncate">
              INACTIVE · NO SENSOR
            </span>
          </div>
          <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 flex flex-col justify-between">
            <span className="font-kpi-label text-[8.5px] uppercase text-on-surface-variant">COOLING FANS</span>
            <span className="font-mono-data text-[11px] text-on-surface-variant tabular-nums">
              N/A
            </span>
            <span className="font-mono-data text-[9px] text-on-surface-variant truncate">
              INACTIVE · NO SENSOR
            </span>
          </div>
          <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 flex flex-col justify-between">
            <span className="font-kpi-label text-[8.5px] uppercase text-on-surface-variant">THERMAL Δ</span>
            <span className="font-mono-data text-[11px] text-on-surface-variant tabular-nums">
              N/A
            </span>
            <span className="font-mono-data text-[9px] text-on-surface-variant truncate">
              INACTIVE · NO SENSOR
            </span>
          </div>
        </div>
      </div>
    </section>
  );
};
