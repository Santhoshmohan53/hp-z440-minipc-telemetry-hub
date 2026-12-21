import React, { useState } from 'react';
import { MACHINE_PROFILES } from '../data/telemetryData';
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

const LAYER_LABELS: Record<Exclude<TierFilter, 'ALL'>, string> = {
  B0: 'MARKDOWN BASELINE',
  B1: 'SQLITE FTS5 / BM25',
  B2: 'DENSE FLOAT32 VECTOR',
  B3: '1-BIT POPCOUNT VECTOR',
  B4: 'BM25 + 1-BIT HYBRID',
  B5: 'BM25 + 1-BIT + GRAPH PPR',
};

export const MemoryRetrievalView: React.FC<MemoryRetrievalViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
}) => {
  const [tierFilter, setTierFilter] = useState<TierFilter>('ALL');
  const profile = profileProp ?? MACHINE_PROFILES[machine];
  const ml = profile.memoryLayers;
  const available = Boolean(liveConnected && ml?.available);

  const layers = (['B0', 'B1', 'B2', 'B3', 'B4', 'B5'] as const).map((id) => {
    const found = ml?.layers?.find((l) => l.id === id);
    return {
      id,
      name: LAYER_LABELS[id],
      implemented: Boolean(available && found?.implemented),
      document_count: found?.document_count ?? null,
      indexed_count: found?.indexed_count ?? null,
      indexed_label: found?.indexed_label ?? 'INDEXED RECORDS',
      vector_count: found?.vector_count ?? null,
      edge_count: found?.edge_count ?? null,
      query_latency_ms: found?.query_latency_ms ?? null,
      retrieval_results: found?.retrieval_results ?? null,
      recall_at_10: found?.recall_at_10 ?? null,
      status: available ? (found?.implemented ? 'LIVE' : 'NOT IMPLEMENTED') : 'UNSUPPORTED',
    };
  });

  const visibleLayers = tierFilter === 'ALL' ? layers : layers.filter((l) => l.id === tierFilter);

  return (
    <div className="flex flex-col w-full gap-space-xl pb-space-xl">
      <div className="rounded-xl bg-surface-container-low border border-outline-variant/30 px-4 py-2.5 flex items-center justify-between font-mono-data text-[11px] text-on-surface-variant">
        <span>
          {available
            ? `READ-ONLY MEMORY TELEMETRY // ${ml?.db_path || 'vault_cortex.db'} · LAST INDEX RUN: ${ml?.last_index_run || 'UNKNOWN'}`
            : 'MEMORY B0–B5 // READ-ONLY TELEMETRY UNAVAILABLE OR COLLECTOR OFFLINE'}
        </span>
        <span className="px-2 py-0.5 rounded bg-surface-container-high font-badge-caps text-[9px] uppercase">
          {available ? 'LIVE · READ-ONLY' : 'UNSUPPORTED'}
        </span>
      </div>

      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-6 gap-gutter">
        {[
          { label: 'DOCUMENT COUNT', val: available && ml?.document_count != null ? ml.document_count.toLocaleString() : 'UNSUPPORTED' },
          { label: 'INDEXED RECORD COUNT', val: available && ml?.indexed_record_count != null ? ml.indexed_record_count.toLocaleString() : 'UNSUPPORTED' },
          { label: 'VECTOR COUNT', val: available && ml?.vector_count != null ? ml.vector_count.toLocaleString() : 'UNSUPPORTED' },
          { label: 'INDEX SIZE', val: available && ml?.index_size_mb != null ? `${ml.index_size_mb} MB` : 'UNSUPPORTED' },
          { label: 'QUERY LATENCY', val: available && ml?.query_latency_ms != null ? `${ml.query_latency_ms} ms` : 'UNSUPPORTED' },
          { label: 'RETRIEVAL RESULTS', val: available && ml?.retrieval_results != null ? String(ml.retrieval_results) : 'UNSUPPORTED' },
          { label: 'RECALL@10', val: available && ml?.recall_at_10 != null ? ml.recall_at_10.toFixed(3) : 'UNSUPPORTED (NO EVAL SET)' },
          { label: 'CACHE SIZE', val: 'UNSUPPORTED' },
          { label: 'INDEX FRESHNESS', val: available ? 'LIVE' : 'UNSUPPORTED' },
          { label: 'LAST INDEX RUN', val: available && ml?.last_index_run ? ml.last_index_run.slice(0, 19).replace('T', ' ') : 'UNSUPPORTED' },
          { label: 'INDEX ERROR COUNT', val: available && ml?.index_error_count != null ? String(ml.index_error_count) : 'UNSUPPORTED' },
          { label: '1-BIT CHUNKS / GRAPH', val: available ? `${ml?.chunk_1bit_count ?? 0} / ${ml?.graph_edge_count ?? 0}` : 'UNSUPPORTED' },
        ].map((k) => (
          <div key={k.label} className="bg-surface-container rounded-xl p-space-md flex flex-col gap-1">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">{k.label}</span>
            <span className="font-mono-data text-mono-data text-on-surface truncate">{k.val}</span>
          </div>
        ))}
      </div>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center gap-space-xs">
        {(['ALL', 'B0', 'B1', 'B2', 'B3', 'B4', 'B5'] as TierFilter[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTierFilter(t)}
            className={`px-space-sm py-space-xs rounded-lg font-badge-caps text-badge-caps uppercase cursor-pointer ${
              tierFilter === t ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container-low text-on-surface-variant'
            }`}
          >
            {t}
          </button>
        ))}
      </div>

      {/* Layer Cards B0-B5 */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-gutter">
        {visibleLayers.map((l) => (
          <div key={l.id} className="bg-surface-container rounded-xl p-space-lg shadow-md flex flex-col gap-space-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-badge-caps text-badge-caps px-2 py-0.5 rounded bg-surface-container-high text-primary">
                {l.id} // {l.name}
              </span>
              <span
                className={`font-badge-caps text-badge-caps px-2 py-0.5 rounded ${
                  l.implemented ? 'bg-primary-container/20 text-primary' : 'bg-surface-container-high text-on-surface-variant'
                }`}
              >
                {l.status}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 font-mono-data text-[11px] pt-2">
              <div>
                <span className="text-on-surface-variant">DOCUMENT COUNT: </span>
                <span className="text-on-surface">{l.document_count != null ? l.document_count.toLocaleString() : 'UNSUPPORTED'}</span>
              </div>
              <div>
                <span className="text-on-surface-variant">{l.indexed_label}: </span>
                <span className="text-on-surface">{l.indexed_count != null ? l.indexed_count.toLocaleString() : 'UNSUPPORTED'}</span>
              </div>
              <div>
                <span className="text-on-surface-variant">VECTOR COUNT: </span>
                <span className="text-on-surface">{l.vector_count != null ? l.vector_count.toLocaleString() : 'UNSUPPORTED'}</span>
              </div>
              <div>
                <span className="text-on-surface-variant">QUERY LATENCY: </span>
                <span className="text-primary">{l.query_latency_ms != null ? `${l.query_latency_ms} ms` : 'UNSUPPORTED'}</span>
              </div>
              <div>
                <span className="text-on-surface-variant">RETRIEVAL RESULTS: </span>
                <span className="text-on-surface">{l.retrieval_results != null ? l.retrieval_results : 'UNSUPPORTED'}</span>
              </div>
              <div>
                <span className="text-on-surface-variant">RECALL@10: </span>
                <span className="text-on-surface-variant">{l.recall_at_10 != null ? l.recall_at_10.toFixed(3) : 'UNSUPPORTED'}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
