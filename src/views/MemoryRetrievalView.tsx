import React, { useState } from 'react';
import { TIME_WINDOW_MULTIPLIER } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface MemoryRetrievalViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
}

type TierFilter = 'ALL' | 'B0' | 'B1' | 'B2' | 'B3' | 'B4' | 'B5';

interface TierCardInfo {
  tier: Exclude<TierFilter, 'ALL'>;
  name: string;
  spec: string;
  tierBadgeClass: string;
  freshness: string;
  freshnessClass: string;
  progressPct: string;
  progressColor: string;
  progressBarClass: string;
  vectors: string;
  latency: string;
  latencyColor: string;
  recall: string;
  cacheHit: string;
  cacheHitColor: string;
}

const TIER_CARDS: TierCardInfo[] = [
  {
    tier: 'B0',
    name: 'L1 Hot RAM Cache',
    spec: 'HNSW-FP16 // ECC-DIMM',
    tierBadgeClass: 'bg-primary-container text-on-primary-container',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
    progressPct: '100.0%',
    progressColor: 'text-primary',
    progressBarClass: 'bg-primary-container',
    vectors: '420,180',
    latency: '0.8 ms',
    latencyColor: 'text-primary',
    recall: '99.4%',
    cacheHit: '98.7%',
    cacheHitColor: 'text-primary',
  },
  {
    tier: 'B1',
    name: 'Working Episodic',
    spec: 'IVF-PQ // NVMe-0',
    tierBadgeClass: 'bg-primary-container text-on-primary-container',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
    progressPct: '98.4%',
    progressColor: 'text-primary',
    progressBarClass: 'bg-primary-container',
    vectors: '1,840,920',
    latency: '2.1 ms',
    latencyColor: 'text-primary',
    recall: '97.8%',
    cacheHit: '95.1%',
    cacheHitColor: 'text-primary',
  },
  {
    tier: 'B2',
    name: 'Semantic Vector',
    spec: 'Qdrant-Shard // NVMe-1',
    tierBadgeClass: 'bg-secondary-container text-on-secondary-container',
    freshness: 'CALCULATED',
    freshnessClass: 'bg-secondary-container text-on-secondary-container',
    progressPct: '94.6%',
    progressColor: 'text-secondary',
    progressBarClass: 'bg-secondary-container',
    vectors: '4,920,110',
    latency: '4.4 ms',
    latencyColor: 'text-secondary',
    recall: '96.2%',
    cacheHit: '91.4%',
    cacheHitColor: 'text-secondary',
  },
  {
    tier: 'B3',
    name: 'Procedural Graph',
    spec: 'Graph-ANN // ZFS-Pool',
    tierBadgeClass: 'bg-primary-container text-on-primary-container',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
    progressPct: '91.2%',
    progressColor: 'text-primary',
    progressBarClass: 'bg-primary-container',
    vectors: '3,110,400',
    latency: '6.9 ms',
    latencyColor: 'text-primary',
    recall: '94.8%',
    cacheHit: '88.9%',
    cacheHitColor: 'text-primary',
  },
  {
    tier: 'B4',
    name: 'Long-Term Archive',
    spec: 'DiskANN // RAIDZ2',
    tierBadgeClass: 'bg-tertiary-container text-on-tertiary-container',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-tertiary-container text-on-tertiary-container',
    progressPct: '86.5%',
    progressColor: 'text-tertiary',
    progressBarClass: 'bg-tertiary-container',
    vectors: '2,890,000',
    latency: '14.2 ms',
    latencyColor: 'text-tertiary',
    recall: '91.5%',
    cacheHit: '76.3%',
    cacheHitColor: 'text-tertiary',
  },
  {
    tier: 'B5',
    name: 'Cold Snapshots',
    spec: 'Parquet-Zstd // NAS',
    tierBadgeClass: 'bg-error-container text-on-error-container',
    freshness: 'STALE',
    freshnessClass: 'bg-error-container text-on-error-container',
    progressPct: '62.0%',
    progressColor: 'text-error',
    progressBarClass: 'bg-error-container',
    vectors: '1,638,800',
    latency: '38.6 ms',
    latencyColor: 'text-error',
    recall: '84.2%',
    cacheHit: '41.8%',
    cacheHitColor: 'text-error',
  },
];

const TRACE_ROWS = [
  {
    timestamp: '14:22:09.412',
    tier: 'B0' as const,
    tierColor: 'text-primary',
    hash: '0x9f4a...c21e',
    latency: '0.7 ms',
    latencyColor: 'text-primary',
    recall: '99.5%',
    cache: 'HIT',
    cacheColor: 'text-primary',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
  },
  {
    timestamp: '14:22:08.904',
    tier: 'B1' as const,
    tierColor: 'text-primary',
    hash: '0x3b12...88a0',
    latency: '2.3 ms',
    latencyColor: 'text-primary',
    recall: '97.9%',
    cache: 'HIT',
    cacheColor: 'text-primary',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
  },
  {
    timestamp: '14:22:07.118',
    tier: 'B2' as const,
    tierColor: 'text-secondary',
    hash: '0x7c8e...104f',
    latency: '4.6 ms',
    latencyColor: 'text-secondary',
    recall: '96.1%',
    cache: 'MISS',
    cacheColor: 'text-on-surface-variant',
    freshness: 'CALCULATED',
    freshnessClass: 'bg-secondary-container text-on-secondary-container',
  },
  {
    timestamp: '14:22:06.210',
    tier: 'B3' as const,
    tierColor: 'text-primary',
    hash: '0x4e91...b77c',
    latency: '6.8 ms',
    latencyColor: 'text-primary',
    recall: '94.9%',
    cache: 'HIT',
    cacheColor: 'text-primary',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
  },
  {
    timestamp: '14:22:05.640',
    tier: 'B4' as const,
    tierColor: 'text-tertiary',
    hash: '0x1d09...f44b',
    latency: '14.8 ms',
    latencyColor: 'text-tertiary',
    recall: '91.2%',
    cache: 'MISS',
    cacheColor: 'text-on-surface-variant',
    freshness: 'INACTIVE',
    freshnessClass: 'bg-tertiary-container text-on-tertiary-container',
  },
  {
    timestamp: '14:22:02.019',
    tier: 'B5' as const,
    tierColor: 'text-error',
    hash: '0x5a77...9e21',
    latency: '39.1 ms',
    latencyColor: 'text-error',
    recall: '84.0%',
    cache: 'MISS',
    cacheColor: 'text-on-surface-variant',
    freshness: 'STALE',
    freshnessClass: 'bg-error-container text-on-error-container',
  },
];

export const MemoryRetrievalView: React.FC<MemoryRetrievalViewProps> = ({
  machine,
  timeWindow,
  liveTick,
  isLiveStream,
}) => {
  const [selectedTier, setSelectedTier] = useState<TierFilter>('ALL');
  const mult = TIME_WINDOW_MULTIPLIER[timeWindow];
  const vectorShift = isLiveStream ? liveTick * 12 : 0;
  const totalVectors = (machine === 'z440' ? 14820410 : 6412800) + vectorShift;

  const visibleTraces =
    selectedTier === 'ALL' ? TRACE_ROWS : TRACE_ROWS.filter((r) => r.tier === selectedTier);

  const tierButtons: TierFilter[] = ['ALL', 'B0', 'B1', 'B2', 'B3', 'B4', 'B5'];

  return (
    <div className="flex flex-col w-full gap-gutter pb-space-xl pt-space-md opacity-55 grayscale">
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
        <span>INACTIVE SUBSYSTEM — NO B0–B5 VECTOR MEMORY COLLECTOR FEED CONNECTED</span>
        <span className="px-2 py-0.5 rounded bg-surface-container-high font-badge-caps text-[9px] uppercase">INACTIVE</span>
      </div>
      {/* Sub-header & Tier Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-space-md bg-surface-container-low rounded-xl px-space-lg py-space-md shadow-sm">
        <div className="flex items-center gap-space-md">
          <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-primary font-badge-caps text-badge-caps uppercase">
            SECTOR 07 // B0–B5
          </span>
          <span className="font-panel-heading text-panel-heading uppercase text-on-surface">
            Memory Retrieval &amp; Vector Tier Matrix
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <div className="flex items-center gap-space-xs bg-surface-container-lowest rounded-lg p-space-xs">
            {tierButtons.map((tier) => {
              const active = selectedTier === tier;
              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setSelectedTier(tier)}
                  className={`px-space-sm py-space-xs rounded font-mono-data text-mono-data transition-all cursor-pointer ${
                    active
                      ? 'bg-primary-container text-on-primary-container'
                      : 'text-on-surface-variant hover:bg-surface-container-high hover:text-on-surface'
                  }`}
                >
                  {tier === 'ALL' ? 'ALL TIERS' : tier}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-space-xs">
            <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              INACTIVE
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
              CALCULATED
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-tertiary-container text-on-tertiary-container font-badge-caps text-badge-caps uppercase">
              INACTIVE
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-error-container text-on-error-container font-badge-caps text-badge-caps uppercase">
              STALE
            </span>
          </div>
        </div>
      </div>

      {/* 4 KPI Strip */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              Total Indexed Vectors
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              INACTIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
              {totalVectors.toLocaleString()}
            </span>
            <span className="font-mono-data text-mono-data text-primary">+12.4k/m</span>
          </div>
          <div className="mt-space-sm w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
            <div className="h-full bg-primary-container rounded-full" style={{ width: '94%' }} />
          </div>
          <div className="mt-space-xs flex justify-between font-mono-data text-mono-data text-on-surface-variant">
            <span>CHUNKS: 18.2M</span>
            <span>94.1% INDEXED</span>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              Avg Query Latency
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
              CALCULATED
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
              {(4.8 * mult).toFixed(1)} ms
            </span>
            <span className="font-mono-data text-mono-data text-secondary">p95: 11.2 ms</span>
          </div>
          <div className="mt-space-sm w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
            <div className="h-full bg-secondary-container rounded-full" style={{ width: '78%' }} />
          </div>
          <div className="mt-space-xs flex justify-between font-mono-data text-mono-data text-on-surface-variant">
            <span>p50: 3.1 ms</span>
            <span>SLA &lt; 15.0 ms</span>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              Global Recall@10
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              INACTIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">96.4%</span>
            <span className="font-mono-data text-mono-data text-primary">+0.6% vs {timeWindow}</span>
          </div>
          <div className="mt-space-sm w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
            <div className="h-full bg-primary-container rounded-full" style={{ width: '96.4%' }} />
          </div>
          <div className="mt-space-xs flex justify-between font-mono-data text-mono-data text-on-surface-variant">
            <span>R@1: 88.2%</span>
            <span>R@5: 93.8%</span>
          </div>
        </div>

        <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-sm">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              Embedding Queue
            </span>
            <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              INACTIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">1,240</span>
            <span className="font-mono-data text-mono-data text-primary">HIT: 94.2%</span>
          </div>
          <div className="mt-space-sm w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
            <div className="h-full bg-tertiary-container rounded-full" style={{ width: '34%' }} />
          </div>
          <div className="mt-space-xs flex justify-between font-mono-data text-mono-data text-on-surface-variant">
            <span>4 WORKERS ACTIVE</span>
            <span>410 vec/s</span>
          </div>
        </div>
      </div>

      {/* 6 Tier Cards B0-B5 */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter">
        {TIER_CARDS.map((card) => {
          const dimmed = selectedTier !== 'ALL' && selectedTier !== card.tier;
          const isSelected = selectedTier === card.tier;
          return (
            <button
              key={card.tier}
              type="button"
              onClick={() => setSelectedTier((prev) => (prev === card.tier ? 'ALL' : card.tier))}
              className={`text-left relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md hover:bg-surface-container-high transition-all cursor-pointer ${
                dimmed ? 'opacity-40' : ''
              } ${isSelected ? 'ring-1 ring-primary-container' : ''}`}
            >
              <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
              <div className="flex items-center justify-between mb-space-md">
                <div className="flex items-center gap-space-sm">
                  <span className={`px-space-sm py-space-xs rounded font-badge-caps text-badge-caps ${card.tierBadgeClass}`}>
                    {card.tier}
                  </span>
                  <div>
                    <div className="font-panel-heading text-panel-heading text-on-surface">{card.name}</div>
                    <div className="font-mono-data text-mono-data text-on-surface-variant">{card.spec}</div>
                  </div>
                </div>
                <span
                  className={`px-space-sm py-space-xs rounded-full font-badge-caps text-badge-caps uppercase ${card.freshnessClass}`}
                >
                  {card.freshness}
                </span>
              </div>

              <div className="mb-space-md">
                <div className="flex justify-between font-kpi-label text-kpi-label uppercase text-on-surface-variant mb-space-xs">
                  <span>Indexing Progress</span>
                  <span className={card.progressColor}>{card.progressPct}</span>
                </div>
                <div className="w-full h-2 bg-surface-container-lowest rounded-full overflow-hidden">
                  <div className={`h-full ${card.progressBarClass} rounded-full`} style={{ width: card.progressPct }} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-space-sm">
                <div className="bg-surface-container-low rounded-lg p-space-sm">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                    Vectors / Chunks
                  </div>
                  <div className="font-kpi-value text-kpi-value text-on-surface tabular-nums">{card.vectors}</div>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-sm">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                    Query Latency
                  </div>
                  <div className={`font-kpi-value text-kpi-value ${card.latencyColor} tabular-nums`}>
                    {card.latency}
                  </div>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-sm">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">Recall@10</div>
                  <div className="font-kpi-value text-kpi-value text-on-surface tabular-nums">{card.recall}</div>
                </div>
                <div className="bg-surface-container-low rounded-lg p-space-sm">
                  <div className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                    Cache Hit Ratio
                  </div>
                  <div className={`font-kpi-value text-kpi-value ${card.cacheHitColor} tabular-nums`}>
                    {card.cacheHit}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Recall@K Chart + Embedding Queue & Cache */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-gutter">
        <div className="xl:col-span-7 relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-md">
            <div>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Recall@K &amp; Latency Profile (B0–B5)
              </h2>
              <p className="font-mono-data text-mono-data text-on-surface-variant">
                R@1 / R@5 / R@10 vs p95 Retrieval Latency (ms)
              </p>
            </div>
            <span className="px-space-sm py-space-xs rounded-full bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
              CALCULATED
            </span>
          </div>
          <div className="bg-surface-container-lowest rounded-lg p-space-md mb-space-md">
            <svg aria-label="Recall@K and Latency Chart" className="w-full h-44 text-primary" viewBox="0 0 600 180">
              <line stroke="currentColor" strokeDasharray="4 4" strokeOpacity="0.1" x1="40" x2="580" y1="20" y2="20" />
              <line stroke="currentColor" strokeDasharray="4 4" strokeOpacity="0.1" x1="40" x2="580" y1="60" y2="60" />
              <line stroke="currentColor" strokeDasharray="4 4" strokeOpacity="0.1" x1="40" x2="580" y1="100" y2="100" />
              <line stroke="currentColor" strokeOpacity="0.2" x1="40" x2="580" y1="140" y2="140" />
              <rect fill="currentColor" fillOpacity="0.35" height="4" rx="2" width="24" x="70" y="136" />
              <rect fill="currentColor" fillOpacity="0.35" height="10" rx="2" width="24" x="160" y="130" />
              <rect fill="currentColor" fillOpacity="0.35" height="20" rx="2" width="24" x="250" y="120" />
              <rect fill="currentColor" fillOpacity="0.35" height="32" rx="2" width="24" x="340" y="108" />
              <rect fill="currentColor" fillOpacity="0.35" height="58" rx="2" width="24" x="430" y="82" />
              <rect fill="currentColor" fillOpacity="0.35" height="98" rx="2" width="24" x="520" y="42" />
              <polyline fill="none" points="82,22 172,26 262,31 352,36 442,48 532,68" stroke="currentColor" strokeWidth="2.5" />
              <circle cx="82" cy="22" fill="currentColor" r="4" />
              <circle cx="172" cy="26" fill="currentColor" r="4" />
              <circle cx="262" cy="31" fill="currentColor" r="4" />
              <circle cx="352" cy="36" fill="currentColor" r="4" />
              <circle cx="442" cy="48" fill="currentColor" r="4" />
              <circle cx="532" cy="68" fill="currentColor" r="4" />
              <text fill="currentColor" fontFamily="JetBrains Mono" fontSize="11" x="74" y="162">
                B0
              </text>
              <text fill="currentColor" fontFamily="JetBrains Mono" fontSize="11" x="164" y="162">
                B1
              </text>
              <text fill="currentColor" fontFamily="JetBrains Mono" fontSize="11" x="254" y="162">
                B2
              </text>
              <text fill="currentColor" fontFamily="JetBrains Mono" fontSize="11" x="344" y="162">
                B3
              </text>
              <text fill="currentColor" fontFamily="JetBrains Mono" fontSize="11" x="434" y="162">
                B4
              </text>
              <text fill="currentColor" fontFamily="JetBrains Mono" fontSize="11" x="524" y="162">
                B5
              </text>
            </svg>
          </div>
          <div className="grid grid-cols-4 gap-space-sm font-mono-data text-mono-data">
            <div className="bg-surface-container-low rounded-lg p-space-sm">
              <div className="text-on-surface-variant">R@1 AVG</div>
              <div className="text-on-surface font-bold">88.2%</div>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-sm">
              <div className="text-on-surface-variant">R@5 AVG</div>
              <div className="text-on-surface font-bold">93.8%</div>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-sm">
              <div className="text-on-surface-variant">R@10 AVG</div>
              <div className="text-primary font-bold">96.4%</div>
            </div>
            <div className="bg-surface-container-low rounded-lg p-space-sm">
              <div className="text-on-surface-variant">p99 LATENCY</div>
              <div className="text-secondary font-bold">18.4 ms</div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-5 relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col justify-between">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
          <div className="flex items-center justify-between mb-space-md">
            <div>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                Embedding Queue &amp; Cache
              </h2>
              <p className="font-mono-data text-mono-data text-on-surface-variant">
                bge-large-en-v1.5 // 4x Worker Pool
              </p>
            </div>
            <span className="px-space-sm py-space-xs rounded-full bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              INACTIVE
            </span>
          </div>

          <div className="flex items-center gap-space-lg my-space-sm">
            <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
              <svg className="w-24 h-24 -rotate-90 text-primary" viewBox="0 0 100 100">
                <circle cx="50" cy="50" fill="none" r="40" stroke="currentColor" strokeOpacity="0.15" strokeWidth="10" />
                <circle
                  cx="50"
                  cy="50"
                  fill="none"
                  r="40"
                  stroke="currentColor"
                  strokeDasharray="251.2"
                  strokeDashoffset="14.5"
                  strokeLinecap="round"
                  strokeWidth="10"
                />
              </svg>
              <div className="absolute inset-0 flex flex-col items-center justify-center">
                <span className="font-kpi-value text-kpi-value text-on-surface tabular-nums">94.2%</span>
                <span className="font-kpi-label text-kpi-label text-on-surface-variant">HIT</span>
              </div>
            </div>
            <div className="flex-1 space-y-space-sm">
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface-variant">QUEUE DEPTH</span>
                <span className="text-on-surface">1,240 / 10,000</span>
              </div>
              <div className="w-full h-1.5 bg-surface-container-lowest rounded-full overflow-hidden">
                <div className="h-full bg-primary-container rounded-full" style={{ width: '12.4%' }} />
              </div>
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface-variant">THROUGHPUT</span>
                <span className="text-primary">410 vec/s</span>
              </div>
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface-variant">BATCH SIZE</span>
                <span className="text-on-surface">64 chunks</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-space-sm mt-space-md">
            {[
              { id: 'EMB-W01', status: 'BUSY 84%', color: 'text-primary' },
              { id: 'EMB-W02', status: 'BUSY 79%', color: 'text-primary' },
              { id: 'EMB-W03', status: 'IDLE 12%', color: 'text-secondary' },
              { id: 'EMB-W04', status: 'BUSY 91%', color: 'text-primary' },
            ].map((w) => (
              <div key={w.id} className="bg-surface-container-low rounded-lg p-space-sm flex items-center justify-between">
                <span className="font-mono-data text-mono-data text-on-surface">{w.id}</span>
                <span className={`font-badge-caps text-badge-caps ${w.color}`}>{w.status}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Live Retrieval Trace Stream */}
      <div className="relative overflow-hidden bg-surface-container rounded-xl p-space-lg shadow-md">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-on-tertiary-container to-transparent" />
        <div className="flex items-center justify-between mb-space-md">
          <div>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              Live Retrieval Trace Stream
            </h2>
            <p className="font-mono-data text-mono-data text-on-surface-variant">
              Recent vector queries routed across B0–B5
            </p>
          </div>
          <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-primary font-mono-data text-mono-data">
            {selectedTier === 'ALL' ? 'FILTER: ALL TIERS' : `FILTER: TIER ${selectedTier}`}
          </span>
        </div>
        <div className="overflow-x-auto max-h-64 overflow-y-auto rounded-lg bg-surface-container-lowest p-space-sm">
          <table className="w-full text-left font-mono-data text-mono-data">
            <thead className="sticky top-0 bg-surface-container-high text-on-surface-variant uppercase">
              <tr>
                <th className="px-space-md py-space-sm">Timestamp</th>
                <th className="px-space-md py-space-sm">Tier</th>
                <th className="px-space-md py-space-sm">Query Hash</th>
                <th className="px-space-md py-space-sm">Latency</th>
                <th className="px-space-md py-space-sm">Recall@10</th>
                <th className="px-space-md py-space-sm">Cache</th>
                <th className="px-space-md py-space-sm">Freshness</th>
              </tr>
            </thead>
            <tbody className="text-on-surface">
              {visibleTraces.map((row) => (
                <tr key={row.hash} className="hover:bg-surface-container-low transition-colors">
                  <td className="px-space-md py-space-sm text-on-surface-variant tabular-nums">{row.timestamp}</td>
                  <td className={`px-space-md py-space-sm ${row.tierColor} font-bold`}>{row.tier}</td>
                  <td className="px-space-md py-space-sm">{row.hash}</td>
                  <td className={`px-space-md py-space-sm ${row.latencyColor} tabular-nums`}>{row.latency}</td>
                  <td className="px-space-md py-space-sm tabular-nums">{row.recall}</td>
                  <td className={`px-space-md py-space-sm ${row.cacheColor}`}>{row.cache}</td>
                  <td className="px-space-md py-space-sm">
                    <span className={`px-space-xs py-space-xs rounded font-badge-caps text-badge-caps ${row.freshnessClass}`}>
                      {row.freshness}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
