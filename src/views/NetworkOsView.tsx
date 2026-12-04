import React from 'react';
import { MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface NetworkOsViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

export const NetworkOsView: React.FC<NetworkOsViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
}) => {
  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const nics = Object.entries(profile.networkInterfaces ?? {});
  const osInfo = profile.osInfo;
  const tcp = profile.tcpSummary;
  const fw = profile.firewall ?? {};
  const fwEntries = Object.entries(fw);

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
        <span>
          NETWORK &amp; OS // Win32 IP Helper (GetIfTable2) + GetPerformanceInfo + WMI OS ({profile.sampledAtIso || 'No sample'})
        </span>
        <span className="px-2 py-0.5 rounded bg-surface-container-high font-badge-caps text-[9px] uppercase">
          {liveConnected ? 'LIVE' : 'STALE / OFFLINE'}
        </span>
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-5 gap-gutter">
        {[
          {
            label: 'RECEIVE THROUGHPUT',
            val: liveConnected && profile.netRxMbps != null ? `${profile.netRxMbps.toFixed(3)} Mbps` : 'UNSUPPORTED',
          },
          {
            label: 'TRANSMIT THROUGHPUT',
            val: liveConnected && profile.netTxMbps != null ? `${profile.netTxMbps.toFixed(3)} Mbps` : 'UNSUPPORTED',
          },
          {
            label: 'TCP ESTABLISHED',
            val: liveConnected && tcp?.established != null ? String(tcp.established) : 'UNSUPPORTED',
          },
          {
            label: 'TCP LISTENING',
            val: liveConnected && tcp?.listening != null ? String(tcp.listening) : 'UNSUPPORTED',
          },
          {
            label: 'DNS PROBE LATENCY',
            val: liveConnected && profile.dnsProbeMs != null ? `${profile.dnsProbeMs} ms` : 'UNSUPPORTED',
          },
          {
            label: 'PAGEFILE USED',
            val:
              liveConnected && profile.pagefileUsedMb != null && profile.pagefileTotalMb != null
                ? `${profile.pagefileUsedMb} / ${profile.pagefileTotalMb} MB (${profile.pagefilePct ?? 0}%)`
                : 'UNSUPPORTED',
          },
          {
            label: 'COMMITTED MEMORY',
            val:
              liveConnected && profile.committedMb != null && profile.commitLimitMb != null
                ? `${(profile.committedMb / 1024).toFixed(1)} / ${(profile.commitLimitMb / 1024).toFixed(1)} GB`
                : 'UNSUPPORTED',
          },
          {
            label: 'SYSTEM HANDLES',
            val: liveConnected && profile.handleCount != null ? profile.handleCount.toLocaleString() : 'UNSUPPORTED',
          },
          {
            label: 'CONTEXT SWITCHES / SEC',
            val: liveConnected && profile.cpuContextSwitchesSec != null ? profile.cpuContextSwitchesSec.toLocaleString() : 'UNSUPPORTED',
          },
          {
            label: 'PROCESS COUNT',
            val: liveConnected && profile.processCount != null ? String(profile.processCount) : 'UNSUPPORTED',
          },
        ].map((k) => (
          <div key={k.label} className="bg-surface-container rounded-xl p-space-md flex flex-col gap-1">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">{k.label}</span>
            <span className="font-mono-data text-mono-data text-on-surface truncate">{k.val}</span>
          </div>
        ))}
      </div>

      {/* Network Adapter Inventory */}
      <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="flex items-center justify-between">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
            NETWORK ADAPTER INVENTORY ({nics.length})
          </h2>
          <span className="font-badge-caps text-badge-caps px-2 py-0.5 rounded bg-primary-container/20 text-primary">
            {nics.length > 0 ? 'LIVE · GetIfTable2' : 'UNSUPPORTED'}
          </span>
        </div>

        {nics.length === 0 ? (
          <div className="font-mono-data text-mono-data text-on-surface-variant">
            No active network adapters reported by collector.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
            {nics.map(([key, nic]) => (
              <div key={key} className="bg-surface-container-low rounded-xl p-space-md flex flex-col gap-2 font-mono-data text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-primary font-bold truncate">{nic.name}</span>
                  <span className="px-2 py-0.5 rounded bg-surface-container-high text-on-surface-variant uppercase">
                    {nic.interface_type} · {nic.quality ?? 'LIVE'}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-on-surface-variant">
                  <div>MAC: <span className="text-on-surface">{nic.mac_address || 'UNSUPPORTED'}</span></div>
                  <div>INTERFACE LINK SPEED: <span className="text-on-surface">{nic.link_speed_mbps != null ? `${nic.link_speed_mbps} Mbps` : 'UNSUPPORTED'}</span></div>
                  <div>RECEIVE THROUGHPUT: <span className="text-primary">{nic.down_mbps != null ? `${nic.down_mbps.toFixed(3)} Mbps` : 'WARMUP'}</span></div>
                  <div>TRANSMIT THROUGHPUT: <span className="text-secondary">{nic.up_mbps != null ? `${nic.up_mbps.toFixed(3)} Mbps` : 'WARMUP'}</span></div>
                  <div>ERRORS (RX/TX): <span className="text-on-surface">{nic.rx_errors ?? 0} / {nic.tx_errors ?? 0}</span></div>
                  <div>COUNTER RESET: <span className={nic.counter_reset ? 'text-error' : 'text-on-surface'}>{nic.counter_reset ? 'DETECTED' : 'NO'}</span></div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Windows Build & Firewall Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-gutter">
        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-sm font-mono-data text-[11px]">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface mb-1">
            WINDOWS BUILD &amp; SYSTEM UPTIME
          </h2>
          <div className="flex justify-between bg-surface-container-low rounded px-3 py-2">
            <span className="text-on-surface-variant">OS EDITION</span>
            <span className="text-on-surface">{osInfo?.caption || profile.osLabel}</span>
          </div>
          <div className="flex justify-between bg-surface-container-low rounded px-3 py-2">
            <span className="text-on-surface-variant">WINDOWS BUILD</span>
            <span className="text-primary">{osInfo?.version ? `${osInfo.version} (Build ${osInfo.build_number ?? '—'})` : 'UNSUPPORTED'}</span>
          </div>
          <div className="flex justify-between bg-surface-container-low rounded px-3 py-2">
            <span className="text-on-surface-variant">SYSTEM UPTIME</span>
            <span className="text-on-surface">{profile.uptime}</span>
          </div>
          <div className="flex justify-between bg-surface-container-low rounded px-3 py-2">
            <span className="text-on-surface-variant">LAST BOOT TIME</span>
            <span className="text-on-surface-variant">{osInfo?.boot_time || 'UNSUPPORTED'}</span>
          </div>
        </div>

        <div className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-sm font-mono-data text-[11px]">
          <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface mb-1">
            FIREWALL STATUS
          </h2>
          {fwEntries.length === 0 ? (
            <div className="text-on-surface-variant">UNSUPPORTED — Firewall profile status not reported.</div>
          ) : (
            fwEntries.map(([profName, enabled]) => (
              <div key={profName} className="flex justify-between bg-surface-container-low rounded px-3 py-2">
                <span className="text-on-surface-variant">{profName.toUpperCase()} PROFILE</span>
                <span className={enabled ? 'text-primary font-bold' : 'text-error font-bold'}>
                  {enabled ? 'ENABLED' : 'DISABLED'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
