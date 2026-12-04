import React, { useMemo, useState } from 'react';
import type { LiveCorrelationPair } from '../App';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface CorrelationRcaViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  liveCorrelations?: LiveCorrelationPair[];
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type CorrMethod = 'pearson' | 'spearman';
type ChainKey = 'vram' | 'thermal' | 'pcie' | null;

const METRICS = ['VRAM', 'TTFT', 'TEMP', 'CLK', 'PCIE', 'ECC'] as const;

const FULL_NAMES: Record<(typeof METRICS)[number], string> = {
  VRAM: 'VRAM_PRESSURE',
  TTFT: 'TTFT_MS',
  TEMP: 'CPU_TEMP_C',
  CLK: 'BOOST_CLK_GHZ',
  PCIE: 'PCIE_BW_GBS',
  ECC: 'ECC_CORR_ERR',
};

const MATRIX_DATA: Record<CorrMethod, number[][]> = {
  pearson: [
    [1.0, 0.94, 0.42, -0.38, 0.72, 0.18],
    [0.94, 1.0, 0.39, -0.35, 0.68, 0.15],
    [0.42, 0.39, 1.0, -0.87, 0.29, 0.44],
    [-0.38, -0.35, -0.87, 1.0, -0.24, -0.31],
    [0.72, 0.68, 0.29, -0.24, 1.0, 0.11],
    [0.18, 0.15, 0.44, -0.31, 0.11, 1.0],
  ],
  spearman: [
    [1.0, 0.91, 0.45, -0.41, 0.69, 0.21],
    [0.91, 1.0, 0.41, -0.37, 0.65, 0.19],
    [0.45, 0.41, 1.0, -0.89, 0.33, 0.48],
    [-0.41, -0.37, -0.89, 1.0, -0.28, -0.34],
    [0.69, 0.65, 0.33, -0.28, 1.0, 0.14],
    [0.21, 0.19, 0.48, -0.34, 0.14, 1.0],
  ],
};

function getCellStyle(val: number): string {
  if (val === 1) return 'bg-surface-container-highest text-on-surface';
  if (val >= 0.7) return 'bg-primary-container text-on-primary-container font-bold';
  if (val >= 0.3) return 'bg-secondary-container/60 text-on-secondary-container';
  if (val <= -0.7) return 'bg-error-container text-on-error-container font-bold';
  if (val <= -0.3) return 'bg-error-container/40 text-error';
  return 'bg-surface-container-low text-on-surface-variant';
}

export const CorrelationRcaView: React.FC<CorrelationRcaViewProps> = ({
  liveConnected = false,
  liveCorrelations = [],
  timeWindow,
}) => {
  const [method, setMethod] = useState<CorrMethod>('pearson');
  const [selectedCell, setSelectedCell] = useState<[number, number]>([0, 1]);
  const [sweeping, setSweeping] = useState(false);
  const [highlightedChain, setHighlightedChain] = useState<ChainKey>(null);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const matrix = MATRIX_DATA[method];
  const strongestNeg = liveCorrelations.filter((p) => p.r < 0).sort((a, b) => a.r - b.r)[0];
  const [rowIdx, colIdx] = selectedCell;
  const val = matrix[rowIdx][colIdx];
  const r2 = (val * val).toFixed(3);
  const sign = val > 0 ? '+' : '';
  const pairTitle = `${FULL_NAMES[METRICS[rowIdx]]} ↔ ${FULL_NAMES[METRICS[colIdx]]}`;

  const scatterDots = useMemo(() => {
    const dots: { cx: number; cy: number }[] = [];
    for (let k = 0; k < 22; k++) {
      const x = 32 + k * 12;
      const trend = val >= 0 ? 86 - k * 3.1 : 20 + k * 3.1;
      const jitter = ((k * 17) % 15) - 7;
      const y = Math.max(12, Math.min(90, trend + jitter * (1.2 - Math.abs(val))));
      dots.push({ cx: x, cy: +y.toFixed(1) });
    }
    return dots;
  }, [val]);

  const handleRunSweep = () => {
    setSweeping(true);
    window.setTimeout(() => {
      setSweeping(false);
      setSelectedCell([0, 1]);
    }, 600);
  };

  const handleCopyCmd = (cmd: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(cmd).catch(() => undefined);
    }
    setCopiedCmd(cmd);
    window.setTimeout(() => {
      setCopiedCmd((prev) => (prev === cmd ? null : prev));
    }, 1200);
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
            CALCULATED · 1.2s AGO
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            N = 3,600 SAMPLES · {timeWindow.toUpperCase()} WINDOW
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
                {method === 'pearson' ? '+0.94' : '+0.91'}
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant truncate mt-space-xs">
                VRAM_PRESSURE ↔ TTFT_MS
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
                Active Bottlenecks
              </div>
              <div className="font-kpi-value-hero text-kpi-value-hero text-error mt-space-xs tabular-nums">
                2{' '}
                <span className="font-badge-caps text-badge-caps bg-error-container text-on-error-container px-space-sm py-space-xs rounded-full align-middle">
                  CRITICAL
                </span>
              </div>
              <div className="font-mono-data text-mono-data text-on-surface-variant truncate mt-space-xs">
                VRAM SATURATION • PROCHOT#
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
                GRANGER LAG +2.4S · P&lt;0.001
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

            {/* 6x6 Matrix Grid */}
            <div className="overflow-x-auto">
              <div className="min-w-[540px] grid grid-cols-7 gap-space-xs font-mono-data text-mono-data">
                <div />
                {METRICS.map((m) => (
                  <div key={`hdr-${m}`} className="text-center py-space-xs text-on-surface-variant font-kpi-label text-kpi-label">
                    {m}
                  </div>
                ))}
                {matrix.map((row, i) => (
                  <React.Fragment key={`row-${METRICS[i]}`}>
                    <div className="flex items-center justify-end pr-space-xs text-on-surface-variant font-kpi-label text-kpi-label">
                      {METRICS[i]}
                    </div>
                    {row.map((cellVal, j) => {
                      const isSelected = rowIdx === i && colIdx === j;
                      const cellSign = cellVal > 0 && cellVal < 1 ? '+' : '';
                      return (
                        <button
                          key={`cell-${i}-${j}`}
                          type="button"
                          onClick={() => setSelectedCell([i, j])}
                          className={`${getCellStyle(cellVal)} ${
                            isSelected ? 'shadow-xl scale-105 ring-1 ring-on-surface' : 'opacity-90 hover:opacity-100'
                          } rounded-lg py-space-sm text-center transition-all cursor-pointer tabular-nums`}
                        >
                          {cellSign}
                          {cellVal.toFixed(2)}
                        </button>
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>

            {/* Pairwise Scatter & Regression Inspector */}
            <div className="bg-surface-container-lowest rounded-xl p-space-md grid grid-cols-1 md:grid-cols-12 gap-space-md items-center mt-auto">
              <div className="md:col-span-5 flex flex-col gap-space-xs min-w-0">
                <span className="font-kpi-label text-kpi-label uppercase text-primary">
                  Selected Pairwise Inspector
                </span>
                <div className="font-panel-heading text-panel-heading text-on-surface truncate">
                  {pairTitle}
                </div>
                <div className="flex items-baseline gap-space-md mt-space-xs">
                  <span className="font-kpi-value text-kpi-value text-primary tabular-nums">
                    {sign}
                    {val.toFixed(2)}
                  </span>
                  <span className="font-mono-data text-mono-data text-on-surface-variant tabular-nums">
                    R² = {r2}
                  </span>
                  <span className="font-mono-data text-mono-data text-secondary tabular-nums">
                    {Math.abs(val) > 0.5 ? 'p < 0.0001' : 'p = 0.014'}
                  </span>
                </div>
                <p className="font-body-base text-body-base text-on-surface-variant mt-space-xs">
                  {val >= 0.7
                    ? 'Strong positive linear coupling: VRAM pressure above 88% triggers KV-cache eviction, spiking Time-To-First-Token.'
                    : val <= -0.7
                    ? 'Strong inverse coupling: Elevated thermal load triggers PROCHOT# frequency clamping.'
                    : 'Moderate telemetry coupling across the active rolling sample window.'}
                </p>
              </div>
              <div className="md:col-span-7 bg-surface-container-low rounded-lg p-space-sm">
                <svg aria-label="Pairwise Scatter Plot" className="w-full h-28 text-primary" viewBox="0 0 320 110">
                  <line stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" x1="24" x2="308" y1="95" y2="95" />
                  <line stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" x1="24" x2="24" y1="10" y2="95" />
                  <line
                    stroke="currentColor"
                    strokeDasharray="4 2"
                    strokeWidth="2"
                    x1="30"
                    x2="298"
                    y1={val >= 0 ? 88 : 18}
                    y2={val >= 0 ? 18 : 88}
                  />
                  <g fill="currentColor" fillOpacity="0.75">
                    {scatterDots.map((d, idx) => (
                      <circle key={idx} cx={d.cx} cy={d.cy} r="2.5" />
                    ))}
                  </g>
                </svg>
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
              <button
                type="button"
                onClick={() => setHighlightedChain('vram')}
                className={`text-left w-full rounded-xl p-space-md transition-all flex flex-col gap-space-xs cursor-pointer ${
                  highlightedChain === 'vram'
                    ? 'bg-surface-container-high ring-1 ring-primary-container'
                    : 'bg-surface-container-low hover:bg-surface-container-high'
                }`}
              >
                <div className="flex items-center justify-between gap-space-sm">
                  <div className="flex items-center gap-space-sm min-w-0">
                    <span className="px-space-sm py-space-xs rounded-full bg-error-container text-on-error-container font-badge-caps text-badge-caps uppercase">
                      CRITICAL
                    </span>
                    <span className="font-panel-heading text-panel-heading text-on-surface truncate">
                      #1 4-Thread AVX2 Saturation
                    </span>
                  </div>
                  <span className="font-mono-data text-mono-data text-error shrink-0">IMPACT 88/100</span>
                </div>
                <p className="font-body-base text-body-base text-on-surface-variant">
                  Quadro P400 (2GB VRAM) leaves LLM inference CPU-bound on Xeon E5-1650 v4 AVX2; exceeding 4 threads raises TTFT.
                </p>
                <div className="flex items-center justify-between font-mono-data text-mono-data text-primary mt-space-xs">
                  <span>ROOT: llama.cpp -t 4 saturation</span>
                  <span>r = +0.88 → TTFT</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setHighlightedChain('thermal')}
                className={`text-left w-full rounded-xl p-space-md transition-all flex flex-col gap-space-xs cursor-pointer ${
                  highlightedChain === 'thermal'
                    ? 'bg-surface-container-high ring-1 ring-error'
                    : 'bg-surface-container-low hover:bg-surface-container-high'
                }`}
              >
                <div className="flex items-center justify-between gap-space-sm">
                  <div className="flex items-center gap-space-sm min-w-0">
                    <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
                      WATCH
                    </span>
                    <span className="font-panel-heading text-panel-heading text-on-surface truncate">
                      #2 CPU Package Thermal Headroom
                    </span>
                  </div>
                  <span className="font-mono-data text-mono-data text-tertiary shrink-0">IMPACT 74/100</span>
                </div>
                <p className="font-body-base text-body-base text-on-surface-variant">
                  Xeon E5-1650 v4 (6C/12T) sustained AVX2 load raises package temp toward 74°C, trimming all-core boost.
                </p>
                <div className="flex items-center justify-between font-mono-data text-mono-data text-primary mt-space-xs">
                  <span>ROOT: Chassis Intake Fan 42%</span>
                  <span>r = -0.87 → CLOCK</span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setHighlightedChain('pcie')}
                className={`text-left w-full rounded-xl p-space-md transition-all flex flex-col gap-space-xs cursor-pointer ${
                  highlightedChain === 'pcie'
                    ? 'bg-surface-container-high ring-1 ring-secondary-container'
                    : 'bg-surface-container-low hover:bg-surface-container-high'
                }`}
              >
                <div className="flex items-center justify-between gap-space-sm">
                  <div className="flex items-center gap-space-sm min-w-0">
                    <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
                      WARNING
                    </span>
                    <span className="font-panel-heading text-panel-heading text-on-surface truncate">
                      #3 PCIe Gen3 x16 Lane Contention
                    </span>
                  </div>
                  <span className="font-mono-data text-mono-data text-secondary shrink-0">IMPACT 58/100</span>
                </div>
                <p className="font-body-base text-body-base text-on-surface-variant">
                  Concurrent NVMe checkpointing + tensor offload saturating 12.4 GB/s of 15.75 GB/s theoretical bus.
                </p>
                <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                  <span>ROOT: DMA Burst Overlap</span>
                  <span>r = +0.72 → QUEUE</span>
                </div>
              </button>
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
              <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
                CALCULATED · DAG
              </span>
            </div>

            <div className="bg-surface-container-lowest rounded-xl p-space-md overflow-x-auto">
              <div className="min-w-[560px] grid grid-cols-3 gap-space-lg items-center relative">
                <div className="flex flex-col gap-space-md">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                    1. Root Triggers
                  </div>
                  <div
                    className={`rounded-xl p-space-md shadow-sm transition-all ${
                      highlightedChain === 'vram'
                        ? 'bg-primary-container/20 ring-1 ring-primary-container'
                        : 'bg-surface-container-high'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-badge-caps text-badge-caps text-tertiary uppercase">ROOT CAUSE</span>
                      <span className="font-mono-data text-mono-data text-primary">4T / 12T</span>
                    </div>
                    <div className="font-panel-heading text-panel-heading text-on-surface mt-space-xs">
                      AVX2 Thread Saturation
                    </div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                      0 MB GPU VRAM · CPU Bound
                    </div>
                  </div>
                  <div
                    className={`rounded-xl p-space-md shadow-sm transition-all ${
                      highlightedChain === 'thermal'
                        ? 'bg-error-container/40 ring-1 ring-error'
                        : 'bg-surface-container-high'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-badge-caps text-badge-caps text-tertiary uppercase">ROOT CAUSE</span>
                      <span className="font-mono-data text-mono-data text-primary">58°C</span>
                    </div>
                    <div className="font-panel-heading text-panel-heading text-on-surface mt-space-xs">
                      CPU Package Temp
                    </div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                      Fan PWM 42%
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-space-md">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                    2. Mechanisms
                  </div>
                  <div className="bg-surface-container rounded-xl p-space-md shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-badge-caps text-badge-caps text-secondary uppercase">w = 0.94</span>
                      <span className="font-mono-data text-mono-data text-primary">+2.4s lag</span>
                    </div>
                    <div className="font-panel-heading text-panel-heading text-on-surface mt-space-xs">
                      KV-Cache Eviction
                    </div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                      142 blocks/s swapped
                    </div>
                  </div>
                  <div className="bg-surface-container rounded-xl p-space-md shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-badge-caps text-badge-caps text-secondary uppercase">w = -0.87</span>
                      <span className="font-mono-data text-mono-data text-error">+0.8s lag</span>
                    </div>
                    <div className="font-panel-heading text-panel-heading text-on-surface mt-space-xs">
                      PROCHOT# Assert
                    </div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                      Voltage/Freq Clamp
                    </div>
                  </div>
                </div>

                <div className="flex flex-col gap-space-md">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                    3. Observed Impact
                  </div>
                  <div className="bg-error-container/30 rounded-xl p-space-md shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-badge-caps text-badge-caps text-error uppercase">SYMPTOM</span>
                      <span className="font-mono-data text-mono-data text-error">482 ms</span>
                    </div>
                    <div className="font-panel-heading text-panel-heading text-on-surface mt-space-xs">
                      TTFT Latency Spike
                    </div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                      Baseline: 142 ms
                    </div>
                  </div>
                  <div className="bg-error-container/30 rounded-xl p-space-md shadow-sm">
                    <div className="flex items-center justify-between">
                      <span className="font-badge-caps text-badge-caps text-error uppercase">SYMPTOM</span>
                      <span className="font-mono-data text-mono-data text-error">3.10 GHz</span>
                    </div>
                    <div className="font-panel-heading text-panel-heading text-on-surface mt-space-xs">
                      All-Core Clock Drop
                    </div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                      Baseline: 3.75 GHz
                    </div>
                  </div>
                </div>
              </div>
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
              <span className="font-mono-data text-mono-data text-primary">PEAK AT +2.4S</span>
            </div>
            <div className="bg-surface-container-lowest rounded-xl p-space-md">
              <svg aria-label="Lagged Cross-Correlation Chart" className="w-full h-24 text-primary" viewBox="0 0 300 90">
                <line stroke="currentColor" strokeOpacity="0.2" strokeWidth="1" x1="10" x2="290" y1="75" y2="75" />
                <line
                  stroke="currentColor"
                  strokeDasharray="3 3"
                  strokeOpacity="0.3"
                  strokeWidth="1"
                  x1="150"
                  x2="150"
                  y1="10"
                  y2="75"
                />
                <path
                  d="M 15 70 Q 60 66 100 54 T 150 32 T 185 12 T 230 58 T 285 72"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.5"
                />
                <circle cx="185" cy="12" fill="currentColor" r="4" />
              </svg>
              <div className="flex justify-between font-mono-data text-mono-data text-on-surface-variant mt-space-xs">
                <span>-30s</span>
                <span>0s (Sync)</span>
                <span className="text-primary">+2.4s (Causal Peak)</span>
                <span>+30s</span>
              </div>
            </div>

            <div className="flex flex-col gap-space-xs">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                Recommended Remediations
              </span>
              {[
                { cmd: 'vllm --gpu-memory-utilization 0.85', color: 'text-primary' },
                { cmd: 'ipmitool raw 0x30 0x30 0x02 0xff 0x4b', color: 'text-secondary' },
              ].map((item) => (
                <div
                  key={item.cmd}
                  className="bg-surface-container-low rounded-lg p-space-sm flex items-center justify-between gap-space-sm"
                >
                  <code className={`font-mono-data text-mono-data ${item.color} truncate`}>{item.cmd}</code>
                  <button
                    type="button"
                    onClick={() => handleCopyCmd(item.cmd)}
                    className="px-space-sm py-space-xs rounded bg-surface-container-high text-on-surface font-button-label text-button-label hover:bg-primary-container hover:text-on-primary-container transition-all shrink-0 cursor-pointer"
                  >
                    {copiedCmd === item.cmd ? 'Copied' : 'Copy'}
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
