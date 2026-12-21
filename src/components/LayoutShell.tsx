import React, { useState } from 'react';
import { NAV_ITEMS } from '../data/telemetryData';
import { MachineConnectivityState, MachineId, MachineProfile, NavSectionId, TimeWindow } from '../types/telemetry';
import { SystemPulseWidget } from './SystemPulseWidget';

interface LayoutShellProps {
  activeNav: NavSectionId;
  onNavigate: (id: NavSectionId) => void;
  machine: MachineId;
  profile: MachineProfile;
  connectivity?: MachineConnectivityState | null;
  onMachineChange: (machine: MachineId) => void;
  timeWindow: TimeWindow;
  onTimeWindowChange: (win: TimeWindow) => void;
  isDemoPlayback: boolean;
  onToggleDemoPlayback: () => void;
  liveConnected?: boolean;
  healthScore?: number | null;
  activeCriticalCount: number;
  activeWarningCount?: number;
  children: React.ReactNode;
}

const TIME_WINDOWS: TimeWindow[] = ['15m', '1h', '6h', '24h', '7d'];

export const LayoutShell: React.FC<LayoutShellProps> = ({
  activeNav,
  onNavigate,
  machine,
  profile,
  connectivity = null,
  onMachineChange,
  timeWindow,
  onTimeWindowChange,
  isDemoPlayback,
  liveConnected = false,
  healthScore = null,
  activeCriticalCount,
  activeWarningCount = 0,
  children,
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  // Use the single authoritative backend composite health score without client-side subtraction.
  const dynamicHealth =
    !liveConnected
      ? null
      : (typeof healthScore === 'number' ? healthScore : profile.healthScore);

  return (
    <div className="min-h-screen bg-surface font-body-base text-body-base text-on-surface">
      {/* Mobile Drawer Backdrop */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed left-0 top-0 h-full w-64 bg-surface-container-low z-50 flex flex-col pt-space-lg pb-space-xl shadow-[0_1px_8px_rgba(0,0,0,0.24)] transition-transform duration-200 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        }`}
      >
        <div className="px-space-xl mb-space-lg flex items-center justify-between gap-space-sm">
          <button
            type="button"
            onClick={() => {
              onNavigate('master-command-centre');
              setMobileMenuOpen(false);
            }}
            className="flex items-center gap-space-sm text-left cursor-pointer"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-primary-container shrink-0" />
            <span className="font-topbar-brand text-topbar-brand uppercase text-primary tracking-wider whitespace-nowrap">
              NOC // {machine === 'z440' ? 'Z440' : 'HUB'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setMobileMenuOpen(false)}
            className="lg:hidden text-on-surface-variant hover:text-on-surface p-1 rounded"
            aria-label="Close navigation menu"
          >
            <span className="material-symbols-outlined text-[20px]">close</span>
          </button>
        </div>

        <div className="px-space-xl mb-space-sm">
          <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
            Command &amp; Diagnostics
          </span>
        </div>

        <nav className="flex-1 px-space-md space-y-space-xs overflow-y-auto">
          {NAV_ITEMS.map((item) => {
            const isActive = activeNav === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={isActive ? 'page' : undefined}
                onClick={() => {
                  onNavigate(item.id);
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center px-space-md py-space-sm transition-all rounded-lg text-left cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-primary-container text-on-primary-container font-bold'
                    : 'font-button-label text-button-label text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                }`}
              >
                <span className="material-symbols-outlined text-[18px] mr-space-sm shrink-0">
                  {item.icon}
                </span>
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="px-space-xl mt-auto pt-space-md border-t border-outline-variant/20 font-mono-data text-[10px] text-on-surface-variant flex items-center justify-between">
          <span>BUILD SHA</span>
          <span className="text-primary font-bold" data-testid="build-sha">
            {typeof __VITE_GIT_SHA__ !== 'undefined' ? __VITE_GIT_SHA__ : 'dev'}
          </span>
        </div>
      </aside>

      {/* Main Column */}
      <div className="lg:pl-64 min-h-screen flex flex-col">
        {/* Sticky Top Header */}
        <header className="fixed top-0 left-0 lg:left-64 right-0 h-14 bg-surface/90 backdrop-blur-xl shadow-[0_1px_8px_rgba(0,0,0,0.28)] z-30 border-b border-outline-variant/25">
          <div className="w-full h-full px-4 flex items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-md min-w-0">
              <button
                type="button"
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 rounded-lg bg-surface-container-high text-on-surface hover:bg-surface-bright"
                aria-label="Open navigation menu"
              >
                <span className="material-symbols-outlined text-[20px]">menu</span>
              </button>
              <span className="font-topbar-brand text-topbar-brand uppercase text-on-surface truncate hidden sm:inline">
                Z440 Unified Telemetry Command Centre
              </span>
              <select
                aria-label="Machine Selector"
                value={machine}
                onChange={(e) => onMachineChange(e.target.value as MachineId)}
                className="bg-surface-container-high text-on-surface font-mono-data text-mono-data px-space-sm py-space-xs rounded-lg focus:outline-none focus:ring-1 focus:ring-primary-container cursor-pointer shrink-0"
              >
                <option value="z440">HP Z440 Workstation</option>
                <option value="minipc">MiniPC Hub</option>
              </select>
            </div>

            <div className="flex items-center gap-space-sm xl:gap-space-md shrink-0">
              <div className="hidden sm:block">
                <SystemPulseWidget
                  healthScore={dynamicHealth}
                  activeCriticalCount={activeCriticalCount}
                  activeWarningCount={activeWarningCount}
                  isDemoPlayback={isDemoPlayback}
                  isVerifiedHost={profile.verifiedInventory}
                  liveConnected={liveConnected}
                  onInspectAlerts={() => onNavigate('alerts-&-incidents')}
                />
              </div>
              <span className="hidden 2xl:inline font-mono-data text-mono-data text-on-surface-variant whitespace-nowrap">
                {profile.verifiedInventory ? profile.uptime : 'UPTIME: UNAVAILABLE'}
              </span>
              <span
                title={
                  connectivity
                    ? `Z440: ${connectivity.z440Connectivity} | MiniPC: ${connectivity.minipcConnectivity} | Collector: ${connectivity.collectorStatus} | Freshness: ${connectivity.telemetryFreshness}`
                    : liveConnected
                    ? 'Connected to Mini PC 1 Hz SSE live stream'
                    : 'Collector offline — waiting for connection'
                }
                className={`px-space-sm py-space-xs rounded-lg font-badge-caps text-badge-caps uppercase whitespace-nowrap ${
                  connectivity?.z440Connectivity === 'ONLINE'
                    ? 'bg-secondary-container/40 text-secondary border border-secondary/35'
                    : connectivity?.z440Connectivity === 'STALE'
                    ? 'bg-[#ffb74d]/15 text-[#ffd180] border border-[#ffb74d]/40'
                    : 'bg-surface-container-high text-on-surface-variant opacity-75 border border-outline-variant/30'
                }`}
              >
                {connectivity
                  ? `Z440:${connectivity.z440Connectivity} · MINI:${connectivity.minipcConnectivity} · ${connectivity.telemetryFreshness}`
                  : liveConnected
                  ? 'LIVE · 1s SSE'
                  : 'OFFLINE'}
              </span>
              <button
                type="button"
                onClick={() => onNavigate('alerts-&-incidents')}
                title={`Active alerts: ${activeCriticalCount} critical, ${activeWarningCount} warning`}
                className={`px-space-sm py-space-xs rounded-full font-badge-caps text-badge-caps uppercase cursor-pointer transition-opacity hover:opacity-90 whitespace-nowrap ${
                  activeCriticalCount > 0
                    ? 'bg-error-container text-on-error-container'
                    : activeWarningCount > 0
                    ? 'bg-[#ffb74d]/20 text-[#ffd180] border border-[#ffb74d]/40'
                    : 'bg-surface-container-high text-secondary'
                }`}
              >
                {(() => {
                  const totalActive = activeCriticalCount + activeWarningCount;
                  return `${totalActive} ${totalActive === 1 ? 'ALERT' : 'ALERTS'}`;
                })()}
              </button>

              {/* Time Window Selector */}
              <div className="hidden md:flex items-center bg-surface-container-low rounded-lg p-space-xs gap-space-xs">
                {TIME_WINDOWS.map((win) => {
                  const selected = timeWindow === win;
                  return (
                    <button
                      key={win}
                      type="button"
                      onClick={() => onTimeWindowChange(win)}
                      className={`px-space-xs py-space-xs rounded font-mono-data text-mono-data transition-colors cursor-pointer ${
                        selected
                          ? 'bg-secondary-container text-on-secondary-container'
                          : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                      }`}
                    >
                      {win}
                    </button>
                  );
                })}
              </div>

              {/* Operator Avatar & Quick Info Popover */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProfileOpen((v) => !v)}
                  className="w-8 h-8 rounded-full bg-primary flex items-center justify-center cursor-pointer hover:opacity-90 transition-opacity"
                  aria-label="Operator profile"
                >
                  <span className="material-symbols-outlined text-on-primary text-[18px]">person</span>
                </button>
                {profileOpen && (
                  <div className="absolute right-0 mt-2 w-64 rounded-xl bg-surface-container-high shadow-xl border border-outline-variant/30 p-space-md z-50 flex flex-col gap-space-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-panel-heading text-panel-heading text-on-surface">
                        NOC Operator
                      </span>
                      <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps">
                        ADMIN
                      </span>
                    </div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant space-y-1">
                      <div>NODE: {profile.shortName}</div>
                      <div>INVENTORY: {profile.verifiedInventory ? 'VERIFIED' : 'UNVERIFIED'}</div>
                      <div>WINDOW: {timeWindow} ROLLING</div>
                      <div>SOURCE: {liveConnected ? 'MINIPC COLLECTOR (:8085)' : 'OFFLINE'}</div>
                      <div>STREAM: {liveConnected ? '1s SSE LIVE' : 'DISCONNECTED'}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onNavigate('alerts-&-incidents');
                      }}
                      className="w-full py-1.5 rounded-lg bg-surface-container-low hover:bg-surface-container text-primary font-button-label text-button-label transition-colors cursor-pointer"
                    >
                      View Active Incidents
                    </button>
                  </div>
                )}
              </div>
            </div>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="relative pt-16 w-full px-4 bg-surface flex-1">
          {children}
        </main>
      </div>
    </div>
  );
};
