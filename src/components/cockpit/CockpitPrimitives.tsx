import React, { useId } from 'react';
import { MetricSparkline, TrendDirection, TrendPolarity, TrendStatus } from '../MetricTrend';
import { TimeWindow } from '../../types/telemetry';

interface CockpitPanelProps {
  code: string;
  title: string;
  icon: string;
  accent?: 'cyan' | 'violet' | 'blue' | 'error';
  colSpanClass?: string;
  onDrillDown?: () => void;
  drillLabel?: string;
  headerRight?: React.ReactNode;
  inactive?: boolean;
  children: React.ReactNode;
  id?: string;
}

const ACCENT_BAR: Record<NonNullable<CockpitPanelProps['accent']>, string> = {
  cyan: 'from-primary-container via-secondary-container/70 to-transparent',
  violet: 'from-tertiary-container via-primary-container/70 to-transparent',
  blue: 'from-secondary-container via-primary-container/70 to-transparent',
  error: 'from-error via-tertiary-container/70 to-transparent',
};

const ACCENT_ICON: Record<NonNullable<CockpitPanelProps['accent']>, string> = {
  cyan: 'text-primary-container',
  violet: 'text-tertiary-container',
  blue: 'text-secondary',
  error: 'text-error',
};

export const CockpitPanel: React.FC<CockpitPanelProps> = ({
  code,
  title,
  icon,
  accent = 'cyan',
  colSpanClass = '',
  onDrillDown,
  drillLabel = 'Inspect',
  headerRight,
  inactive = false,
  children,
  id,
}) => {
  return (
    <section
      id={id}
      className={`${colSpanClass} relative bg-surface-container/95 rounded-xl border border-outline-variant/25 shadow-[0_8px_24px_rgba(0,0,0,0.38),inset_0_1px_0_rgba(195,245,255,0.06)] flex flex-col justify-between overflow-visible transition-colors hover:border-primary-container/35 ${
        inactive ? 'opacity-45 grayscale' : ''
      }`}
    >
      {/* Top 3D cybernetic edge highlight */}
      <div className={`h-[2px] w-full rounded-t-xl bg-gradient-to-r ${ACCENT_BAR[accent]}`} />

      <div className="px-2.5 pt-2 pb-2.5 flex flex-col gap-2 flex-1 min-w-0">
        <div className="flex items-center justify-between gap-1.5 min-h-[20px]">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className={`material-symbols-outlined text-[15px] shrink-0 ${ACCENT_ICON[accent]}`}>
              {icon}
            </span>
            <h2 className="font-panel-heading text-[11.5px] leading-none tracking-[0.05em] uppercase text-on-surface truncate">
              <span className="text-on-surface-variant mr-1">{code}</span>
              {title}
            </h2>
            {inactive && (
              <span className="px-1 py-0.5 rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-[8px] uppercase shrink-0">
                INACTIVE
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {headerRight}
            {onDrillDown && (
              <button
                type="button"
                onClick={onDrillDown}
                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-surface-container-high/90 hover:bg-primary-container hover:text-on-primary-container text-primary font-badge-caps text-[9.5px] uppercase transition-colors cursor-pointer whitespace-nowrap"
                title={`Open full ${title} diagnostics`}
              >
                <span>{drillLabel}</span>
                <span className="material-symbols-outlined text-[11px]">arrow_outward</span>
              </button>
            )}
          </div>
        </div>

        <div className="flex-1 flex flex-col gap-1.5 min-w-0">{children}</div>
      </div>
    </section>
  );
};

interface HoverDetailPanelProps {
  title: string;
  rows: { label: string; value: string; tone?: 'primary' | 'error' | 'tertiary' | 'muted' }[];
  align?: 'left' | 'right' | 'center';
  children: React.ReactNode;
  className?: string;
}

export const HoverDetailPanel: React.FC<HoverDetailPanelProps> = ({
  title,
  rows,
  align = 'center',
  children,
  className = '',
}) => {
  const alignClass =
    align === 'left'
      ? 'left-0'
      : align === 'right'
      ? 'right-0'
      : 'left-1/2 -translate-x-1/2';

  return (
    <div className={`relative group/hover ${className}`}>
      {children}
      <div
        role="tooltip"
        className={`pointer-events-none opacity-0 scale-95 group-hover/hover:opacity-100 group-hover/hover:scale-100 group-focus-within/hover:opacity-100 group-focus-within/hover:scale-100 transition-all duration-150 absolute bottom-full ${alignClass} mb-1.5 z-50 w-48 rounded-lg bg-surface-container-lowest/98 backdrop-blur-xl border border-primary-container/35 shadow-[0_12px_28px_rgba(0,0,0,0.65)] p-2`}
      >
        <div className="font-kpi-label text-[9.5px] uppercase text-primary pb-1 mb-1 border-b border-outline-variant/25 truncate">
          {title}
        </div>
        <div className="flex flex-col gap-0.5">
          {rows.map((r) => (
            <div key={r.label} className="flex items-center justify-between gap-2 font-mono-data text-[10px]">
              <span className="text-on-surface-variant truncate">{r.label}</span>
              <span
                className={`tabular-nums shrink-0 ${
                  r.tone === 'error'
                    ? 'text-error'
                    : r.tone === 'primary'
                    ? 'text-primary'
                    : r.tone === 'tertiary'
                    ? 'text-tertiary-container'
                    : 'text-on-surface'
                }`}
              >
                {r.value}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};

interface MicroKpiCardProps {
  label: string;
  value: string | number;
  unit?: string;
  valueColor?: string;
  sublabel?: string;
  sparkData?: number[];
  sparkBaseline?: number;
  sparkColor?: string;
  trend?: {
    direction: TrendDirection;
    polarity: TrendPolarity;
    deltaText: string;
    timeWindow: TimeWindow;
    metricName: string;
  };
  hoverDetail?: {
    title: string;
    rows: { label: string; value: string; tone?: 'primary' | 'error' | 'tertiary' | 'muted' }[];
  };
}

export const MicroKpiCard: React.FC<MicroKpiCardProps> = ({
  label,
  value,
  unit,
  valueColor = 'text-on-surface',
  sublabel,
  sparkData,
  sparkBaseline,
  sparkColor = '#00e5ff',
  trend,
  hoverDetail,
}) => {
  const card = (
    <div className="bg-surface-container-lowest/90 rounded-lg px-2 py-1.5 border border-outline-variant/15 hover:border-primary-container/30 transition-colors flex flex-col justify-between gap-0.5 min-w-0 h-full">
      <div className="flex items-center justify-between gap-1">
        <span className="font-kpi-label text-[9px] uppercase text-on-surface-variant truncate">{label}</span>
        {trend && (
          <TrendStatus
            direction={trend.direction}
            polarity={trend.polarity}
            deltaText={trend.deltaText}
            timeWindow={trend.timeWindow}
            metricName={trend.metricName}
            compact
          />
        )}
      </div>

      <div className="flex items-baseline justify-between gap-1">
        <span className={`font-kpi-value text-[15px] leading-[18px] tabular-nums ${valueColor} truncate`}>
          {value}
          {unit && <span className="font-mono-data text-[10px] text-on-surface-variant ml-0.5">{unit}</span>}
        </span>
      </div>

      {sparkData && sparkData.length >= 2 && (
        <MetricSparkline
          data={sparkData}
          baseline={sparkBaseline}
          strokeColor={sparkColor}
          className="w-full h-3"
          ariaLabel={`${label} trend sparkline`}
        />
      )}

      {sublabel && (
        <span className="font-mono-data text-[9px] leading-none text-on-surface-variant truncate">{sublabel}</span>
      )}
    </div>
  );

  if (hoverDetail) {
    return (
      <HoverDetailPanel title={hoverDetail.title} rows={hoverDetail.rows} className="h-full">
        {card}
      </HoverDetailPanel>
    );
  }
  return card;
};

interface CircularGaugeProps {
  value: number;
  max?: number;
  label: string;
  sublabel?: string;
  size?: number;
  strokeColor?: string;
  valueText?: string;
}

export const CircularGauge: React.FC<CircularGaugeProps> = ({
  value,
  max = 100,
  label,
  sublabel,
  size = 54,
  strokeColor = '#00e5ff',
  valueText,
}) => {
  const gradId = useId().replace(/:/g, '');
  const pct = Math.min(100, Math.max(0, (value / max) * 100));
  const r = 16;
  const circ = 2 * Math.PI * r;
  const offset = +(circ * (1 - pct / 100)).toFixed(2);

  return (
    <div className="flex flex-col items-center justify-center shrink-0">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg className="-rotate-90 w-full h-full" viewBox="0 0 40 40" role="img" aria-label={`${label}: ${pct.toFixed(0)}%`}>
          <defs>
            <linearGradient id={`cg-${gradId}`} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor={strokeColor} />
              <stop offset="100%" stopColor="#0566d9" />
            </linearGradient>
          </defs>
          <circle cx="20" cy="20" r={r} fill="none" stroke="#232a3a" strokeWidth="3.5" />
          <circle
            cx="20"
            cy="20"
            r={r}
            fill="none"
            stroke={`url(#cg-${gradId})`}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={circ}
            strokeDashoffset={offset}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className="font-mono-data text-[11px] leading-none text-on-surface font-bold tabular-nums">
            {valueText ?? `${Math.round(pct)}%`}
          </span>
          <span className="font-kpi-label text-[7.5px] leading-none text-on-surface-variant uppercase mt-0.5">
            {label}
          </span>
        </div>
      </div>
      {sublabel && <span className="font-mono-data text-[9px] text-on-surface-variant mt-0.5 truncate">{sublabel}</span>}
    </div>
  );
};

interface SegmentedStatusBarProps {
  percent: number;
  segments?: number;
  label?: string;
  rightText?: string;
  tone?: 'cyan' | 'violet' | 'blue' | 'auto';
}

export const SegmentedStatusBar: React.FC<SegmentedStatusBarProps> = ({
  percent,
  segments = 12,
  label,
  rightText,
  tone = 'auto',
}) => {
  const clamped = Math.min(100, Math.max(0, percent));
  const litCount = Math.round((clamped / 100) * segments);

  const getSegColor = (index: number, isLit: boolean) => {
    if (!isLit) return 'bg-surface-container-highest/60';
    if (tone === 'cyan') return 'bg-primary-container';
    if (tone === 'violet') return 'bg-tertiary-container';
    if (tone === 'blue') return 'bg-secondary-container';
    const ratio = (index + 1) / segments;
    if (ratio > 0.85) return 'bg-error';
    if (ratio > 0.65) return 'bg-tertiary-container';
    return 'bg-primary-container';
  };

  return (
    <div className="flex flex-col gap-1 w-full min-w-0">
      {(label || rightText) && (
        <div className="flex items-center justify-between gap-1 text-[9.5px] font-mono-data">
          {label && <span className="text-on-surface-variant uppercase truncate">{label}</span>}
          {rightText && <span className="text-on-surface tabular-nums shrink-0">{rightText}</span>}
        </div>
      )}
      <div className="flex items-center gap-[2px] w-full h-1.5" role="progressbar" aria-valuenow={Math.round(clamped)} aria-valuemin={0} aria-valuemax={100}>
        {Array.from({ length: segments }).map((_, idx) => (
          <span
            key={idx}
            className={`flex-1 h-full rounded-[1.5px] transition-colors ${getSegColor(idx, idx < litCount)}`}
          />
        ))}
      </div>
    </div>
  );
};

export interface HeatmapCellItem {
  id: string;
  label: string;
  valueText: string;
  intensity: number; // 0..100
  status?: 'ok' | 'warn' | 'crit' | 'muted';
  tooltipRows: { label: string; value: string; tone?: 'primary' | 'error' | 'tertiary' | 'muted' }[];
}

interface MiniHeatmapProps {
  cells: HeatmapCellItem[];
  columnsClass: string;
  compactBars?: boolean;
}

export const MiniHeatmap: React.FC<MiniHeatmapProps> = ({ cells, columnsClass, compactBars = false }) => {
  const cellBg = (c: HeatmapCellItem) => {
    if (c.status === 'crit') return 'bg-error/85 text-on-error';
    if (c.status === 'warn') return 'bg-tertiary-container/80 text-on-tertiary-container';
    if (c.status === 'muted') return 'bg-surface-container-highest/50 text-on-surface-variant';
    if (c.intensity >= 75) return 'bg-primary-container text-on-primary-container';
    if (c.intensity >= 50) return 'bg-primary-container/65 text-on-surface';
    if (c.intensity >= 30) return 'bg-secondary-container/85 text-on-secondary-container';
    return 'bg-surface-container-highest text-on-surface-variant';
  };

  return (
    <div className={`grid ${columnsClass} gap-1 w-full`}>
      {cells.map((cell) => (
        <HoverDetailPanel key={cell.id} title={`${cell.label} · ${cell.valueText}`} rows={cell.tooltipRows}>
          {compactBars ? (
            <div className="flex flex-col items-center gap-0.5 cursor-default">
              <div className={`w-full h-3.5 rounded-[3px] transition-opacity ${cellBg(cell)}`} />
              <span className="font-mono-data text-[8px] leading-none text-on-surface-variant tabular-nums">
                {cell.label}
              </span>
            </div>
          ) : (
            <div className="bg-surface-container-lowest rounded px-1 py-1 border border-outline-variant/15 hover:border-primary-container/40 flex flex-col items-center cursor-default transition-colors">
              <span className="font-kpi-label text-[8.5px] leading-none text-on-surface-variant">{cell.label}</span>
              <span
                className={`font-mono-data text-[9.5px] leading-tight mt-0.5 tabular-nums ${
                  cell.status === 'crit'
                    ? 'text-error font-bold'
                    : cell.status === 'warn'
                    ? 'text-tertiary-container'
                    : cell.status === 'muted'
                    ? 'text-on-surface-variant'
                    : 'text-primary'
                }`}
              >
                {cell.valueText}
              </span>
            </div>
          )}
        </HoverDetailPanel>
      ))}
    </div>
  );
};

export interface TimelineNode {
  id: string;
  label: string;
  metric: string;
  state: 'ok' | 'warn' | 'crit';
  detailRows: { label: string; value: string; tone?: 'primary' | 'error' | 'tertiary' | 'muted' }[];
}

interface CompactTimelineProps {
  nodes: TimelineNode[];
}

export const CompactTimeline: React.FC<CompactTimelineProps> = ({ nodes }) => {
  return (
    <div className="flex items-center gap-1 w-full">
      {nodes.map((node, idx) => {
        const dotColor =
          node.state === 'crit'
            ? 'bg-error'
            : node.state === 'warn'
            ? 'bg-tertiary-container'
            : 'bg-primary-container';
        const textColor =
          node.state === 'crit'
            ? 'text-error'
            : node.state === 'warn'
            ? 'text-tertiary-container'
            : 'text-primary';

        return (
          <React.Fragment key={node.id}>
            <HoverDetailPanel title={node.label} rows={node.detailRows} className="flex-1 min-w-0">
              <div className="bg-surface-container-lowest rounded px-1.5 py-1 border border-outline-variant/15 hover:border-primary-container/35 flex flex-col items-center cursor-default">
                <div className="flex items-center gap-1">
                  <span className={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
                  <span className="font-kpi-label text-[8px] uppercase text-on-surface-variant truncate">
                    {node.label}
                  </span>
                </div>
                <span className={`font-mono-data text-[9.5px] tabular-nums ${textColor}`}>{node.metric}</span>
              </div>
            </HoverDetailPanel>
            {idx < nodes.length - 1 && (
              <span className="text-outline-variant text-[10px] shrink-0 select-none" aria-hidden="true">
                ›
              </span>
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
};

interface ExpandableWidgetModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}

export const ExpandableWidgetModal: React.FC<ExpandableWidgetModalProps> = ({
  open,
  title,
  subtitle,
  onClose,
  children,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl max-h-[86vh] overflow-y-auto bg-surface-container rounded-2xl border border-primary-container/30 shadow-[0_24px_64px_rgba(0,0,0,0.75)] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2px] w-full bg-gradient-to-r from-primary-container via-tertiary-container to-secondary-container" />
        <div className="px-4 py-3 border-b border-outline-variant/25 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="font-panel-heading text-[13px] uppercase text-on-surface truncate">{title}</h3>
            {subtitle && <p className="font-mono-data text-[10.5px] text-on-surface-variant truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-lg bg-surface-container-high hover:bg-primary-container hover:text-on-primary-container text-on-surface transition-colors cursor-pointer"
            aria-label="Close modal"
          >
            <span className="material-symbols-outlined text-[18px]">close</span>
          </button>
        </div>
        <div className="p-4">{children}</div>
      </div>
    </div>
  );
};
