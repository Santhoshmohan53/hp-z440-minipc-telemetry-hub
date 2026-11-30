import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { MachineId, NavSectionId, TimeWindow } from '../types/telemetry';
import { ExpandableWidgetModal, HoverDetailPanel } from './cockpit/CockpitPrimitives';

export type ForecastHorizon = '1h' | '6h' | '24h';

export interface ForecastTelemetryPayload {
  cpuUtil: number;
  cpuTemp: number;
  cpuPower: number;
  gpuLoad: number;
  gpuVramPct: number;
  gpuTemp: number;
  gpuPower: number;
  ramPct: number;
  storagePct: number;
  storageLatMs: number;
  tokensPerSec: number;
  ttftMs: number;
  queryLatMs: number;
  netRxMbps: number;
  activeCriticalCount: number;
}

interface PredictedBottleneck {
  subsystem: string;
  severity: 'CRITICAL' | 'ELEVATED' | 'WATCH' | string;
  confidencePct: number;
  eta: string;
  currentValue: string;
  projectedPeak: string;
  trendReason: string;
  mitigation: string;
  targetTab: string;
}

interface ForecastResult {
  generatedAt: string;
  model: string;
  horizon: ForecastHorizon;
  summary: string;
  overallRisk: string;
  primaryCrossoverEta: string;
  projectedTrajectory: number[];
  bottlenecks: PredictedBottleneck[];
}

interface AiForecastPanelProps {
  machine: MachineId;
  timeWindow: TimeWindow;
  telemetry: ForecastTelemetryPayload | null;
  onNavigate: (id: NavSectionId) => void;
  compact?: boolean;
  colSpanClass?: string;
  externalExpandOpen?: boolean;
  onExternalExpandChange?: (open: boolean) => void;
}

const VALID_NAV_TARGETS = new Set<NavSectionId>([
  'hardware-&-thermal',
  'cpu-&-gpu',
  'storage-&-disk',
  'ai-inference',
  'runtime-&-api',
  'agents-&-workflows',
  'memory-b0-b5',
  'network-&-os',
  'apps-&-services',
  'baselines-&-history',
  'correlation-&-rca',
  'alerts-&-incidents',
]);

function normalizeNavTarget(tab: string): NavSectionId {
  if (VALID_NAV_TARGETS.has(tab as NavSectionId)) {
    return tab as NavSectionId;
  }
  return 'correlation-&-rca';
}

function severityStyles(severity: string): { text: string; dot: string; label: string } {
  const upper = severity.toUpperCase();
  if (upper.includes('CRIT') || upper.includes('HIGH')) {
    return { text: 'text-error', dot: 'bg-error', label: 'CRIT' };
  }
  if (upper.includes('ELEV') || upper.includes('WARN') || upper.includes('MED')) {
    return { text: 'text-tertiary-container', dot: 'bg-tertiary-container', label: 'ELEV' };
  }
  return { text: 'text-primary', dot: 'bg-primary-container', label: 'WATCH' };
}

export const AiForecastPanel: React.FC<AiForecastPanelProps> = ({
  machine,
  timeWindow,
  telemetry,
  onNavigate,
  compact = false,
  colSpanClass = 'col-span-1 lg:col-span-5',
  externalExpandOpen,
  onExternalExpandChange,
}) => {
  const [horizon, setHorizon] = useState<ForecastHorizon>('6h');
  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [hasTriggered, setHasTriggered] = useState<boolean>(false);
  const [localExpanded, setLocalExpanded] = useState<boolean>(false);
  const telemetryRef = useRef(telemetry);
  telemetryRef.current = telemetry;
  const chartGradId = useId().replace(/:/g, '');

  const isExpanded = externalExpandOpen !== undefined ? externalExpandOpen : localExpanded;
  const setExpanded = (val: boolean) => {
    setLocalExpanded(val);
    onExternalExpandChange?.(val);
  };

  // Clear stale forecast output when switching hosts so unverified hosts never show prior host predictions
  useEffect(() => {
    setForecast(null);
    setError(null);
    setHasTriggered(false);
  }, [machine]);

  const runForecast = useCallback(
    async (selectedHorizon: ForecastHorizon, signal?: AbortSignal) => {
      if (!telemetryRef.current) {
        setError('UNAVAILABLE: Host telemetry is unverified; external forecast cannot run.');
        return;
      }
      setHasTriggered(true);
      setLoading(true);
      setError(null);
      try {
        const res = await fetch('/api/forecast', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            machine,
            timeWindow,
            horizon: selectedHorizon,
            metrics: telemetryRef.current,
          }),
          signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(typeof data?.error === 'string' ? data.error : 'Forecast request failed.');
        }
        setForecast(data as ForecastResult);
      } catch (err: unknown) {
        if (err instanceof Error && err.name === 'AbortError') return;
        setError(err instanceof Error ? err.message : 'Unable to fetch bottleneck forecast.');
      } finally {
        if (!signal?.aborted) {
          setLoading(false);
        }
      }
    },
    [machine, timeWindow],
  );

  // Disabled by default: never auto-transmit demonstration metrics to Gemini on mount or state change.
  const currentComposite = telemetry
    ? Math.min(99, Math.round(Math.max(telemetry.gpuVramPct, telemetry.gpuLoad, telemetry.cpuUtil)))
    : 0;
  const historicalPoints = [
    Math.max(25, currentComposite - 14),
    Math.max(28, currentComposite - 11),
    Math.max(30, currentComposite - 8),
    Math.max(32, currentComposite - 6),
    Math.max(35, currentComposite - 3),
    currentComposite,
  ];

  const projectedPoints =
    forecast && Array.isArray(forecast.projectedTrajectory) && forecast.projectedTrajectory.length >= 2
      ? forecast.projectedTrajectory.slice(0, 8).map((v) => Math.min(100, Math.max(5, Number(v) || currentComposite)))
      : [];

  const renderTrajectorySvg = (heightClass: string) => {
    const totalSlots = historicalPoints.length + Math.max(projectedPoints.length, 8) - 1;
    const chartW = 340;
    const chartH = 74;
    const padX = 6;
    const padY = 8;

    const toX = (idx: number) => padX + (idx / Math.max(1, totalSlots)) * (chartW - padX * 2);
    const toY = (val: number) => chartH - padY - (Math.min(100, Math.max(0, val)) / 100) * (chartH - padY * 2);

    const histCoords = historicalPoints.map((v, idx) => ({ x: toX(idx), y: toY(v) }));
    const histLine = histCoords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');

    const projCoords = projectedPoints.map((v, idx) => ({
      x: toX(historicalPoints.length - 1 + idx),
      y: toY(v),
    }));
    const projLine =
      projCoords.length > 0
        ? [histCoords[histCoords.length - 1], ...projCoords]
            .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
            .join(' ')
        : '';

    const thresholdY = toY(90);
    const splitX = histCoords[histCoords.length - 1].x;

    return (
      <svg
        viewBox={`0 0 ${chartW} ${chartH}`}
        preserveAspectRatio="none"
        className={`w-full ${heightClass} overflow-visible`}
        role="img"
        aria-label="Historical and AI-projected saturation trajectory"
      >
        <defs>
          <linearGradient id={`fc-h-${chartGradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00e5ff" stopOpacity="0.25" />
            <stop offset="100%" stopColor="#00e5ff" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={`fc-p-${chartGradId}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffb4ab" stopOpacity="0.26" />
            <stop offset="100%" stopColor="#ffb4ab" stopOpacity="0" />
          </linearGradient>
        </defs>
        <line
          x1={padX}
          y1={thresholdY.toFixed(1)}
          x2={chartW - padX}
          y2={thresholdY.toFixed(1)}
          stroke="#ffb4ab"
          strokeWidth="0.9"
          strokeDasharray="3 3"
          opacity="0.65"
        />
        <line
          x1={splitX.toFixed(1)}
          y1={padY}
          x2={splitX.toFixed(1)}
          y2={chartH - padY}
          stroke="#3b494c"
          strokeWidth="0.9"
          strokeDasharray="2 2"
        />
        <path
          d={`M ${histCoords[0].x.toFixed(1)},${chartH - padY} L ${histCoords
            .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
            .join(' L ')} L ${histCoords[histCoords.length - 1].x.toFixed(1)},${chartH - padY} Z`}
          fill={`url(#fc-h-${chartGradId})`}
        />
        <polyline fill="none" stroke="#00e5ff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" points={histLine} />
        {projCoords.length > 0 && (
          <>
            <path
              d={`M ${histCoords[histCoords.length - 1].x.toFixed(1)},${chartH - padY} L ${[
                histCoords[histCoords.length - 1],
                ...projCoords,
              ]
                .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
                .join(' L ')} L ${projCoords[projCoords.length - 1].x.toFixed(1)},${chartH - padY} Z`}
              fill={`url(#fc-p-${chartGradId})`}
            />
            <polyline
              fill="none"
              stroke="#ffb4ab"
              strokeWidth="1.8"
              strokeDasharray="4 3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={projLine}
            />
            <circle cx={projCoords[projCoords.length - 1].x.toFixed(1)} cy={projCoords[projCoords.length - 1].y.toFixed(1)} r="2.4" fill="#ffb4ab" />
          </>
        )}
        <circle cx={histCoords[histCoords.length - 1].x.toFixed(1)} cy={histCoords[histCoords.length - 1].y.toFixed(1)} r="2.2" fill="#00e5ff" />
      </svg>
    );
  };

  const riskStyle = severityStyles(forecast?.overallRisk ?? 'WATCH');

  return (
    <>
      <section
        id="section-ai-forecast"
        className={`${compact ? '' : colSpanClass} relative bg-surface-container/95 rounded-xl border border-outline-variant/25 shadow-[0_8px_24px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(195,245,255,0.06)] flex flex-col justify-between overflow-visible transition-colors hover:border-tertiary-container/40`}
      >
        <div className="h-[2px] w-full rounded-t-xl bg-gradient-to-r from-error via-tertiary-container to-primary-container" />
        <div className={`${compact ? 'px-2.5 pt-2 pb-2 gap-1.5' : 'p-space-md gap-space-sm'} flex flex-col flex-1 min-w-0`}>
          {/* Header */}
          <div className="flex items-center justify-between gap-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="material-symbols-outlined text-tertiary-container text-[15px] shrink-0">auto_graph</span>
              <h2 className="font-panel-heading text-[11px] leading-none tracking-[0.05em] uppercase text-on-surface truncate">
                AI Forecast
              </h2>
              <span className="px-1 py-0.5 rounded bg-tertiary-container/25 text-tertiary-container font-badge-caps text-[8px] uppercase shrink-0">
                EXP · DEMO
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <div className="flex items-center bg-surface-container-lowest rounded p-0.5">
                {(['1h', '6h', '24h'] as ForecastHorizon[]).map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setHorizon(h)}
                    className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono-data transition-colors cursor-pointer ${
                      horizon === h
                        ? 'bg-primary-container text-on-primary-container font-bold'
                        : 'text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    +{h}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => runForecast(horizon)}
                disabled={loading || !telemetry}
                title={
                  telemetry
                    ? 'Manually run optional experimental Gemini forecast on current demo snapshot'
                    : 'Unavailable: MiniPC telemetry is unverified'
                }
                className="px-1.5 py-0.5 rounded bg-surface-container-high hover:bg-primary-container hover:text-on-primary-container text-primary font-badge-caps text-[9px] uppercase transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap"
              >
                {loading ? 'Running…' : hasTriggered ? 'Re-run' : 'Run Demo'}
              </button>
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="px-1.5 py-0.5 rounded bg-surface-container-high hover:bg-tertiary-container hover:text-on-tertiary-container text-tertiary-container font-badge-caps text-[9.5px] uppercase transition-colors cursor-pointer whitespace-nowrap"
              >
                Expand
              </button>
            </div>
          </div>

          {/* Trajectory + Risk Meta */}
          <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 flex flex-col gap-1">
            <div className="flex items-center justify-between gap-2 text-[9.5px] font-mono-data">
              <span className="text-on-surface-variant uppercase truncate">
                DEMO INPUT → +{horizon.toUpperCase()} SATURATION
              </span>
              <span className="shrink-0 tabular-nums">
                {loading ? (
                  <span className="text-primary">Analyzing...</span>
                ) : forecast ? (
                  <>
                    <span className={`${riskStyle.text} font-bold`}>{riskStyle.label}</span>
                    <span className="text-outline-variant mx-1">·</span>
                    <span className="text-on-surface">ETA {forecast.primaryCrossoverEta}</span>
                  </>
                ) : (
                  <span className="text-on-surface-variant">90% Ceiling</span>
                )}
              </span>
            </div>
            {renderTrajectorySvg(compact ? 'h-[38px]' : 'h-[82px]')}
          </div>

          {/* Disabled-by-default / Manual Opt-in Notice */}
          {!hasTriggered && !loading && !error && !forecast && (
            <div className="bg-surface-container-lowest/90 border border-outline-variant/25 rounded-lg px-2 py-1.5 flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2 font-mono-data text-[9.5px]">
                <span className="text-on-surface-variant uppercase">
                  {telemetry ? 'DISABLED BY DEFAULT · MANUAL OPT-IN' : 'UNAVAILABLE · UNVERIFIED HOST'}
                </span>
                <span className="text-tertiary-container">EXTERNAL API</span>
              </div>
              <p className="font-mono-data text-[9.5px] text-on-surface-variant leading-snug">
                {telemetry
                  ? 'No data is sent to Gemini automatically. Click "Run Demo" to submit the current demonstration snapshot.'
                  : 'MiniPC hardware & telemetry are unverified; experimental forecast is disabled.'}
              </p>
            </div>
          )}

          {/* Error State */}
          {error && (
            <div className="bg-error-container/30 border border-error/40 rounded-lg px-2 py-1.5 flex items-center justify-between gap-2">
              <span className="font-mono-data text-[9.5px] text-on-error-container leading-snug">{error}</span>
              {telemetry && (
                <button
                  type="button"
                  onClick={() => runForecast(horizon)}
                  className="px-1.5 py-0.5 rounded bg-error text-on-error font-badge-caps text-[9px] uppercase shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          {/* Loading Skeleton */}
          {loading && !forecast && !error && (
            <div className="flex flex-col gap-1">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-5 rounded bg-surface-container-lowest animate-pulse" />
              ))}
            </div>
          )}

          {/* Compact Ranked Bottleneck Micro-Rows with Hover Details */}
          {forecast && (
            <div className="flex flex-col gap-1">
              {(forecast.bottlenecks ?? []).slice(0, 3).map((item, idx) => {
                const st = severityStyles(item.severity);
                const navTarget = normalizeNavTarget(item.targetTab);
                return (
                  <HoverDetailPanel
                    key={`${item.subsystem}-${idx}`}
                    title={`${item.subsystem} · ${st.label}`}
                    align="right"
                    rows={[
                      { label: 'Projection', value: `${item.currentValue} → ${item.projectedPeak}`, tone: 'error' },
                      { label: 'Confidence / ETA', value: `${item.confidencePct}% · ${item.eta}`, tone: 'primary' },
                      { label: 'Driver', value: item.trendReason.slice(0, 36), tone: 'muted' },
                      { label: 'Mitigation', value: item.mitigation.slice(0, 36), tone: 'tertiary' },
                    ]}
                  >
                    <button
                      type="button"
                      onClick={() => onNavigate(navTarget)}
                      className="w-full bg-surface-container-lowest/90 hover:bg-surface-container-high rounded px-2 py-1 border border-outline-variant/15 flex items-center justify-between gap-1.5 text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${st.dot}`} />
                        <span className="font-mono-data text-[10px] text-on-surface truncate">{item.subsystem}</span>
                      </div>
                      <div className="flex items-center gap-1.5 font-mono-data text-[9.5px] shrink-0 tabular-nums">
                        <span className="text-primary">{item.currentValue}→{item.projectedPeak}</span>
                        <span className={st.text}>ETA {item.eta}</span>
                      </div>
                    </button>
                  </HoverDetailPanel>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Expandable Full Forecast Diagnostics Modal */}
      <ExpandableWidgetModal
        open={isExpanded}
        onClose={() => setExpanded(false)}
        title={`AI Bottleneck Forecast Engine · +${horizon.toUpperCase()} Horizon`}
        subtitle={`Powered by server-side Gemini forecast endpoint · Demonstration telemetry input (${machine.toUpperCase()})`}
      >
        <div className="flex flex-col gap-3">
          <div className="bg-surface-container-lowest rounded-xl p-3 border border-outline-variant/20">
            <div className="flex items-center justify-between mb-2 font-mono-data text-[11px]">
              <span className="text-on-surface-variant uppercase">Composite Saturation Trajectory</span>
              <span className="text-primary">
                {forecast ? `${forecast.overallRisk} · Crossover ${forecast.primaryCrossoverEta}` : 'Calculating'}
              </span>
            </div>
            {renderTrajectorySvg('h-[120px]')}
          </div>

          {forecast?.summary && (
            <p className="font-body-base text-[13px] text-on-surface leading-relaxed">{forecast.summary}</p>
          )}

          <div className="flex flex-col gap-2">
            {(forecast?.bottlenecks ?? []).map((item, idx) => {
              const st = severityStyles(item.severity);
              const navTarget = normalizeNavTarget(item.targetTab);
              return (
                <div
                  key={`modal-${item.subsystem}-${idx}`}
                  className="bg-surface-container-lowest rounded-xl p-3 border border-outline-variant/25 flex flex-col gap-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`font-badge-caps text-[10px] uppercase ${st.text}`}>{st.label}</span>
                      <span className="font-panel-heading text-[13px] text-on-surface">{item.subsystem}</span>
                    </div>
                    <span className="font-mono-data text-[11px] text-on-surface-variant tabular-nums">
                      {item.confidencePct}% confidence · ETA <strong className={st.text}>{item.eta}</strong>
                    </span>
                  </div>
                  <div className="font-mono-data text-[11.5px] text-primary tabular-nums">
                    {item.currentValue} → <strong className={st.text}>{item.projectedPeak}</strong>
                  </div>
                  <p className="text-[12px] text-on-surface-variant">{item.trendReason}</p>
                  <div className="flex items-center justify-between gap-2 pt-1 border-t border-outline-variant/15">
                    <span className="text-[12px] text-on-surface">
                      <strong className="text-tertiary-container">Preventive Action:</strong> {item.mitigation}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setExpanded(false);
                        onNavigate(navTarget);
                      }}
                      className="px-2 py-1 rounded bg-surface-container-high hover:bg-primary-container hover:text-on-primary-container text-primary font-badge-caps text-[10px] uppercase cursor-pointer shrink-0"
                    >
                      Open Diagnostics →
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </ExpandableWidgetModal>
    </>
  );
};
