import React, { useRef, useState } from 'react';
import { formatMetricValue, MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile } from '../types/telemetry';

interface HardwareThermalViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  liveTick: number;
  isLiveStream: boolean;
}

type NodeKey = 'cpu' | 'vrm' | 'gpu' | 'ecc' | 'chipset' | 'psu';

export const HardwareThermalView: React.FC<HardwareThermalViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
}) => {
  const [selectedNode, setSelectedNode] = useState<NodeKey>('cpu');
  const [overlayOn, setOverlayOn] = useState(true);
  const [imgError, setImgError] = useState(false);

  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const liveNodeData: Record<
    NodeKey,
    { title: string; badge: string; desc: string; temp: string; power: string; headroom: string }
  > = {
    cpu: {
      title: `CPU PACKAGE (${profile.cpuModel.toUpperCase()})`,
      badge: liveConnected && profile.cpuTemp !== null ? 'LIVE' : (profile.sensorSources?.hwinfo_available === false ? 'NOT RUNNING' : 'UNSUPPORTED'),
      desc: `${profile.cpuTopology} · HWiNFO: ${profile.sensorSources?.hwinfo_available ? 'ACTIVE' : (profile.hwinfoError || 'NOT RUNNING')}`,
      temp: profile.cpuTemp !== null ? formatMetricValue(profile.cpuTemp, '°C', 1) : (profile.sensorSources?.hwinfo_available === false ? 'UNAVAILABLE · HWINFO SHARED MEMORY CLOSED' : 'UNSUPPORTED · SENSOR NOT EXPOSED'),
      power: profile.cpuPower !== null ? formatMetricValue(profile.cpuPower, 'W', 1) : (profile.sensorSources?.hwinfo_available === false ? 'UNAVAILABLE · HWINFO SHARED MEMORY CLOSED' : 'UNSUPPORTED · SENSOR NOT EXPOSED'),
      headroom: profile.cpuTemp !== null ? `+${(84 - profile.cpuTemp).toFixed(1)} °C` : (profile.sensorSources?.hwinfo_available === false ? 'UNAVAILABLE' : 'UNSUPPORTED'),
    },
    vrm: {
      title: 'VRM TEMPERATURE',
      badge: liveConnected && profile.vrmTemp != null ? 'LIVE' : 'UNSUPPORTED',
      desc: profile.vrmTemp != null ? 'Measured from HWiNFO VRM sensor.' : 'Motherboard VRM thermal probe not exposed.',
      temp: profile.vrmTemp != null ? `${profile.vrmTemp.toFixed(1)} °C` : 'UNSUPPORTED · SENSOR NOT EXPOSED',
      power: 'UNSUPPORTED · SENSOR NOT EXPOSED',
      headroom: profile.vrmTemp != null ? `+${(105 - profile.vrmTemp).toFixed(1)} °C` : 'UNSUPPORTED',
    },
    gpu: {
      title: `${profile.gpuModel.toUpperCase()}`,
      badge: liveConnected && profile.gpuTemp !== null ? 'LIVE' : 'UNSUPPORTED',
      desc: `NVML · VRAM ${profile.gpuVramUsed ?? '—'}/${profile.gpuVramTotal ?? '—'} GB`,
      temp: profile.gpuTemp !== null ? formatMetricValue(profile.gpuTemp, '°C', 1) : 'UNSUPPORTED · SENSOR NOT EXPOSED',
      power: profile.gpuPower != null ? formatMetricValue(profile.gpuPower, 'W', 1) : 'UNSUPPORTED · SENSOR NOT EXPOSED',
      headroom: profile.gpuTemp !== null ? `+${(88 - profile.gpuTemp).toFixed(1)} °C` : 'UNSUPPORTED',
    },
    ecc: {
      title: `SYSTEM RAM (${profile.ramSpec})`,
      badge: 'UNSUPPORTED',
      desc: `${profile.ramTotalGb ?? '—'} GB installed. DIMM temperature sensors not exposed.`,
      temp: 'UNSUPPORTED · SENSOR NOT EXPOSED',
      power: 'UNSUPPORTED · SENSOR NOT EXPOSED',
      headroom: 'UNSUPPORTED',
    },
    chipset: {
      title: 'PCH TEMPERATURE',
      badge: liveConnected && profile.pchTemp != null ? 'LIVE' : 'UNSUPPORTED',
      desc: profile.pchTemp != null ? 'Measured from HWiNFO PCH sensor.' : 'Chipset thermal sensor not exposed.',
      temp: profile.pchTemp != null ? `${profile.pchTemp.toFixed(1)} °C` : 'UNSUPPORTED · SENSOR NOT EXPOSED',
      power: 'UNSUPPORTED · SENSOR NOT EXPOSED',
      headroom: profile.pchTemp != null ? `+${(95 - profile.pchTemp).toFixed(1)} °C` : 'UNSUPPORTED',
    },
    psu: {
      title: 'PSU TELEMETRY',
      badge: liveConnected && profile.psuPower != null ? 'LIVE' : 'UNSUPPORTED',
      desc: profile.psuPower != null ? 'Measured from HWiNFO PSU sensor.' : 'PSU PMBus telemetry not exposed.',
      temp: 'UNSUPPORTED · SENSOR NOT EXPOSED',
      power: profile.psuPower != null ? `${profile.psuPower.toFixed(1)} W` : 'UNSUPPORTED · SENSOR NOT EXPOSED',
      headroom: 'UNSUPPORTED',
    },
  };

  const topologyRef = useRef<HTMLElement>(null);
  const airflowRef = useRef<HTMLElement>(null);
  const thermalsRef = useRef<HTMLElement>(null);
  const powerRef = useRef<HTMLElement>(null);
  const eccRef = useRef<HTMLElement>(null);

  const scrollTo = (ref: React.RefObject<HTMLElement | null>) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const info = liveNodeData[selectedNode];

  return (
    <div className="flex flex-col w-full gap-space-lg pb-space-xl">
      {/* Sub-header & Quick Jump */}
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md shadow-sm">
        <div className="flex flex-wrap items-center gap-space-md">
          <span className="px-space-sm py-space-xs rounded-lg bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
            01 // HARDWARE &amp; THERMAL
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            {machine === 'z440' ? 'CHASSIS: HP Z440 TOWER (X99-C612)' : 'CHASSIS: MINIPC EDGE NODE (FP7)'}
          </span>
          <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
            THERMAL NOMINAL
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-space-xs">
          {[
            { label: 'TOPOLOGY', ref: topologyRef },
            { label: 'AIRFLOW & FANS', ref: airflowRef },
            { label: 'SENSORS', ref: thermalsRef },
            { label: 'POWER RAILS', ref: powerRef },
            { label: 'ECC SLOTS', ref: eccRef },
          ].map((btn) => (
            <button
              key={btn.label}
              type="button"
              onClick={() => scrollTo(btn.ref)}
              className="px-space-sm py-space-xs rounded-lg bg-surface-container-high text-on-surface hover:bg-primary-container hover:text-on-primary-container transition-all font-button-label text-button-label cursor-pointer"
            >
              {btn.label}
            </button>
          ))}
        </div>
      </div>

      {/* Topology & PSU Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter" id="topology">
        <section
          ref={topologyRef}
          className="lg:col-span-8 bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md relative overflow-hidden"
        >
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[20px]">view_in_ar</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                HP Z440 3D Hardware Topology &amp; Thermal Map
              </h2>
            </div>
            <div className="flex items-center gap-space-sm">
              <button
                type="button"
                onClick={() => setOverlayOn((v) => !v)}
                className={`px-space-sm py-space-xs rounded-lg font-badge-caps text-badge-caps uppercase transition-all cursor-pointer ${
                  overlayOn
                    ? 'bg-primary-container text-on-primary-container'
                    : 'bg-surface-container-high text-on-surface-variant'
                }`}
              >
                THERMAL OVERLAY: {overlayOn ? 'ON' : 'OFF'}
              </button>
              <span className="px-space-sm py-space-xs rounded-lg bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
                {liveConnected && profile.gpuTemp !== null ? 'PARTIAL LIVE' : 'UNAVAILABLE'}
              </span>
            </div>
          </div>

          <div className="relative w-full h-[360px] rounded-xl overflow-hidden bg-surface-container-lowest">
            {!imgError ? (
              <img
                src="/src/assets/images/z440_topology_cutaway_1796056049473.jpg"
                alt="Isometric 3D technical cutaway render of HP Z440 workstation interior with thermal overlay"
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover opacity-80"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-surface-container-lowest via-surface-container to-surface-container-low">
                <span className="material-symbols-outlined text-primary text-[48px]">developer_board</span>
                <span className="font-mono-data text-mono-data text-on-surface-variant mt-2">
                  HP Z440 X99-C612 CHASSIS TOPOLOGY SCHEMATIC
                </span>
              </div>
            )}

            <div
              className="absolute inset-0 bg-gradient-to-tr from-surface-container-lowest/90 via-transparent to-primary-container/15 transition-opacity duration-300 pointer-events-none"
              style={{ opacity: overlayOn ? 1 : 0.15 }}
            />

            {[
              { key: 'cpu' as NodeKey, label: `CPU ${liveNodeData.cpu.temp}`, pos: 'top-[28%] left-[38%]', dot: liveNodeData.cpu.badge === 'LIVE' ? 'bg-primary-container' : 'bg-outline' },
              { key: 'vrm' as NodeKey, label: 'VRM UNAVAIL', pos: 'top-[18%] left-[26%]', dot: 'bg-outline' },
              { key: 'gpu' as NodeKey, label: `GPU ${liveNodeData.gpu.temp}`, pos: 'top-[58%] left-[44%]', dot: liveNodeData.gpu.badge === 'LIVE' ? 'bg-primary-container' : 'bg-outline' },
              { key: 'ecc' as NodeKey, label: `RAM ${profile.ramUsedGb !== null ? `${profile.ramUsedGb.toFixed(1)}G` : 'UNAVAIL'}`, pos: 'top-[32%] left-[58%]', dot: 'bg-outline' },
              { key: 'chipset' as NodeKey, label: 'PCH UNAVAIL', pos: 'top-[68%] left-[62%]', dot: 'bg-outline' },
              { key: 'psu' as NodeKey, label: 'PSU UNAVAIL', pos: 'top-[82%] left-[24%]', dot: 'bg-outline' },
            ].map((node) => {
              const active = selectedNode === node.key;
              return (
                <button
                  key={node.key}
                  type="button"
                  onClick={() => setSelectedNode(node.key)}
                  className={`absolute ${node.pos} -translate-x-1/2 -translate-y-1/2 flex items-center gap-space-xs px-space-sm py-space-xs rounded-lg backdrop-blur-md shadow-lg hover:scale-105 transition-transform cursor-pointer ${
                    active
                      ? 'bg-primary-container text-on-primary-container ring-2 ring-primary'
                      : 'bg-surface-container-high/95 text-on-surface'
                  }`}
                >
                  <span className={`w-2 h-2 rounded-full ${active ? 'bg-on-primary-container' : node.dot}`} />
                  <span className="font-mono-data text-mono-data">{node.label}</span>
                </button>
              );
            })}

            {/* Node Inspector Overlay */}
            <div className="absolute bottom-space-md right-space-md left-space-md sm:left-auto sm:w-80 bg-surface-container-low/95 backdrop-blur-md rounded-xl p-space-md shadow-xl border border-outline-variant/20">
              <div className="flex items-center justify-between mb-space-xs gap-2">
                <span className="font-panel-heading text-panel-heading text-primary uppercase truncate">
                  {info.title}
                </span>
                <span className="px-space-xs py-space-xs rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase shrink-0">
                  {info.badge}
                </span>
              </div>
              <p className="font-body-base text-body-base text-on-surface-variant mb-space-sm">{info.desc}</p>
              <div className="grid grid-cols-3 gap-space-xs">
                <div className="bg-surface-container-high rounded-lg p-space-xs">
                  <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">TEMP</div>
                  <div className="font-mono-data text-mono-data text-on-surface">{info.temp}</div>
                </div>
                <div className="bg-surface-container-high rounded-lg p-space-xs">
                  <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">POWER</div>
                  <div className="font-mono-data text-mono-data text-on-surface">{info.power}</div>
                </div>
                <div className="bg-surface-container-high rounded-lg p-space-xs">
                  <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">HEADROOM</div>
                  <div className="font-mono-data text-mono-data text-primary">{info.headroom}</div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* PSU & Power Rails */}
        <section
          ref={powerRef}
          className="lg:col-span-4 bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between gap-space-md"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[20px]">bolt</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">PSU &amp; Power Rails</h2>
            </div>
            <span className="px-space-sm py-space-xs rounded-lg bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              {liveConnected && profile.psuPower != null ? 'LIVE · HWiNFO' : 'UNSUPPORTED · SENSOR NOT EXPOSED'}
            </span>
          </div>

          <div className="bg-surface-container-low rounded-xl p-space-md flex items-center justify-between gap-space-md">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100">
                <circle className="text-surface-container-highest" cx="50" cy="50" fill="none" r="40" stroke="currentColor" strokeWidth="10" />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-kpi-value text-kpi-value text-on-surface-variant">
                  {liveConnected && profile.psuPower != null ? `${Math.round(profile.psuPower)}W` : 'UNSUPP'}
                </span>
                <span className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">PSU</span>
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">PSU TELEMETRY</div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant mt-space-xs">
                {liveConnected && profile.psuPower != null ? `${profile.psuPower.toFixed(1)} W` : 'UNSUPPORTED · SENSOR NOT EXPOSED'}
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                Last sensor update: {profile.hwinfoLastOkIso || profile.sampledAtIso || 'NONE'}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-space-sm">
            {[
              {
                label: 'CPU PACKAGE POWER',
                badge: liveConnected && profile.cpuPower != null ? 'LIVE' : 'UNSUPPORTED',
                badgeClass: liveConnected && profile.cpuPower != null ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                val: liveConnected && profile.cpuPower != null ? `${profile.cpuPower.toFixed(1)} W` : 'UNSUPPORTED · SENSOR NOT EXPOSED',
                sub: 'Source: HWiNFO',
              },
              {
                label: 'CPU VCORE',
                badge: liveConnected && profile.cpuVcore != null ? 'LIVE' : 'UNSUPPORTED',
                badgeClass: liveConnected && profile.cpuVcore != null ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                val: liveConnected && profile.cpuVcore != null ? `${profile.cpuVcore.toFixed(3)} V` : 'UNSUPPORTED · SENSOR NOT EXPOSED',
                sub: 'Source: HWiNFO',
              },
              {
                label: '+12V RAIL',
                badge: 'UNSUPPORTED',
                badgeClass: 'bg-surface-container-high text-on-surface-variant',
                val: 'UNSUPPORTED · SENSOR NOT EXPOSED',
                sub: 'No voltage probe',
              },
              {
                label: 'GPU POWER',
                badge: liveConnected && profile.gpuPower != null ? 'LIVE' : 'UNSUPPORTED',
                badgeClass: liveConnected && profile.gpuPower != null ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                val: liveConnected && profile.gpuPower != null ? `${profile.gpuPower.toFixed(1)} W` : 'UNSUPPORTED · SENSOR NOT EXPOSED',
                sub: 'Source: NVML',
              },
            ].map((rail) => (
              <div key={rail.label} className="bg-surface-container-low rounded-xl p-space-md">
                <div className="flex items-center justify-between mb-space-xs">
                  <span className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">{rail.label}</span>
                  <span className={`px-space-xs py-space-xs rounded font-badge-caps text-badge-caps ${rail.badgeClass}`}>
                    {rail.badge}
                  </span>
                </div>
                <div className="font-kpi-value text-kpi-value text-on-surface">{rail.val}</div>
                <div className="font-mono-data text-mono-data text-on-surface-variant">{rail.sub}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* Airflow & Thermal Sensors */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter">
        <section
          ref={airflowRef}
          className="lg:col-span-6 bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md"
        >
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[20px]">air</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Fan Tachometers &amp; Sensor Discovery
              </h2>
            </div>
            <span className="px-space-xs py-space-xs rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              SOURCE: {profile.sensorSources?.hwinfo_available ? 'HWiNFO SHARED MEMORY' : 'HWiNFO NOT RUNNING'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-space-sm">
            {[
              { label: 'CPU FAN RPM', val: liveConnected && profile.cpuFanRpm != null ? `${profile.cpuFanRpm} RPM` : 'UNSUPPORTED · SENSOR NOT EXPOSED' },
              { label: 'SYSTEM FAN RPM', val: liveConnected && profile.sysFanRpm != null ? `${profile.sysFanRpm} RPM` : 'UNSUPPORTED · SENSOR NOT EXPOSED' },
            ].map((fan) => (
              <div key={fan.label} className="bg-surface-container-low rounded-xl p-space-md">
                <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">{fan.label}</div>
                <div className="font-kpi-value text-kpi-value text-on-surface mt-space-xs">{fan.val}</div>
                <div className="font-mono-data text-mono-data text-on-surface-variant">Source: HWiNFO</div>
              </div>
            ))}
          </div>

          <div className="bg-surface-container-lowest rounded-xl p-space-md max-h-48 overflow-y-auto">
            <div className="flex items-center justify-between mb-space-xs">
              <span className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">
                SENSOR DISCOVERY ({profile.discoveredSensors?.length ?? 0} EXPOSED)
              </span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">
                {profile.hwinfoError || (profile.hwinfoLastOkIso ? `Updated ${profile.hwinfoLastOkIso}` : 'No active HWiNFO')}
              </span>
            </div>
            {profile.discoveredSensors && profile.discoveredSensors.length > 0 ? (
              <div className="flex flex-col gap-1">
                {profile.discoveredSensors.slice(0, 16).map((s, idx) => (
                  <div key={`${s.label}-${idx}`} className="flex items-center justify-between font-mono-data text-[11px] py-0.5 border-b border-outline-variant/10">
                    <span className="text-on-surface truncate">{s.sensor} · {s.label}</span>
                    <span className="text-primary shrink-0">{s.value} {s.unit} ({s.source})</span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="font-mono-data text-mono-data text-on-surface-variant py-space-sm">
                UNSUPPORTED · SENSOR NOT EXPOSED ({profile.hwinfoError || 'Start HWiNFO64 in Sensors mode with Shared Memory enabled'})
              </div>
            )}
          </div>
        </section>

        {/* Thermal Sensor Matrix */}
        <section
          ref={thermalsRef}
          className="lg:col-span-6 bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[20px]">thermostat</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">Thermal Sensor Matrix</h2>
            </div>
            <span className="font-mono-data text-mono-data text-on-surface-variant">
              {`${[liveNodeData.cpu.badge === 'LIVE', liveNodeData.gpu.badge === 'LIVE'].filter(Boolean).length} LIVE · ${6 - [liveNodeData.cpu.badge === 'LIVE', liveNodeData.gpu.badge === 'LIVE'].filter(Boolean).length} UNAVAIL`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-sm">
            {[
              {
                name: 'CPU PACKAGE TEMP',
                badge: liveNodeData.cpu.badge,
                badgeClass: liveNodeData.cpu.badge === 'LIVE' ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                temp: liveNodeData.cpu.temp,
                rightTop: 'HWiNFO',
                rightBot: liveNodeData.cpu.headroom,
                rightColor: liveNodeData.cpu.badge === 'LIVE' ? 'text-primary' : 'text-on-surface-variant',
              },
              {
                name: 'GPU TEMPERATURE',
                badge: liveNodeData.gpu.badge,
                badgeClass: liveNodeData.gpu.badge === 'LIVE' ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                temp: liveNodeData.gpu.temp,
                rightTop: 'NVML',
                rightBot: liveNodeData.gpu.headroom,
                rightColor: liveNodeData.gpu.badge === 'LIVE' ? 'text-primary' : 'text-on-surface-variant',
              },
              {
                name: 'VRM TEMPERATURE',
                badge: liveNodeData.vrm.badge,
                badgeClass: liveNodeData.vrm.badge === 'LIVE' ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                temp: liveNodeData.vrm.temp,
                rightTop: 'HWiNFO',
                rightBot: liveNodeData.vrm.headroom,
                rightColor: liveNodeData.vrm.badge === 'LIVE' ? 'text-primary' : 'text-on-surface-variant',
              },
              {
                name: 'PCH TEMPERATURE',
                badge: liveNodeData.chipset.badge,
                badgeClass: liveNodeData.chipset.badge === 'LIVE' ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                temp: liveNodeData.chipset.temp,
                rightTop: 'HWiNFO',
                rightBot: liveNodeData.chipset.headroom,
                rightColor: liveNodeData.chipset.badge === 'LIVE' ? 'text-primary' : 'text-on-surface-variant',
              },
            ].map((s) => (
              <div key={s.name} className="bg-surface-container-low rounded-xl p-space-md flex items-center justify-between">
                <div>
                  <div className="flex items-center gap-space-xs">
                    <span className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">{s.name}</span>
                    <span className={`px-space-xs py-space-xs rounded font-badge-caps text-badge-caps ${s.badgeClass}`}>
                      {s.badge}
                    </span>
                  </div>
                  <div className="font-kpi-value text-kpi-value text-on-surface mt-space-xs">{s.temp}</div>
                </div>
                <div className={`text-right font-mono-data text-mono-data ${s.rightColor === 'text-error' ? 'text-error' : 'text-on-surface-variant'}`}>
                  <div>{s.rightTop}</div>
                  <div className={s.rightColor}>{s.rightBot}</div>
                </div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {/* ECC Memory Slot Health */}
      <section ref={eccRef} className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="flex flex-wrap items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary text-[20px]">developer_board</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              ECC Memory Slot Health (DDR4-2133 ECC)
            </h2>
          </div>
          <div className="flex items-center gap-space-sm">
            <span className="font-mono-data text-mono-data text-on-surface-variant">
              {`TOTAL: ${profile.ramTotalGb !== null ? `${profile.ramTotalGb.toFixed(1)} GB` : 'UNAVAILABLE'} · PER-DIMM SPD / ECC UNAVAILABLE`}
            </span>
            <span className="px-space-sm py-space-xs rounded-lg bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              UNAVAILABLE
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-space-sm">
          {['DIMM B0', 'DIMM B1', 'DIMM B2', 'DIMM B3', 'DIMM B4', 'DIMM B5', 'DIMM A0', 'DIMM A1'].map((slot) => ({
            slot,
            cap: 'UNAVAILABLE',
            meta: 'No SMBIOS/SPD probe',
            status: 'ECC UNAVAILABLE',
            populated: false,
          })).map((dimm) => (
            <div
              key={dimm.slot}
              className={`rounded-xl p-space-sm ${
                dimm.populated ? 'bg-surface-container-low' : 'bg-surface-container-lowest opacity-60'
              }`}
            >
              <div className="flex items-center justify-between">
                <span
                  className={`font-badge-caps text-badge-caps ${
                    dimm.populated ? 'text-primary' : 'text-on-surface-variant'
                  }`}
                >
                  {dimm.slot}
                </span>
                <span className={`w-2 h-2 rounded-full ${dimm.populated ? 'bg-primary-container' : 'bg-outline'}`} />
              </div>
              <div
                className={`font-kpi-value text-kpi-value mt-space-xs ${
                  dimm.populated ? 'text-on-surface' : 'text-on-surface-variant'
                }`}
              >
                {dimm.cap}
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant">{dimm.meta}</div>
              <div
                className={`font-mono-data text-mono-data mt-space-xs ${
                  dimm.populated ? 'text-primary' : 'text-on-surface-variant'
                }`}
              >
                {dimm.status}
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
