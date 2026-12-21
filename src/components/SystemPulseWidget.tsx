import React, { useId } from 'react';

interface SystemPulseWidgetProps {
  healthScore: number | null;
  activeCriticalCount: number;
  activeWarningCount?: number;
  isDemoPlayback: boolean;
  isVerifiedHost: boolean;
  liveConnected?: boolean;
  onInspectAlerts: () => void;
}

interface PulseProfile {
  stateLabel: 'NOMINAL' | 'ELEVATED' | 'CRITICAL';
  stroke: string;
  glow: string;
  textClass: string;
  dotClass: string;
  borderClass: string;
  durationSec: number;
  cadenceLabel: string;
  ecgPath: string;
}

function getPulseProfile(activeCriticalCount: number, activeWarningCount: number): PulseProfile {
  if (activeCriticalCount >= 1) {
    return {
      stateLabel: 'CRITICAL',
      stroke: '#ff5c6c',
      glow: 'rgba(255, 92, 108, 0.55)',
      textClass: 'text-error',
      dotClass: 'bg-error',
      borderClass: 'border-error/45 hover:border-error/80',
      durationSec: 1.25,
      cadenceLabel: '118 BPM · STRESSED',
      // Agitated high-amplitude double-spike ECG waveform
      ecgPath:
        'M 2 11 L 14 11 L 18 8 L 21 14 L 25 2.5 L 29 19.5 L 33 6 L 37 13 L 43 11 L 56 11 L 60 7.5 L 63 14.5 L 67 3 L 71 19 L 75 7 L 79 12.5 L 86 11 L 94 11',
    };
  }

  if (activeWarningCount >= 1) {
    return {
      stateLabel: 'ELEVATED',
      stroke: '#ffb74d',
      glow: 'rgba(255, 183, 77, 0.48)',
      textClass: 'text-[#ffd180]',
      dotClass: 'bg-[#ffb74d]',
      borderClass: 'border-[#ffb74d]/40 hover:border-[#ffb74d]/75',
      durationSec: 1.75,
      cadenceLabel: '88 BPM · WATCH',
      // Moderate elevated heartbeat waveform
      ecgPath:
        'M 2 11 L 20 11 L 25 8.5 L 29 13.5 L 34 3.5 L 39 18 L 43 8.5 L 48 11 L 63 11 L 68 8.5 L 72 13 L 76 5 L 80 16.5 L 84 10 L 94 11',
    };
  }

  return {
    stateLabel: 'NOMINAL',
    stroke: '#00e5ff',
    glow: 'rgba(0, 229, 255, 0.5)',
    textClass: 'text-primary',
    dotClass: 'bg-primary-container',
    borderClass: 'border-primary-container/35 hover:border-primary-container/75',
    durationSec: 2.35,
    cadenceLabel: '64 BPM · STEADY',
    // Calm, steady single-complex ECG waveform
    ecgPath:
      'M 2 11 L 26 11 L 31 9 L 35 12.5 L 40 3.5 L 45 17.5 L 50 9.5 L 55 11 L 66 11 L 70 9.5 L 74 11 L 94 11',
  };
}

export const SystemPulseWidget: React.FC<SystemPulseWidgetProps> = ({
  healthScore,
  activeCriticalCount,
  activeWarningCount = 0,
  isDemoPlayback,
  isVerifiedHost,
  liveConnected = false,
  onInspectAlerts,
}) => {
  const gradId = useId().replace(/:/g, '');
  const pulse = getPulseProfile(activeCriticalCount, activeWarningCount);
  const isActive = liveConnected && isVerifiedHost;
  const pulseStyle = {
    '--pulse-duration': `${pulse.durationSec}s`,
    animationPlayState: isActive || (isDemoPlayback && isVerifiedHost) ? 'running' : 'paused',
  } as React.CSSProperties;

  const scoreDisplay = healthScore === null || !isActive ? 'DEGRADED' : String(healthScore);
  const stateDisplay = !isVerifiedHost ? 'UNAVAILABLE' : !liveConnected ? 'OFFLINE' : pulse.stateLabel;

  return (
    <div className={`relative group/pulse shrink-0 ${!isActive ? 'opacity-50' : ''}`}>
      <button
        type="button"
        onClick={onInspectAlerts}
        aria-label={`System Pulse: ${stateDisplay}, health score ${scoreDisplay}, ${activeCriticalCount} critical alerts`}
        className={`flex items-center gap-2 px-2.5 py-1 rounded-lg bg-surface-container-lowest/95 border transition-all cursor-pointer shadow-[inset_0_1px_0_rgba(195,245,255,0.06)] ${
          isActive ? pulse.borderClass : 'border-outline-variant/40 hover:border-outline-variant/75'
        }`}
      >
        {/* Left status beacon + label */}
        <div className="flex flex-col items-start leading-none">
          <div className="flex items-center gap-1.5">
            <span className="relative flex h-2 w-2 shrink-0">
              {isActive && (
                <span
                  className={`animate-system-beacon absolute inline-flex h-full w-full rounded-full ${pulse.dotClass}`}
                  style={pulseStyle}
                />
              )}
              <span
                className={`relative inline-flex rounded-full h-2 w-2 ${
                  isActive ? pulse.dotClass : 'bg-on-surface-variant'
                }`}
              />
            </span>
            <span className="font-kpi-label text-[9px] tracking-[0.07em] uppercase text-on-surface-variant whitespace-nowrap">
              SYSTEM PULSE
            </span>
          </div>
          <span
            className={`font-badge-caps text-[9px] uppercase mt-0.5 whitespace-nowrap ${
              isActive ? pulse.textClass : 'text-on-surface-variant'
            }`}
          >
            {stateDisplay}
          </span>
        </div>

        {/* Animated ECG Heartbeat Oscilloscope */}
        <div className="relative w-[78px] sm:w-[92px] h-[22px] flex items-center overflow-hidden rounded bg-surface-container/60 px-0.5">
          <svg
            viewBox="0 0 96 22"
            preserveAspectRatio="none"
            className="w-full h-full overflow-visible"
            role="img"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id={`pulse-grad-${gradId}`} x1="0%" y1="0%" x2="100%" y2="0%">
                <stop offset="0%" stopColor={pulse.stroke} stopOpacity="0.2" />
                <stop offset="55%" stopColor={pulse.stroke} stopOpacity="1" />
                <stop offset="100%" stopColor="#ffffff" stopOpacity="0.95" />
              </linearGradient>
            </defs>

            {/* Subtle horizontal zero baseline */}
            <line
              x1="0"
              y1="11"
              x2="96"
              y2="11"
              stroke="#3b494c"
              strokeWidth="0.6"
              strokeDasharray="2 2"
              opacity="0.5"
            />

            {/* Dim persistent ECG ghost trace */}
            <path
              d={pulse.ecgPath}
              fill="none"
              stroke={pulse.stroke}
              strokeWidth="1.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.24"
            />

            {/* Animated phosphor heartbeat sweep */}
            <path
              d={pulse.ecgPath}
              fill="none"
              stroke={`url(#pulse-grad-${gradId})`}
              strokeWidth="1.85"
              strokeLinecap="round"
              strokeLinejoin="round"
              className="animate-system-pulse"
              style={{
                ...pulseStyle,
                filter: `drop-shadow(0 0 3px ${pulse.glow})`,
              }}
            />
          </svg>
        </div>

        {/* Aggregate Health Score */}
        <div className="flex flex-col items-end leading-none pl-0.5 border-l border-outline-variant/25">
          <span
            className={`font-mono-data text-[12px] font-bold tabular-nums ${
              isActive ? pulse.textClass : 'text-on-surface-variant'
            }`}
          >
            {scoreDisplay}
          </span>
          <span className="font-mono-data text-[8px] text-on-surface-variant tabular-nums">
            {isActive ? '/100' : 'OFFLINE'}
          </span>
        </div>
      </button>

      {/* Hover Diagnostic Tooltip (drops below header so it never clips) */}
      <div
        role="tooltip"
        className="pointer-events-none opacity-0 scale-95 group-hover/pulse:opacity-100 group-hover/pulse:scale-100 group-focus-within/pulse:opacity-100 group-focus-within/pulse:scale-100 transition-all duration-150 absolute top-full right-0 mt-1.5 z-50 w-64 rounded-lg bg-surface-container-lowest/98 backdrop-blur-xl border border-primary-container/35 shadow-[0_12px_28px_rgba(0,0,0,0.68)] p-2.5"
      >
        <div className="flex items-center justify-between gap-2 pb-1 mb-1.5 border-b border-outline-variant/25">
          <span className="font-kpi-label text-[9.5px] uppercase text-primary">OVERALL SYSTEM STATUS</span>
          <span
            className={`font-badge-caps text-[9.5px] uppercase ${
              isActive ? pulse.textClass : 'text-error'
            }`}
          >
            {isActive ? stateDisplay : 'DEGRADED / STALE'}
          </span>
        </div>
        <div className="flex flex-col gap-1 font-mono-data text-[10px]">
          <div className="flex items-center justify-between">
            <span className="text-on-surface-variant">HARDWARE / COLLECTOR HEALTH</span>
            <span className={`tabular-nums font-bold ${isActive ? pulse.textClass : 'text-error'}`}>
              {isActive ? `${scoreDisplay} / 100` : 'DEGRADED'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-on-surface-variant">ACTIVE CRITICAL ALERTS</span>
            <span className={`tabular-nums ${activeCriticalCount > 0 ? 'text-error font-bold' : 'text-primary'}`}>
              {activeCriticalCount} CRITICAL
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-on-surface-variant">ACTIVE WARNING ALERTS</span>
            <span className={`tabular-nums ${activeWarningCount > 0 ? 'text-[#ffd180] font-bold' : 'text-primary'}`}>
              {activeWarningCount} WARNING
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-on-surface-variant">LAST SUCCESSFUL UPDATE</span>
            <span className="text-on-surface tabular-nums">
              {!isActive ? 'STALE / OFFLINE' : '1s SSE LIVE'}
            </span>
          </div>
          <div className="pt-1 mt-0.5 border-t border-outline-variant/15 text-[9px] text-on-surface-variant">
            {liveConnected ? 'Live telemetry from MiniPC collector (:8085).' : 'Collector offline or stale — system degraded.'}
          </div>
        </div>
      </div>
    </div>
  );
};
