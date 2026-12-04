import React from 'react';
import { DATA_QUALITY_META } from '../data/telemetryData';
import { DataQualityState } from '../types/telemetry';

interface DataQualityBadgeProps {
  quality: DataQualityState;
  labelOverride?: string;
  className?: string;
}

export const DataQualityBadge: React.FC<DataQualityBadgeProps> = ({
  quality,
  labelOverride,
  className = '',
}) => {
  const meta = DATA_QUALITY_META[quality];
  return (
    <span
      title={meta.description}
      className={`inline-flex items-center gap-1.5 px-space-sm py-0.5 rounded font-badge-caps text-badge-caps uppercase ${meta.badgeClass} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} />
      {labelOverride ?? meta.label}
    </span>
  );
};

interface OfflineNoticeBannerProps {
  subsystem: string;
  detail?: string;
}

export const OfflineNoticeBanner: React.FC<OfflineNoticeBannerProps> = ({
  subsystem,
  detail = 'Collector (:8085) is offline or this subsystem has no active telemetry feed. Showing verified static inventory only; live metrics are UNAVAILABLE.',
}) => (
  <div className="bg-surface-container-low border border-outline-variant/35 rounded-xl px-space-lg py-space-md flex items-center justify-between gap-space-md">
    <div className="flex items-center gap-space-sm min-w-0">
      <span className="material-symbols-outlined text-on-surface-variant text-[18px] shrink-0">
        cloud_off
      </span>
      <div className="min-w-0">
        <div className="font-badge-caps text-badge-caps uppercase text-on-surface">
          {subsystem} // TELEMETRY UNAVAILABLE
        </div>
        <p className="font-mono-data text-[11px] text-on-surface-variant truncate">{detail}</p>
      </div>
    </div>
    <DataQualityBadge quality="UNAVAILABLE" labelOverride="OFFLINE" className="shrink-0" />
  </div>
);
