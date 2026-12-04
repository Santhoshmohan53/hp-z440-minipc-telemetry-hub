import React, { useState } from 'react';
import { formatMetricValue, MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface NetworkOsViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type NicId = 'eth0' | 'wifi' | 'wg0';

const NIC_DATA: Record<
  NicId,
  {
    label: string;
    rx: string;
    tx: string;
    loss: string;
    dns: string;
    linkSpeed: string;
    utilPct: string;
  }
> = {
  eth0: {
    label: 'Intel X550 10GbE',
    rx: '842.6',
    tx: '314.2',
    loss: '0.002%',
    dns: '4.8',
    linkSpeed: '10000Mb/s FULL',
    utilPct: '8.4% UTIL',
  },
  wifi: {
    label: 'Wi-Fi 6E AX210',
    rx: '218.4',
    tx: '94.1',
    loss: '0.018%',
    dns: '12.4',
    linkSpeed: '2400Mb/s WPA3',
    utilPct: '9.1% UTIL',
  },
  wg0: {
    label: 'Tailscale Mesh',
    rx: '146.9',
    tx: '88.5',
    loss: '0.000%',
    dns: '18.2',
    linkSpeed: '1000Mb/s TUN',
    utilPct: '14.7% UTIL',
  },
};

const PORT_EXPOSURE = [
  {
    port: '11434 / TCP',
    portColor: 'text-primary',
    service: 'ollama.exe (LLM Inference)',
    bind: '127.0.0.1:11434',
    rule: 'ALLOW_LOCAL_LOOPBACK',
    exposure: 'LOOPBACK',
    exposureClass: 'bg-surface-container-high text-primary',
    freshness: 'LIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
  },
  {
    port: '8080 / TCP',
    portColor: 'text-primary',
    service: 'node.exe (Telemetry API)',
    bind: '10.0.4.12:8080',
    rule: 'ALLOW_LAN_SUBNET',
    exposure: 'LAN ONLY',
    exposureClass: 'bg-secondary-container text-on-secondary-container',
    freshness: 'LIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
  },
  {
    port: '3389 / TCP',
    portColor: 'text-error',
    service: 'svchost.exe (TermService RDP)',
    bind: '0.0.0.0:3389',
    rule: 'RDP_INBOUND_TCP',
    exposure: 'PUBLIC / ALL',
    exposureClass: 'bg-error-container text-on-error-container',
    freshness: 'LIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
  },
  {
    port: '41641 / UDP',
    portColor: 'text-secondary',
    service: 'tailscaled.exe (Mesh VPN)',
    bind: '0.0.0.0:41641',
    rule: 'TAILSCALE_UDP_41641',
    exposure: 'ENCRYPTED',
    exposureClass: 'bg-secondary-container text-on-secondary-container',
    freshness: 'CALCULATED',
    freshnessClass: 'bg-secondary-container text-on-secondary-container',
  },
  {
    port: '5353 / UDP',
    portColor: 'text-on-surface-variant',
    service: 'dnscache (mDNS Responder)',
    bind: '0.0.0.0:5353',
    rule: 'MDNS_LOCAL_LINK',
    exposure: 'LINK-LOCAL',
    exposureClass: 'bg-surface-container-high text-on-surface-variant',
    freshness: 'UNAVAILABLE',
    freshnessClass: 'bg-surface-container-highest text-on-surface-variant',
  },
];

export const NetworkOsView: React.FC<NetworkOsViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
  timeWindow,
  isLiveStream,
}) => {
  const [selectedNicKey, setSelectedNicKey] = useState<string>('');
  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const liveNics = Object.entries(profile.networkInterfaces ?? {});
  const activeNicEntry = liveNics.find(([k]) => k === selectedNicKey) ?? liveNics[0];
  const primaryNic = activeNicEntry?.[1];
  const nicErrors =
    primaryNic?.rx_errors !== undefined || primaryNic?.tx_errors !== undefined
      ? (primaryNic.rx_errors ?? 0) + (primaryNic.tx_errors ?? 0)
      : undefined;
  const nic = primaryNic
    ? {
        label: primaryNic.name,
        rx: formatMetricValue(primaryNic.down_mbps, '', 2),
        tx: formatMetricValue(primaryNic.up_mbps, '', 2),
        loss: nicErrors !== undefined ? String(nicErrors) : 'UNAVAIL',
        dns: 'UNAVAIL',
        linkSpeed: primaryNic.link_speed_mbps ? `${primaryNic.link_speed_mbps} Mbps` : 'UNAVAIL',
        utilPct: liveConnected ? 'LIVE' : 'OFFLINE',
      }
    : {
        label: 'UNAVAILABLE',
        rx: formatMetricValue(profile.netRxMbps, '', 2),
        tx: formatMetricValue(profile.netTxMbps, '', 2),
        loss: 'UNAVAIL',
        dns: 'UNAVAIL',
        linkSpeed: 'UNAVAIL',
        utilPct: 'OFFLINE',
      };
  const rxVal = nic.rx;
  const liveServices = Object.entries(profile.services ?? {}).map(([name, info]) => ({
    name,
    port: info.port,
    pid: info.pid,
    http_status: info.http_status,
    status: info.online ? 'UP' : 'DOWN',
  }));

  return (
    <div className="flex flex-col w-full gap-gutter pb-space-xl">
      {/* Top Telemetry Strip */}
      <div className="flex flex-wrap items-center justify-between gap-space-md pt-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded-lg bg-surface-container-high text-primary">
            SEC-08 // NET &amp; OS
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} • NIC:{' '}
            {machine === 'z440' ? 'INTEL X550-T2 10GbE' : 'REALTEK 2.5GbE + AX210'}
          </span>
        </div>
        <div className="flex items-center gap-space-sm">
          <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant mr-space-xs">
            TELEMETRY FRESHNESS:
          </span>
          <span className="inline-flex items-center gap-1.5 px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
            <span
              className={`w-1.5 h-1.5 rounded-full bg-on-primary-container ${isLiveStream ? 'animate-pulse' : ''}`}
            />
            LIVE
          </span>
          <span className="inline-flex items-center gap-1.5 px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
            CALCULATED
          </span>
          <span className="inline-flex items-center gap-1.5 px-space-sm py-space-xs rounded-full bg-surface-container-highest text-on-surface-variant font-badge-caps text-badge-caps uppercase">
            UNAVAILABLE
          </span>
        </div>
      </div>

      {/* Row 1: 4 Hero KPI Cards */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="relative bg-surface-container rounded-xl overflow-hidden shadow-md p-space-lg flex flex-col justify-between">
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              NIC THROUGHPUT (RX / TX)
            </span>
            <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              LIVE
            </span>
          </div>
          <div className="flex items-baseline gap-space-sm my-space-xs">
            <span className="font-kpi-value-hero text-kpi-value-hero text-primary tabular-nums">{rxVal}</span>
            <span className="font-mono-data text-mono-data text-on-surface-variant">/</span>
            <span className="font-kpi-value text-kpi-value text-secondary tabular-nums">{nic.tx}</span>
            <span className="font-mono-data text-mono-data text-on-surface-variant">Mbps</span>
          </div>
          <div className="flex items-center justify-between text-on-surface-variant font-mono-data text-mono-data mt-space-xs">
            <span>LINK: {nic.linkSpeed}</span>
            <span className="text-primary">{nic.utilPct}</span>
          </div>
        </div>

        <div className="relative bg-surface-container rounded-xl overflow-hidden shadow-md p-space-lg flex flex-col justify-between">
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              PACKET LOSS &amp; CRC
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              {nicErrors !== undefined ? 'LIVE' : 'UNAVAILABLE'}
            </span>
          </div>
          <div className="flex items-baseline gap-space-sm my-space-xs">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">
              {nic.loss}
            </span>
            <span className="font-mono-data text-mono-data text-on-surface-variant">NIC ERRORS</span>
          </div>
          <div className="flex items-center justify-between text-on-surface-variant font-mono-data text-mono-data mt-space-xs">
            <span>ERRORS: {nicErrors ?? 'UNAVAIL'}</span>
            <span>DROP PROBE: UNAVAIL</span>
          </div>
        </div>

        <div className="relative bg-surface-container rounded-xl overflow-hidden shadow-md p-space-lg flex flex-col justify-between">
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              DNS RESOLVER LATENCY
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              UNAVAILABLE
            </span>
          </div>
          <div className="flex items-baseline gap-space-sm my-space-xs">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">
              UNAVAIL
            </span>
            <span className="font-mono-data text-mono-data text-on-surface-variant">No DNS probe</span>
          </div>
          <div className="flex items-center justify-between text-on-surface-variant font-mono-data text-mono-data mt-space-xs">
            <span>NOT IMPLEMENTED</span>
            <span>—</span>
          </div>
        </div>

        <div className="relative bg-surface-container rounded-xl overflow-hidden shadow-md p-space-lg flex flex-col justify-between">
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              ACTIVE TCP / UDP SOCKETS
            </span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              UNAVAILABLE
            </span>
          </div>
          <div className="flex items-baseline gap-space-sm my-space-xs">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface-variant tabular-nums">UNAVAIL</span>
            <span className="font-mono-data text-mono-data text-on-surface-variant">No socket table</span>
          </div>
          <div className="flex items-center justify-between text-on-surface-variant font-mono-data text-mono-data mt-space-xs">
            <span>ESTAB: —</span>
            <span>TIME_WAIT: —</span>
            <span>UDP: —</span>
          </div>
        </div>
      </div>

      {/* Row 2: Network Throughput (8 cols) + Windows OS Kernel (4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <div className="xl:col-span-8 relative bg-surface-container rounded-xl overflow-hidden shadow-md p-space-lg flex flex-col gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[20px]">lan</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                INTERFACE THROUGHPUT &amp; PACKET TELEMETRY
              </h2>
              <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                LIVE
              </span>
            </div>
            <div className="flex items-center bg-surface-container-lowest rounded-lg p-space-xs gap-space-xs">
              {liveNics.length === 0 ? (
                <span className="px-space-sm py-space-xs font-mono-data text-mono-data text-on-surface-variant">
                  NO NICS REPORTED
                </span>
              ) : (
                liveNics.map(([key, item]) => {
                  const active = activeNicEntry?.[0] === key;
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setSelectedNicKey(key)}
                      className={`px-space-sm py-space-xs rounded font-button-label text-button-label transition-all cursor-pointer ${
                        active
                          ? 'bg-primary-container text-on-primary-container'
                          : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                      }`}
                    >
                      {item.name}
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-lg p-space-md flex flex-col gap-space-sm">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-space-md">
                <span className="flex items-center gap-1.5 font-mono-data text-mono-data text-primary">
                  <span className="w-2.5 h-1 rounded-full bg-primary-container" />
                  RX: {rxVal} Mbps
                </span>
                <span className="flex items-center gap-1.5 font-mono-data text-mono-data text-secondary">
                  <span className="w-2.5 h-1 rounded-full bg-secondary" />
                  TX: {nic.tx} Mbps
                </span>
              </div>
              <span className="font-mono-data text-mono-data text-on-surface-variant">
                WINDOW: {timeWindow.toUpperCase()} ROLLING (1s CADENCE)
              </span>
            </div>
            <div className="w-full h-44 relative">
              <svg className="w-full h-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 600 140">
                <defs>
                  <linearGradient id="rxGradNet" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="currentColor" stopOpacity="0.0" />
                  </linearGradient>
                </defs>
                <line stroke="#232a3a" strokeDasharray="4 4" strokeWidth="1" x1="0" x2="600" y1="35" y2="35" />
                <line stroke="#232a3a" strokeDasharray="4 4" strokeWidth="1" x1="0" x2="600" y1="70" y2="70" />
                <line stroke="#232a3a" strokeDasharray="4 4" strokeWidth="1" x1="0" x2="600" y1="105" y2="105" />
                <path
                  className="text-primary-container"
                  d="M0,95 L40,82 L80,88 L120,64 L160,72 L200,48 L240,56 L280,38 L320,44 L360,28 L400,42 L440,32 L480,24 L520,36 L560,22 L600,28 L600,140 L0,140 Z"
                  fill="url(#rxGradNet)"
                />
                <path
                  className="text-primary-container"
                  d="M0,95 L40,82 L80,88 L120,64 L160,72 L200,48 L240,56 L280,38 L320,44 L360,28 L400,42 L440,32 L480,24 L520,36 L560,22 L600,28"
                  fill="none"
                  stroke="currentColor"
                  strokeLinejoin="round"
                  strokeWidth="2.5"
                />
                <path
                  className="text-secondary"
                  d="M0,118 L40,112 L80,115 L120,104 L160,108 L200,96 L240,102 L280,92 L320,98 L360,86 L400,94 L440,88 L480,84 L520,92 L560,82 L600,86"
                  fill="none"
                  stroke="currentColor"
                  strokeLinejoin="round"
                  strokeWidth="2"
                />
              </svg>
            </div>
          </div>

          {/* Sub-Grid: TCP/UDP States & DNS Health */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
            <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-sm">
              <div className="flex items-center justify-between">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  TCP / UDP CONNECTION STATES
                </span>
                <span className="font-mono-data text-mono-data text-on-surface-variant">UNAVAILABLE</span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-surface-container-lowest overflow-hidden" />
              <div className="grid grid-cols-2 gap-space-xs font-mono-data text-mono-data pt-space-xs">
                <div className="flex items-center justify-between bg-surface-container-lowest px-space-sm py-space-xs rounded">
                  <span className="text-on-surface-variant">ESTABLISHED</span>
                  <span>UNAVAIL</span>
                </div>
                <div className="flex items-center justify-between bg-surface-container-lowest px-space-sm py-space-xs rounded">
                  <span className="text-on-surface-variant">LISTEN</span>
                  <span>UNAVAIL</span>
                </div>
                <div className="flex items-center justify-between bg-surface-container-lowest px-space-sm py-space-xs rounded">
                  <span className="text-on-surface-variant">TIME_WAIT</span>
                  <span>UNAVAIL</span>
                </div>
                <div className="flex items-center justify-between bg-surface-container-lowest px-space-sm py-space-xs rounded">
                  <span className="text-on-surface-variant">UDP_BOUND</span>
                  <span>UNAVAIL</span>
                </div>
              </div>
            </div>

            <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-sm">
              <div className="flex items-center justify-between">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  DNS RESOLVER &amp; QUERY HEALTH
                </span>
                <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                  UNAVAILABLE
                </span>
              </div>
              <div className="flex flex-col gap-space-xs font-mono-data text-mono-data">
                <div className="flex items-center justify-between bg-surface-container-lowest px-space-sm py-space-xs rounded">
                  <span className="text-on-surface-variant">DNS Probe</span>
                  <span className="text-on-surface-variant">NOT IMPLEMENTED</span>
                </div>
                <div className="flex items-center justify-between bg-surface-container-lowest px-space-sm py-space-xs rounded">
                  <span className="text-on-surface-variant">NXDOMAIN / SERVFAIL</span>
                  <span className="text-on-surface-variant">UNAVAILABLE</span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Right Panel: Windows OS & Kernel */}
        <div className="xl:col-span-4 relative bg-surface-container rounded-xl overflow-hidden shadow-md p-space-lg flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-secondary text-[20px]">terminal</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                {machine === 'z440' ? 'WINDOWS OS & KERNEL' : 'OS & KERNEL (UNAVAILABLE)'}
              </h2>
            </div>
            <span className="px-space-xs py-0.5 rounded bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
              {machine === 'z440' ? 'LIVE' : 'UNAVAILABLE'}
            </span>
          </div>

          <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
            <div className="flex items-center justify-between">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                OS BUILD &amp; KERNEL
              </span>
              <span className="font-mono-data text-mono-data text-primary">
                {machine === 'z440' ? 'Windows 11 Pro' : 'UNAVAILABLE'}
              </span>
            </div>
            <div className="font-body-base text-body-base text-on-surface font-semibold">
              {machine === 'z440' ? 'Windows 11 Pro' : 'UNAVAILABLE (UNVERIFIED OS)'}
            </div>
            <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant pt-space-xs">
              <span>UPTIME: {profile.uptime}</span>
              <span>CSRSS/SMSS: OK</span>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-space-sm">
            <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                OPEN HANDLES
              </span>
              <span className="font-kpi-value text-kpi-value text-on-surface-variant tabular-nums">UNAVAIL</span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">No kernel handle probe</span>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-md flex flex-col gap-space-xs">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                KERNEL THREADS
              </span>
              <span className="font-kpi-value text-kpi-value text-on-surface-variant tabular-nums">UNAVAIL</span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">
                TOP PROCS: {(profile.processes ?? []).length}
              </span>
            </div>
          </div>

          <div className="bg-surface-container-low rounded-lg p-space-md flex items-center gap-space-md">
            <div className="relative w-20 h-20 flex-shrink-0 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 80 80">
                <circle cx="40" cy="40" fill="none" r="32" stroke="#070e1d" strokeWidth="8" />
              </svg>
              <span className="absolute font-mono-data text-mono-data text-on-surface-variant tabular-nums">UNAVAIL</span>
            </div>
            <div className="flex flex-col gap-space-xs min-w-0 flex-1">
              <div className="flex items-center justify-between">
                <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  PAGEFILE.SYS
                </span>
                <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                  UNAVAILABLE
                </span>
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant">No pagefile probe</div>
              <div className="font-mono-data text-mono-data text-on-surface-variant truncate">
                RAM: {profile.ramUsedGb !== null ? `${profile.ramUsedGb.toFixed(1)}` : '—'} / {profile.ramTotalGb !== null ? `${profile.ramTotalGb.toFixed(1)} GB` : '—'}
              </div>
            </div>
          </div>

          <div className="bg-surface-container-lowest rounded-lg p-space-sm flex items-center justify-between">
            <span className="font-mono-data text-mono-data text-on-surface-variant">RDMA / RoCEv2 TELEMETRY</span>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-highest text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              UNAVAILABLE
            </span>
          </div>
        </div>
      </div>

      {/* Row 3: Firewall & Port Exposure Summary */}
      <div className="relative bg-surface-container rounded-xl overflow-hidden shadow-md p-space-lg flex flex-col gap-space-md">
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
        <div className="flex flex-wrap items-center justify-between gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary text-[20px]">shield</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              FIREWALL &amp; PORT EXPOSURE SUMMARY
            </h2>
            <span className="px-space-xs py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
              {liveConnected && liveServices.length > 0 ? 'MONITORED SERVICES' : 'UNAVAILABLE'}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-space-sm">
            <span className="px-space-sm py-space-xs rounded-lg bg-surface-container-low font-mono-data text-mono-data text-on-surface-variant">
              FIREWALL POLICY PROBE: NOT IMPLEMENTED
            </span>
          </div>
        </div>

        <div className="w-full overflow-x-auto max-h-72 rounded-lg bg-surface-container-lowest">
          <table className="w-full text-left border-collapse">
            <thead className="bg-surface-container-high sticky top-0 z-10">
              <tr>
                <th className="px-space-md py-space-sm font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  PORT
                </th>
                <th className="px-space-md py-space-sm font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  SERVICE / PROCESS
                </th>
                <th className="px-space-md py-space-sm font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  PID
                </th>
                <th className="px-space-md py-space-sm font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  HTTP / STATUS
                </th>
                <th className="px-space-md py-space-sm font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                  FRESHNESS
                </th>
              </tr>
            </thead>
            <tbody className="font-mono-data text-mono-data">
              {liveServices.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-space-md py-space-md text-center text-on-surface-variant">
                    UNAVAILABLE — No service endpoint telemetry reported.
                  </td>
                </tr>
              ) : (
                liveServices.map((svc) => (
                  <tr key={svc.name} className="hover:bg-surface-container-low transition-colors">
                    <td className="px-space-md py-space-sm text-primary">:{svc.port}</td>
                    <td className="px-space-md py-space-sm text-on-surface">{svc.name}</td>
                    <td className="px-space-md py-space-sm text-on-surface-variant">{svc.pid ?? '—'}</td>
                    <td className="px-space-md py-space-sm text-on-surface">
                      {svc.status} {svc.http_status ? `(HTTP ${svc.http_status})` : ''}
                    </td>
                    <td className="px-space-md py-space-sm">
                      <span className="px-space-xs py-0.5 rounded font-badge-caps text-badge-caps bg-primary-container text-on-primary-container">
                        {liveConnected ? 'LIVE' : 'STALE'}
                      </span>
                    </td>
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
