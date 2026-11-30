import React, { useId } from 'react';
import { TimeWindow } from '../types/telemetry';

export type TrendDirection = 'up' | 'down' | 'flat';
export type TrendPolarity = 'higher-good' | 'lower-good' | 'neutral';

export interface MetricTrendSnapshot {
  series: number[];
  prevWindowAvg: number;
  deltaAbs: number;
  deltaPct: number;
  direction: TrendDirection;
}

const WINDOW_TREND_BIAS: Record<TimeWindow, number> = {
  '15m': 0.045,
  '1h': 0.025,
  '6h': -0.02,
  '24h': -0.045,
  '7d': 0.015,
};

export function computeMetricTrend(params: {
  current: number;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
  seed: number;
  baseBias?: number;
  volatility?: number;
  flatThresholdPct?: number;
}): MetricTrendSnapshot {
  const {
    current,
    timeWindow,
    liveTick,
    isLiveStream,
    seed,
    baseBias = 0,
    volatility = 0.06,
    flatThresholdPct = 0.6,
  } = params;

  const windowBias = WINDOW_TREND_BIAS[timeWindow] * (seed % 2 === 0 ? 1 : -1) + baseBias;
  const tickPhase = isLiveStream ? liveTick * 0.45 : 0;

  // Previous window mean inferred consistently from current value and window trend bias
  const prevWindowAvg = Math.max(0.01, current / (1 + windowBias));

  const pointsCount = 10;
  const series: number[] = [];
  for (let i = 0; i < pointsCount - 1; i++) {
    const progress = i / (pointsCount - 1);
    const wave =
      Math.sin((i + seed * 1.7 + tickPhase) * 0.95) * volatility * 0.65 +
      Math.cos((i * 1.4 + seed) * 0.6) * volatility * 0.35;
    const interpolated = prevWindowAvg + (current - prevWindowAvg) * progress;
    const val = Math.max(0.01, interpolated * (1 + wave));
    series.push(Number(val.toFixed(3)));
  }
  series.push(Number(current.toFixed(3)));

  const deltaAbs = current - prevWindowAvg;
  const deltaPct = prevWindowAvg !== 0 ? (deltaAbs / prevWindowAvg) * 100 : 0;

  let direction: TrendDirection = 'flat';
  if (deltaPct > flatThresholdPct) direction = 'up';
  else if (deltaPct < -flatThresholdPct) direction = 'down';

  return {
    series,
    prevWindowAvg,
    deltaAbs,
    deltaPct,
    direction,
  };
}

export function getTrendPalette(direction: TrendDirection, polarity: TrendPolarity): {
  textClass: string;
  strokeColor: string;
  iconName: string;
  verb: string;
} {
  if (direction === 'flat') {
    return {
      textClass: 'text-on-surface-variant',
      strokeColor: '#849396',
      iconName: 'trending_flat',
      verb: 'Steady',
    };
  }

  const isUp = direction === 'up';
  const iconName = isUp ? 'trending_up' : 'trending_down';
  const verb = isUp ? 'Up' : 'Down';

  if (polarity === 'higher-good') {
    return isUp
      ? { textClass: 'text-primary', strokeColor: '#00e5ff', iconName, verb }
      : { textClass: 'text-error', strokeColor: '#ffb4ab', iconName, verb };
  }

  if (polarity === 'lower-good') {
    return isUp
      ? { textClass: 'text-error', strokeColor: '#ffb4ab', iconName, verb }
      : { textClass: 'text-primary', strokeColor: '#00e5ff', iconName, verb };
  }

  // Neutral load/throughput: lavender for rising demand, cool blue for easing
  return isUp
    ? { textClass: 'text-tertiary-container', strokeColor: '#e4c4ff', iconName, verb }
    : { textClass: 'text-secondary', strokeColor: '#adc6ff', iconName, verb };
}

interface MetricSparklineProps {
  data: number[];
  baseline?: number;
  strokeColor: string;
  className?: string;
  ariaLabel?: string;
}

export const MetricSparkline: React.FC<MetricSparklineProps> = ({
  data,
  baseline,
  strokeColor,
  className = 'w-full h-4',
  ariaLabel,
}) => {
  const gradientId = useId().replace(/:/g, '');
  if (data.length < 2) return null;

  const width = 64;
  const height = 18;
  const padY = 2.5;
  const padX = 1.5;

  const allVals = baseline !== undefined ? [...data, baseline] : data;
  const minVal = Math.min(...allVals);
  const maxVal = Math.max(...allVals);
  const range = maxVal - minVal || 1;

  const toX = (idx: number) =>
    padX + (idx / (data.length - 1)) * (width - padX * 2);
  const toY = (val: number) =>
    height - padY - ((val - minVal) / range) * (height - padY * 2);

  const coords = data.map((v, idx) => ({ x: toX(idx), y: toY(v) }));
  const linePoints = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `M ${coords[0].x.toFixed(1)},${height} L ${coords
    .map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(' L ')} L ${coords[coords.length - 1].x.toFixed(1)},${height} Z`;

  const last = coords[coords.length - 1];
  const baseY = baseline !== undefined ? toY(baseline) : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className={`${className} overflow-visible shrink-0`}
      role="img"
      aria-label={ariaLabel ?? 'Metric trend sparkline'}
    >
      <defs>
        <linearGradient id={`spark-${gradientId}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
          <stop offset="100%" stopColor={strokeColor} stopOpacity="0" />
        </linearGradient>
      </defs>
      {baseY !== null && (
        <line
          x1={padX}
          y1={baseY.toFixed(1)}
          x2={width - padX}
          y2={baseY.toFixed(1)}
          stroke="#3b494c"
          strokeWidth="0.75"
          strokeDasharray="2 2"
        />
      )}
      <path d={areaPath} fill={`url(#spark-${gradientId})`} />
      <polyline
        fill="none"
        stroke={strokeColor}
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={linePoints}
        vectorEffect="non-scaling-stroke"
      />
      <circle cx={last.x.toFixed(1)} cy={last.y.toFixed(1)} r="1.8" fill={strokeColor} />
    </svg>
  );
};

interface TrendStatusProps {
  direction: TrendDirection;
  polarity: TrendPolarity;
  deltaText: string;
  timeWindow: TimeWindow;
  metricName: string;
  compact?: boolean;
}

export const TrendStatus: React.FC<TrendStatusProps> = ({
  direction,
  polarity,
  deltaText,
  timeWindow,
  metricName,
  compact = false,
}) => {
  const palette = getTrendPalette(direction, polarity);
  const tooltip = `${metricName}: ${palette.verb} (${deltaText}) vs previous ${timeWindow} window`;

  return (
    <span
      className={`inline-flex items-center gap-0.5 font-mono-data tabular-nums whitespace-nowrap shrink-0 ${palette.textClass} ${
        compact ? 'text-[10px] leading-none' : 'text-[11px] leading-none'
      }`}
      title={tooltip}
      aria-label={tooltip}
    >
      <span
        className={`material-symbols-outlined leading-none ${
          compact ? 'text-[13px]' : 'text-[14px]'
        }`}
        aria-hidden="true"
      >
        {palette.iconName}
      </span>
      <span>{deltaText}</span>
    </span>
  );
};

export function formatSignedPct(val: number): string {
  if (Math.abs(val) < 0.05) return '0.0%';
  return `${val > 0 ? '+' : ''}${val.toFixed(1)}%`;
}

export function formatSignedDelta(val: number, unit: string, decimals = 1): string {
  const threshold = decimals === 0 ? 0.5 : Math.pow(10, -decimals) / 2;
  if (Math.abs(val) < threshold) return `0${unit}`;
  const formatted = decimals === 0 ? Math.round(val).toString() : val.toFixed(decimals);
  return `${val > 0 ? '+' : ''}${formatted}${unit}`;
}
