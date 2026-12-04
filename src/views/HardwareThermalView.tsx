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
type CurveMode = 'silent' | 'balanced' | 'perf';

const CURVES: Record<CurveMode, { path: string; label: string; rpmBoost: number }> = {
  silent: { path: 'M 10 105 L 140 98 L 240 80 L 320 55 L 390 32', label: 'PROFILE: SILENT (20%–65%)', rpmBoost: -220 },
  balanced: { path: 'M 10 95 L 120 85 L 220 58 L 310 28 L 390 15', label: 'PROFILE: BALANCED (35%–85%)', rpmBoost: 0 },
  perf: { path: 'M 10 75 L 100 58 L 200 32 L 300 16 L 390 8', label: 'PROFILE: PERFORMANCE (50%–100%)', rpmBoost: 380 },
};

export const HardwareThermalView: React.FC<HardwareThermalViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
}) => {
  const [selectedNode, setSelectedNode] = useState<NodeKey>('cpu');
  const [overlayOn, setOverlayOn] = useState(true);
  const [curveMode, setCurveMode] = useState<CurveMode>('balanced');
  const [imgError, setImgError] = useState(false);

  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const liveNodeData: Record<
    NodeKey,
    { title: string; badge: string; desc: string; temp: string; power: string; headroom: string }
  > = {
    cpu: {
      title: `CPU PACKAGE (${profile.cpuModel.toUpperCase()})`,
      badge: liveConnected && profile.cpuTemp !== null ? 'LIVE' : 'UNAVAILABLE',
      desc: `${profile.cpuTopology} · ${profile.cpuTdp ?? '—'}W TDP · HWiNFO: ${profile.sensorSources?.hwinfo_available ? 'ACTIVE' : 'UNAVAILABLE'}`,
      temp: formatMetricValue(profile.cpuTemp, '°C', 1),
      power: formatMetricValue(profile.cpuPower, 'W', 1),
      headroom: profile.cpuTemp !== null ? `+${(84 - profile.cpuTemp).toFixed(1)} °C` : 'UNAVAILABLE',
    },
    vrm: {
      title: 'VRM MOSFET BANK',
      badge: 'UNSUPPORTED',
      desc: 'Motherboard VRM thermal probe not exposed by Windows / standard collector.',
      temp: 'UNAVAILABLE',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
    },
    gpu: {
      title: `${profile.gpuModel.toUpperCase()}`,
      badge: liveConnected && profile.gpuTemp !== null ? 'LIVE' : 'UNAVAILABLE',
      desc: `NVML Sensor · VRAM ${profile.gpuVramUsed ?? '—'}/${profile.gpuVramTotal ?? '—'} GB`,
      temp: formatMetricValue(profile.gpuTemp, '°C', 1),
      power: formatMetricValue(profile.gpuPower, 'W', 1),
      headroom: profile.gpuTemp !== null ? `+${(88 - profile.gpuTemp).toFixed(1)} °C` : 'UNAVAILABLE',
    },
    ecc: {
      title: `SYSTEM RAM (${profile.ramSpec})`,
      badge: 'UNSUPPORTED',
      desc: `${profile.ramTotalGb ?? '—'} GB installed. DIMM temperature sensors not supported.`,
      temp: 'UNAVAILABLE',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
    },
    chipset: {
      title: 'INTEL C612 PCH CHIPSET',
      badge: 'UNSUPPORTED',
      desc: 'Chipset thermal sensor not exposed by Windows / standard collector.',
      temp: 'UNAVAILABLE',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
    },
    psu: {
      title: 'HP 700W 80+ GOLD PSU',
      badge: 'UNSUPPORTED',
      desc: 'PSU PMBus wattage/temp telemetry not connected.',
      temp: 'UNAVAILABLE',
      power: 'UNAVAILABLE',
      headroom: 'UNAVAILABLE',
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
  const curve = CURVES[curveMode];
  const jitter = 0;
  const psuWattage = 0;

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
              UNAVAILABLE
            </span>
          </div>

          <div className="bg-surface-container-low rounded-xl p-space-md flex items-center justify-between gap-space-md">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg className="w-24 h-24 -rotate-90" viewBox="0 0 100 100">
                <circle className="text-surface-container-highest" cx="50" cy="50" fill="none" r="40" stroke="currentColor" strokeWidth="10" />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-kpi-value text-kpi-value text-on-surface-variant">UNAVAIL</span>
                <span className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">LOAD</span>
              </div>
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">HP 700W 80+ GOLD PSU</div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant mt-space-xs">
                UNAVAILABLE
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                No PMBus / wattage probe
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-space-sm">
            {[
              { label: '+12V RAIL', badge: 'UNAVAIL', badgeClass: 'bg-surface-container-high text-on-surface-variant', val: 'UNAVAILABLE', sub: 'No voltage probe' },
              { label: '+5.0V RAIL', badge: 'UNAVAIL', badgeClass: 'bg-surface-container-high text-on-surface-variant', val: 'UNAVAILABLE', sub: 'No voltage probe' },
              { label: '+3.3V RAIL', badge: 'UNAVAIL', badgeClass: 'bg-surface-container-high text-on-surface-variant', val: 'UNAVAILABLE', sub: 'No voltage probe' },
              { label: 'CPU VCORE', badge: 'UNAVAIL', badgeClass: 'bg-surface-container-high text-on-surface-variant', val: 'UNAVAILABLE', sub: 'No SVID probe' },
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
                Chassis Airflow &amp; Fan Curves (Simulated Preview)
              </h2>
            </div>
            <div className="flex items-center gap-space-xs">
              <span className="px-space-xs py-space-xs rounded bg-tertiary-container/30 text-tertiary font-badge-caps text-badge-caps uppercase">
                SIMULATED · NO LIVE TACHOMETER
              </span>
              <div className="flex items-center gap-space-xs bg-surface-container-low rounded-lg p-space-xs">
              {(['silent', 'balanced', 'perf'] as CurveMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setCurveMode(mode)}
                  className={`px-space-sm py-space-xs rounded font-badge-caps text-badge-caps uppercase cursor-pointer transition-colors ${
                    curveMode === mode
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:text-on-surface'
                  }`}
                >
                  {mode}
                </button>
              ))}
              </div>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-xl p-space-md">
            <div className="flex items-center justify-between mb-space-xs">
              <span className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">
                PWM DUTY (%) VS. PACKAGE TEMP (°C)
              </span>
              <span className="font-mono-data text-mono-data text-primary">{curve.label}</span>
            </div>
            <svg className="w-full h-36" preserveAspectRatio="none" viewBox="0 0 400 120">
              <line className="text-surface-container-high" stroke="currentColor" strokeDasharray="4 4" x1="0" x2="400" y1="30" y2="30" />
              <line className="text-surface-container-high" stroke="currentColor" strokeDasharray="4 4" x1="0" x2="400" y1="60" y2="60" />
              <line className="text-surface-container-high" stroke="currentColor" strokeDasharray="4 4" x1="0" x2="400" y1="90" y2="90" />
              <path
                className="text-primary-container transition-all duration-300"
                d={curve.path}
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeWidth="3"
              />
              <circle className="text-primary" cx="220" cy={curveMode === 'silent' ? 76 : curveMode === 'perf' ? 30 : 58} fill="currentColor" r="5" />
            </svg>
            <div className="flex justify-between font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
              <span>30°C</span>
              <span>45°C</span>
              <span>60°C (NOW)</span>
              <span>75°C</span>
              <span>90°C</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-space-sm">
            {[
              { label: 'FRONT INTAKE', rpm: 1180 + curve.rpmBoost },
              { label: 'CPU COOLER', rpm: 1640 + curve.rpmBoost },
              { label: 'REAR EXHAUST', rpm: 1320 + curve.rpmBoost },
              { label: 'GPU BLOWER', rpm: 2140 + curve.rpmBoost },
            ].map((fan) => (
              <div key={fan.label} className="bg-surface-container-low rounded-xl p-space-sm">
                <div className="font-kpi-label text-kpi-label text-on-surface-variant uppercase">{fan.label}</div>
                <div className="font-kpi-value text-kpi-value text-on-surface mt-space-xs">
                  {(fan.rpm + jitter * 10).toLocaleString()}
                </div>
                <div className="font-mono-data text-mono-data text-tertiary">RPM · SIMULATED PREVIEW</div>
              </div>
            ))}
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
                name: 'CPU PACKAGE',
                badge: liveNodeData.cpu.badge,
                badgeClass: liveNodeData.cpu.badge === 'LIVE' ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                temp: liveNodeData.cpu.temp,
                rightTop: 'MAX 84°C',
                rightBot: liveNodeData.cpu.headroom,
                rightColor: liveNodeData.cpu.badge === 'LIVE' ? 'text-primary' : 'text-on-surface-variant',
              },
              {
                name: 'GPU QUADRO P400 (2GB)',
                badge: liveNodeData.gpu.badge,
                badgeClass: liveNodeData.gpu.badge === 'LIVE' ? 'bg-secondary-container text-on-secondary-container' : 'bg-surface-container-high text-on-surface-variant',
                temp: liveNodeData.gpu.temp,
                rightTop: 'MAX 88°C',
                rightBot: liveNodeData.gpu.headroom,
                rightColor: liveNodeData.gpu.badge === 'LIVE' ? 'text-primary' : 'text-on-surface-variant',
              },
              { name: 'VRM MOSFETS', badge: 'UNAVAILABLE', badgeClass: 'bg-surface-container-high text-on-surface-variant', temp: 'UNAVAILABLE', rightTop: 'MAX 105°C', rightBot: 'NO SENSOR', rightColor: 'text-on-surface-variant' },
              { name: 'INTEL C612 PCH', badge: 'UNAVAILABLE', badgeClass: 'bg-surface-container-high text-on-surface-variant', temp: 'UNAVAILABLE', rightTop: 'MAX 95°C', rightBot: 'NO SENSOR', rightColor: 'text-on-surface-variant' },
              { name: 'CHASSIS AMBIENT', badge: 'UNAVAILABLE', badgeClass: 'bg-surface-container-high text-on-surface-variant', temp: 'UNAVAILABLE', rightTop: 'INTAKE', rightBot: 'NO SENSOR', rightColor: 'text-on-surface-variant' },
              { name: 'ECC / DIMM TEMP', badge: 'UNAVAILABLE', badgeClass: 'bg-surface-container-high text-on-surface-variant', temp: 'UNAVAILABLE', rightTop: 'DIMM SPD', rightBot: 'NO SENSOR', rightColor: 'text-on-surface-variant' },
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
