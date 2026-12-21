import React, { useState } from 'react';
import type { LiveCorrelationMeta, LiveCorrelationPair } from '../App';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface CorrelationRcaViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  liveCorrelations?: LiveCorrelationPair[];
  liveCorrMeta?: LiveCorrelationMeta | null;
  onRefreshCorrelations?: () => Promise<void> | void;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type CorrMethod = 'pearson' | 'spearman';

function formatPValue(p: number | undefined): string {
  if (typeof p !== 'number' || !Number.isFinite(p)) return '—';
  if (p < 0.001) return '< 0.001';
  return p.toFixed(3);
}

export const CorrelationRcaView: React.FC<CorrelationRcaViewProps> = ({
  liveConnected = false,
  liveCorrelations = [],
  liveCorrMeta = null,
  onRefreshCorrelations,
  timeWindow,
}) => {
  const [method, setMethod] = useState<CorrMethod>('pearson');
  const [sweeping, setSweeping] = useState(false);
  const [selectedPairIdx, setSelectedPairIdx] = useState<number>(0);

  const getCoeff = (p: LiveCorrelationPair): number =>
    method === 'spearman' && typeof p.spearman_rho === 'number' ? p.spearman_rho : p.r;

  const strongestPos = [...liveCorrelations].filter((p) => getCoeff(p) > 0).sort((a, b) => getCoeff(b) - getCoeff(a))[0];
  const strongestNeg = [...liveCorrelations].filter((p) => getCoeff(p) < 0).sort((a, b) => getCoeff(a) - getCoeff(b))[0];
  const strongPairs = liveCorrelations.filter((p) => Math.abs(getCoeff(p)) >= 0.7);
  const activePair = liveCorrelations[selectedPairIdx] ?? liveCorrelations[0] ?? null;
  const activeVal = activePair ? getCoeff(activePair) : 0;
  const coeffLabel = method === 'spearman' ? 'ρ' : 'r';

  const handleRunSweep = async () => {
    setSweeping(true);
    try {
      await onRefreshCorrelations?.();
    } finally {
      setSweeping(false);
    }
  };

  return (
    <div className="flex flex-col w-full gap-gutter pb-space-xl pt-space-md">
      {/* Top Tactical Control & Freshness Bar */}
      <section className="bg-surface-container-low rounded-xl p-space-md shadow-md flex flex-wrap items-center justify-between gap-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <div className="flex items-center gap-space-sm">
            <span className="w-2 h-2 rounded-full bg-primary-container animate-pulse" />
            <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
              Correlation &amp; Root-Cause Engine
            </span>
          </div>
          <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
            {liveConnected ? 'CALCULATED · 15s CADENCE' : 'OFFLINE'}
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            {liveCorrMeta?.total_rows !== undefined
              ? `N = ${liveCorrMeta.total_rows} / ${liveCorrMeta.expected_samples ?? '—'} SAMPLES · ${(liveCorrMeta.window ?? timeWindow).toUpperCase()} WINDOW`
              : `N = ${activePair?.n ?? 0} SAMPLES · ${timeWindow.toUpperCase()} WINDOW`}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-space-sm">
          <div className="flex items-center bg-surface-container-lowest rounded-lg p-space-xs gap-space-xs">
            <button
              type="button"
              onClick={() => setMethod('pearson')}
              className={`px-space-md py-space-xs rounded font-button-label text-button-label transition-all cursor-pointer ${
                method === 'pearson'
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
              }`}
            >
              Pearson (r)
            </button>
            <button
              type="button"
              onClick={() => setMethod('spearman')}
              className={`px-space-md py-space-xs rounded font-button-label text-button-label transition-all cursor-pointer ${
                method === 'spearman'
                  ? 'bg-primary-container text-on-primary-container'
                  : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
              }`}
            >
              Spearman (ρ)
            </button>
          </div>
          <button
            type="button"
            onClick={handleRunSweep}
            className="flex items-center gap-space-xs px-space-md py-space-xs rounded-lg bg-secondary-container text-on-secondary-container font-button-label text-button-label hover:opacity-90 transition-all cursor-pointer"
          >
            <span className={`material-symbols-outlined text-[16px] ${sweeping ? 'animate-spin' : ''}`}>
              refresh
            </span>
            <span>{sweeping ? 'Sweeping...' : 'Run RCA Sweep'}</span>
          </button>
        </div>
      </section>

      {/* 4-Column KPI Summary Strip */}
      <section className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="bg-surface-container rounded-xl overflow-hidden shadow-md">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="p-space-md flex items-center justify-between gap-space-sm">
            <div className="min-w-0">
              <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
                Strongest Positive
              </div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-primary mt-space-xs tabular-nums">
                {strongestPos ? `+${strongestPos.r.toFixed(2)}` : 'UNAVAIL'}
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant truncate mt-space-xs">
                {strongestPos
                  ? `${strongestPos.x_label} ↔ ${strongestPos.y_label} (n=${strongestPos.n})`
                  : 'Awaiting n>=20 samples'}
              </div>
            </div>
            <div className="w-12 h-12 rounded-lg bg-surface-container-lowest flex items-center justify-center text-primary shrink-0">
              <span className="material-symbols-outlined text-[24px]">trending_up</span>
            </div>
          </div>
        </div>

        <div className="bg-surface-container rounded-xl overflow-hidden shadow-md">
          <div className="h-0.5 w-full bg-gradient-to-r from-error via-tertiary-container to-transparent" />
          <div className="p-space-md flex items-center justify-between gap-space-sm">
            <div className="min-w-0">
              <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
                Strongest Negative
              </div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-error mt-space-xs tabular-nums">
                {strongestNeg ? strongestNeg.r.toFixed(2) : 'UNAVAIL'}
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant truncate mt-space-xs">
                {strongestNeg ? `${strongestNeg.x_label} ↔ ${strongestNeg.y_label} (n=${strongestNeg.n}, L2)` : 'Correlation only (awaiting n>=20)'}
              </div>
            </div>
            <div className="w-12 h-12 rounded-lg bg-surface-container-lowest flex items-center justify-center text-error shrink-0">
              <span className="material-symbols-outlined text-[24px]">trending_down</span>
            </div>
          </div>
        </div>

        <div className="bg-surface-container rounded-xl overflow-hidden shadow-md">
          <div className="h-0.5 w-full bg-gradient-to-r from-error-container via-primary-container to-transparent" />
          <div className="p-space-md flex items-center justify-between gap-space-sm">
            <div className="min-w-0">
              <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
                Strong Couplings (|r|≥0.7)
              </div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-on-surface mt-space-xs tabular-nums">
                {liveConnected && liveCorrelations.length > 0 ? strongPairs.length : 'UNAVAIL'}{' '}
                <span className="font-badge-caps text-badge-caps bg-surface-container-high text-on-surface-variant px-space-sm py-space-xs rounded-full align-middle">
                  {strongPairs.length > 0 ? 'DETECTED' : 'NONE'}
                </span>
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant truncate mt-space-xs">
                Non-causal correlation only
              </div>
            </div>
            <div className="w-12 h-12 rounded-lg bg-surface-container-lowest flex items-center justify-center text-error shrink-0">
              <span className="material-symbols-outlined text-[24px]">warning</span>
            </div>
          </div>
        </div>

        <div className="bg-surface-container rounded-xl overflow-hidden shadow-md">
          <div className="h-0.5 w-full bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="p-space-md flex items-center justify-between gap-space-sm">
            <div className="min-w-0">
              <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant truncate">
                Statistical Evidence
              </div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-secondary mt-space-xs tabular-nums">
                {liveConnected && liveCorrelations.length > 0 ? `${liveCorrelations.length} PAIRS` : 'UNAVAIL'}
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant truncate mt-space-xs">
                Pearson r · Fisher-z 95% CI (autocorr unadj)
              </div>
            </div>
            <div className="w-12 h-12 rounded-lg bg-surface-container-lowest flex items-center justify-center text-secondary shrink-0">
              <span className="material-symbols-outlined text-[24px]">hub</span>
            </div>
          </div>
        </div>
      </section>

      {/* Main Asymmetric Bento Grid */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        {/* Correlation Matrix + Pairwise Inspector */}
        <div className="xl:col-span-7 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md flex-1">
            <div className="flex flex-wrap items-center justify-between gap-space-sm">
              <div>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Telemetry Correlation Matrix
                </h2>
                <p className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                  Click any cell to inspect pairwise regression &amp; lag profile
                </p>
              </div>
              <div className="flex items-center gap-space-sm">
                <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
                  {method === 'pearson' ? 'PEARSON R' : 'SPEARMAN ρ'}
                </span>
                <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                  CALCULATED
                </span>
              </div>
            </div>

            {/* Live Computed Correlation Pairs */}
            {liveCorrelations.length === 0 ? (
              <div className="bg-surface-container-lowest rounded-xl p-space-md font-mono-data text-mono-data text-on-surface-variant">
                UNAVAILABLE — No correlation pairs computed yet (requires n≥20 aligned samples in window).
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-xs font-mono-data text-mono-data">
                {liveCorrelations.map((pair, idx) => {
                  const isSelected = idx === selectedPairIdx;
                  const cVal = getCoeff(pair);
                  const pSign = cVal > 0 ? '+' : '';
                  return (
                    <button
                      key={`${pair.x_label}-${pair.y_label}`}
                      type="button"
                      onClick={() => setSelectedPairIdx(idx)}
                      className={`text-left rounded-lg p-space-sm transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-primary-container/20 ring-1 ring-primary-container'
                          : 'bg-surface-container-low hover:bg-surface-container-high'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-on-surface truncate">
                          {pair.x_label} ↔ {pair.y_label}
                        </span>
                        <span className={`font-bold tabular-nums ${cVal >= 0 ? 'text-primary' : 'text-error'}`}>
                          {coeffLabel}={pSign}
                          {cVal.toFixed(3)}
                        </span>
                      </div>
                      <div className="text-[11px] text-on-surface-variant mt-1">
                        n={pair.n}{pair.n_eff !== undefined ? ` (eff=${pair.n_eff})` : ''} · p {pair.p_value !== undefined && pair.p_value < 0.001 ? '< 0.001' : `= ${formatPValue(pair.p_value)}`} · CI95 [{pair.ci_low !== undefined ? pair.ci_low.toFixed(2) : '—'}, {pair.ci_high !== undefined ? pair.ci_high.toFixed(2) : '—'}]
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {/* Pairwise Inspector */}
            <div className="bg-surface-container-lowest rounded-xl p-space-md grid grid-cols-1 md:grid-cols-12 gap-space-md items-center mt-auto">
              <div className="md:col-span-12 flex flex-col gap-space-xs min-w-0">
                <span className="font-kpi-label text-kpi-label uppercase text-primary">
                  Selected Pairwise Inspector (Non-Causal)
                </span>
                <div className="font-panel-heading text-panel-heading text-on-surface truncate">
                  {activePair ? `${activePair.x_label} ↔ ${activePair.y_label}` : 'UNAVAILABLE'}
                </div>
                {activePair ? (
                  <div className="flex flex-wrap items-baseline gap-space-md mt-space-xs font-mono-data text-mono-data">
                    <span className="font-kpi-value text-kpi-value text-primary tabular-nums">
                      {coeffLabel}={activeVal >= 0 ? '+' : ''}
                      {activeVal.toFixed(3)}
                    </span>
                    <span className="text-on-surface-variant tabular-nums">
                      R² = {(activeVal * activeVal).toFixed(3)}
                    </span>
                    <span className="text-secondary tabular-nums">
                      p {activePair.p_value !== undefined && activePair.p_value < 0.001 ? '< 0.001' : `= ${formatPValue(activePair.p_value)}`} (n={activePair.n}{activePair.n_eff !== undefined ? `, eff=${activePair.n_eff}` : ''})
                    </span>
                    <span className="text-on-surface-variant tabular-nums">
                      95% CI [{activePair.ci_low !== undefined ? activePair.ci_low.toFixed(3) : '—'}, {activePair.ci_high !== undefined ? activePair.ci_high.toFixed(3) : '—'}]
                    </span>
                  </div>
                ) : (
                  <div className="font-mono-data text-mono-data text-on-surface-variant">
                    Awaiting real correlation pairs from /api/telemetry/correlations.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Automated Bottleneck Detection */}
        <div className="xl:col-span-5 bg-surface-container rounded-xl overflow-hidden shadow-md flex flex-col">
          <div className="h-0.5 w-full bg-gradient-to-r from-error via-tertiary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md flex-1">
            <div className="flex items-center justify-between gap-space-sm">
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Automated Bottleneck Detection
              </h2>
              <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                CALCULATED
              </span>
            </div>

              <div className="flex flex-col gap-space-sm">
                {strongPairs.length === 0 ? (
                  <div className="rounded-xl p-space-md bg-surface-container-low font-mono-data text-mono-data text-on-surface-variant">
                    No strong couplings (|r| ≥ 0.70) detected in current window.
                  </div>
                ) : (
                  strongPairs.map((p) => (
                    <div key={`${p.x_label}-${p.y_label}`} className="rounded-xl p-space-md bg-surface-container-low flex flex-col gap-space-xs">
                      <div className="flex items-center justify-between gap-space-sm">
                        <span className="font-panel-heading text-panel-heading text-on-surface truncate">
                          {p.x_label} ↔ {p.y_label}
                        </span>
                        <span className="font-mono-data text-mono-data text-primary">
                          r = {p.r >= 0 ? '+' : ''}{p.r.toFixed(3)}
                        </span>
                      </div>
                      <div className="font-mono-data text-mono-data text-on-surface-variant">
                        n={p.n} · p {p.p_value !== undefined && p.p_value < 0.001 ? '< 0.001' : `= ${formatPValue(p.p_value)}`} · CI95 [{p.ci_low !== undefined ? p.ci_low.toFixed(2) : '—'}, {p.ci_high !== undefined ? p.ci_high.toFixed(2) : '—'}]
                      </div>
                    </div>
                  ))
                )}
              </div>
          </div>
        </div>
      </section>

      {/* Bottom Section: Causal Dependency Graph + Lagged Cross-Correlation */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <div className="xl:col-span-7 bg-surface-container rounded-xl overflow-hidden shadow-md">
          <div className="h-0.5 w-full bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex flex-wrap items-center justify-between gap-space-sm">
              <div>
                <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                  Causal Dependency Graph (DAG)
                </h2>
                <p className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                  Directed root-cause propagation with Granger causality weights
                </p>
              </div>
              <span className="px-space-sm py-space-xs rounded-full bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
                NOT IMPLEMENTED
              </span>
            </div>

            <div className="bg-surface-container-lowest rounded-xl p-space-md font-mono-data text-mono-data text-on-surface-variant">
              {liveCorrMeta?.granger_reason ||
                'NOT IMPLEMENTED — Granger causality DAG requires stationary, evenly spaced series; only non-causal Pearson r / Spearman ρ with Bartlett-adjusted CI are reported.'}
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 bg-surface-container rounded-xl overflow-hidden shadow-md">
          <div className="h-0.5 w-full bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="p-space-lg flex flex-col gap-space-md">
            <div className="flex items-center justify-between gap-space-sm">
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Lagged Cross-Correlation
              </h2>
              <span className="font-mono-data text-mono-data text-primary">
                {activePair && activePair.best_lag_sec !== undefined ? 'CALCULATED (±60s)' : 'PENDING'}
              </span>
            </div>
            {activePair && activePair.best_lag_sec !== undefined ? (
              <div className="bg-surface-container-lowest rounded-xl p-space-md flex flex-col gap-2 font-mono-data text-mono-data">
                <div className="text-on-surface font-semibold">
                  {activePair.x_label} ↔ {activePair.y_label}
                </div>
                <div className="flex flex-wrap gap-4 text-on-surface-variant">
                  <span>Best lag: <strong className="text-primary">{activePair.best_lag_sec >= 0 ? `+${activePair.best_lag_sec}` : activePair.best_lag_sec}s</strong></span>
                  <span>Peak r: <strong className="text-primary">{activePair.best_lag_r !== undefined ? activePair.best_lag_r.toFixed(3) : '—'}</strong></span>
                </div>
                <div className="text-[11px] text-on-surface-variant">
                  Positive lag indicates X leads Y in observation time (non-causal).
                </div>
              </div>
            ) : (
              <div className="bg-surface-container-lowest rounded-xl p-space-md font-mono-data text-mono-data text-on-surface-variant">
                Awaiting backend lagged cross-correlation metrics (requires upgraded collector).
              </div>
            )}
          </div>
        </div>
      </section>
    </div>
  );
};
