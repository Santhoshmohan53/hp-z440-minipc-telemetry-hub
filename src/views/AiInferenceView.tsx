import React, { useState } from 'react';
import { formatMetricValue, MACHINE_PROFILES } from '../data/telemetryData';
import { MachineId, MachineProfile, TimeWindow } from '../types/telemetry';

interface AiInferenceViewProps {
  machine: MachineId;
  profile?: MachineProfile;
  liveConnected?: boolean;
  timeWindow: TimeWindow;
  liveTick: number;
  isLiveStream: boolean;
  onToggleLiveStream: () => void;
}

type RuntimeFilter = 'all' | 'ollama' | 'vllm' | 'llamacpp';

interface RuntimeCardData {
  id: string;
  runtimeKey: Exclude<RuntimeFilter, 'all'>;
  model: string;
  runtimeMeta: string;
  dotColor: string;
  titleColor: string;
  badgeText: string;
  badgeClass: string;
  metric1Label: string;
  metric1Value: string;
  metric1Unit: string;
  metric1Color: string;
  metric2Label: string;
  metric2Value: string;
  metric2Unit: string;
  metric3Label: string;
  metric3Value: string;
  metric3Unit: string;
  metric3Color: string;
  footerLeft: string;
  footerRight: string;
  footerRightColor: string;
}

const RUNTIME_CARDS: RuntimeCardData[] = [
  {
    id: 'qwen-vllm',
    runtimeKey: 'vllm',
    model: 'minicpm-v4.6.gguf (CPU AVX2)',
    runtimeMeta: 'RUNTIME: llama.cpp :8089 // 4T AVX2 // LIVE',
    dotColor: 'bg-primary-container',
    titleColor: 'text-primary',
    badgeText: 'LIVE',
    badgeClass: 'bg-secondary-container text-on-secondary-container',
    metric1Label: 'GEN SPEED',
    metric1Value: '18.4',
    metric1Unit: 't/s',
    metric1Color: 'text-primary',
    metric2Label: 'PROMPT EVAL',
    metric2Value: '92',
    metric2Unit: 't/s',
    metric3Label: 'RAM / KV',
    metric3Value: '0.84',
    metric3Unit: 'GB',
    metric3Color: 'text-tertiary',
    footerLeft: 'CTX: 16,384 // 0 MB GPU VRAM',
    footerRight: '4 ACTIVE REQ',
    footerRightColor: 'text-primary',
  },
  {
    id: 'llama-ollama',
    runtimeKey: 'ollama',
    model: 'llama3.1:8b-instruct-q8_0',
    runtimeMeta: 'RUNTIME: OLLAMA 0.4.7 // PORT 11434 // GPU0',
    dotColor: 'bg-primary-container',
    titleColor: 'text-primary',
    badgeText: 'LIVE',
    badgeClass: 'bg-primary-container text-on-primary-container',
    metric1Label: 'GEN SPEED',
    metric1Value: '118.2',
    metric1Unit: 't/s',
    metric1Color: 'text-primary',
    metric2Label: 'PROMPT EVAL',
    metric2Value: '2,340',
    metric2Unit: 't/s',
    metric3Label: 'VRAM / KV',
    metric3Value: '5.1',
    metric3Unit: 'GB',
    metric3Color: 'text-tertiary',
    footerLeft: 'CTX: 16,384 // QUANT: Q8_0',
    footerRight: '2 ACTIVE REQ',
    footerRightColor: 'text-primary',
  },
  {
    id: 'nomic-llamacpp',
    runtimeKey: 'llamacpp',
    model: 'nomic-embed-text-v1.5.Q8_0',
    runtimeMeta: 'RUNTIME: LLAMA.CPP b4102 // PORT 8081 // GPU1',
    dotColor: 'bg-secondary-container',
    titleColor: 'text-secondary',
    badgeText: 'CALCULATED',
    badgeClass: 'bg-secondary-container text-on-secondary-container',
    metric1Label: 'EMBED RATE',
    metric1Value: '412',
    metric1Unit: 'vec/s',
    metric1Color: 'text-secondary',
    metric2Label: 'BATCH SIZE',
    metric2Value: '64',
    metric2Unit: 'docs',
    metric3Label: 'VRAM / KV',
    metric3Value: '2.1',
    metric3Unit: 'GB',
    metric3Color: 'text-tertiary',
    footerLeft: 'DIM: 768 // QUANT: Q8_0',
    footerRight: '1 ACTIVE REQ',
    footerRightColor: 'text-secondary',
  },
  {
    id: 'deepseek-standby',
    runtimeKey: 'vllm',
    model: 'deepseek-r1:14b-distill-q4_k_m',
    runtimeMeta: 'RUNTIME: OLLAMA (WARM STANDBY) // CPU+GPU',
    dotColor: 'bg-tertiary-container',
    titleColor: 'text-tertiary',
    badgeText: 'LIVE',
    badgeClass: 'bg-tertiary-container text-on-tertiary-container',
    metric1Label: 'EST. SPEED',
    metric1Value: '64.0',
    metric1Unit: 't/s',
    metric1Color: 'text-tertiary',
    metric2Label: 'EST. TTFT',
    metric2Value: '195',
    metric2Unit: 'ms',
    metric3Label: 'VRAM REQ',
    metric3Value: '9.4',
    metric3Unit: 'GB',
    metric3Color: 'text-on-surface-variant',
    footerLeft: 'CTX: 32,768 // QUANT: Q4_K_M',
    footerRight: 'PINNED IN RAM',
    footerRightColor: 'text-tertiary',
  },
];

const BENCHMARK_ROWS = [
  {
    model: 'llama3.1:8b-instruct',
    modelColor: 'text-primary',
    runtime: 'Ollama 0.4.7',
    quant: 'Q8_0',
    gen: '118.2',
    genColor: 'text-primary',
    evalTps: '2,340',
    ttft: '68',
    p95: '142',
    vram: '5.1',
    freshness: 'LIVE',
    freshnessClass: 'bg-primary-container text-on-primary-container',
    striped: false,
  },
  {
    model: 'deepseek-r1:14b-distill',
    modelColor: 'text-tertiary',
    runtime: 'Ollama 0.4.7',
    quant: 'Q4_K_M',
    gen: '64.0',
    genColor: 'text-tertiary',
    evalTps: '1,490',
    ttft: '195',
    p95: '310',
    vram: '9.4',
    freshness: 'LIVE',
    freshnessClass: 'bg-tertiary-container text-on-tertiary-container',
    striped: true,
  },
  {
    model: 'minicpm-v4.6.gguf',
    modelColor: 'text-primary',
    runtime: 'llama.cpp :8089',
    quant: 'AVX2 4T',
    gen: '18.4',
    genColor: 'text-primary',
    evalTps: '92',
    ttft: '280',
    p95: '420',
    vram: '0.0',
    freshness: 'LIVE',
    freshnessClass: 'bg-secondary-container text-on-secondary-container',
    striped: false,
  },
  {
    model: 'mistral-nemo:12b-instruct',
    modelColor: 'text-secondary',
    runtime: 'llama.cpp',
    quant: 'Q6_K',
    gen: '71.8',
    genColor: 'text-secondary',
    evalTps: '1,620',
    ttft: '112',
    p95: '228',
    vram: '10.6',
    freshness: 'CALCULATED',
    freshnessClass: 'bg-secondary-container text-on-secondary-container',
    striped: true,
  },
];

export const AiInferenceView: React.FC<AiInferenceViewProps> = ({
  machine,
  profile: profileProp,
  liveConnected = false,
  timeWindow,
  isLiveStream,
  onToggleLiveStream,
}) => {
  const [runtimeFilter, setRuntimeFilter] = useState<RuntimeFilter>('all');
  const profile = profileProp ?? MACHINE_PROFILES[machine];

  const isVerified = profile.verifiedInventory;
  const hasLlama = Boolean(liveConnected && profile.activeModel && profile.activeModel !== 'UNAVAILABLE');
  const displayTps = hasLlama ? formatMetricValue(profile.tokensPerSec, '', 1) : 'UNAVAIL';
  const displayTtft = hasLlama && profile.ttftMs !== null ? String(profile.ttftMs) : 'UNAVAIL';

  const liveRuntimeCards: RuntimeCardData[] = [
    {
      id: 'llamacpp-8089',
      runtimeKey: 'llamacpp',
      model: hasLlama ? profile.activeModel : 'UNAVAILABLE',
      runtimeMeta: `RUNTIME: llama.cpp :8089 // STATE: ${profile.inferenceState ?? 'UNAVAILABLE'}`,
      dotColor: hasLlama ? 'bg-primary-container' : 'bg-on-surface-variant',
      titleColor: hasLlama ? 'text-primary' : 'text-on-surface-variant',
      badgeText: hasLlama ? (profile.inferenceState ?? 'LIVE') : 'OFFLINE',
      badgeClass: hasLlama ? 'bg-primary-container text-on-primary-container' : 'bg-surface-container-high text-on-surface-variant',
      metric1Label: 'ACTIVE GEN SPEED',
      metric1Value: hasLlama ? formatMetricValue(profile.tokensPerSec, '', 1) : 'UNAVAIL',
      metric1Unit: 'tok/s',
      metric1Color: 'text-primary',
      metric2Label: 'LIFETIME AVG',
      metric2Value: hasLlama ? formatMetricValue(profile.lifetimeGenTps, '', 1) : 'UNAVAIL',
      metric2Unit: 'tok/s',
      metric3Label: 'ACTIVE SLOTS',
      metric3Value: hasLlama && profile.concurrentReq !== null ? `${profile.concurrentReq}/${profile.slotsTotal ?? '?'}` : 'UNAVAIL',
      metric3Unit: 'slots',
      metric3Color: 'text-on-surface',
      footerLeft: `Prompt Eval: ${hasLlama ? formatMetricValue(profile.promptEvalTps, 't/s', 1) : 'UNAVAIL'}`,
      footerRight: `Lifetime Prompt: ${hasLlama ? formatMetricValue(profile.lifetimePromptTps, 't/s', 1) : 'UNAVAIL'}`,
      footerRightColor: 'text-on-surface-variant',
    },
    {
      id: 'ollama-11434',
      runtimeKey: 'ollama',
      model: profile.ollama?.online && profile.ollama.models.length > 0 ? profile.ollama.models[0].name : 'NO LOADED MODEL',
      runtimeMeta: `RUNTIME: Ollama :11434 // STATE: ${profile.ollama?.state ?? 'STOPPED'}`,
      dotColor: profile.ollama?.online ? 'bg-secondary-container' : 'bg-on-surface-variant',
      titleColor: profile.ollama?.online ? 'text-secondary' : 'text-on-surface-variant',
      badgeText: profile.ollama?.online ? profile.ollama.state : 'STOPPED',
      badgeClass: 'bg-surface-container-high text-on-surface-variant',
      metric1Label: 'LOADED MODELS',
      metric1Value: String(profile.ollama?.models?.length ?? 0),
      metric1Unit: 'models',
      metric1Color: 'text-on-surface',
      metric2Label: 'GEN SPEED',
      metric2Value: 'UNAVAIL',
      metric2Unit: 'tok/s',
      metric3Label: 'VRAM',
      metric3Value: profile.ollama?.models?.[0] ? `${profile.ollama.models[0].vram_mb}` : '0',
      metric3Unit: 'MB',
      metric3Color: 'text-on-surface-variant',
      footerLeft: profile.ollama?.online ? 'Ollama API reachable' : 'Ollama daemon not running',
      footerRight: profile.ollama?.state ?? 'STOPPED',
      footerRightColor: 'text-on-surface-variant',
    },
  ];

  const visibleCards =
    runtimeFilter === 'all'
      ? liveRuntimeCards
      : liveRuntimeCards.filter((c) => c.runtimeKey === runtimeFilter);

  const filterButtons: { key: RuntimeFilter; label: string }[] = [
    { key: 'all', label: 'ALL (4)' },
    { key: 'ollama', label: 'OLLAMA' },
    { key: 'vllm', label: 'vLLM' },
    { key: 'llamacpp', label: 'LLAMA.CPP' },
  ];

  return (
    <div className="flex flex-col w-full gap-gutter pb-space-xl">
      {/* Top Tactical Sub-Header & Quick-Jump / Freshness Legend */}
      <div className="flex flex-wrap items-center justify-between gap-space-md pt-space-md">
        <div className="flex flex-wrap items-center gap-space-md">
          <span className="font-badge-caps text-badge-caps uppercase px-space-sm py-space-xs rounded bg-surface-container-high text-primary">
            SEC-04 // AI INFERENCE
          </span>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            HOST: {profile.shortName} // GPU:{' '}
            {machine === 'z440' ? 'NVIDIA QUADRO P400 2GB (DISPLAY) · CPU AVX2' : 'UNAVAILABLE (UNVERIFIED)'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-space-sm">
          <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant mr-space-xs">
            DATA STATE:
          </span>
          <span className="px-space-sm py-space-xs rounded bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
            LIVE
          </span>
          <span className="px-space-sm py-space-xs rounded bg-tertiary-container text-on-tertiary-container font-badge-caps text-badge-caps uppercase">
            CALCULATED
          </span>
          <span className="px-space-sm py-space-xs rounded bg-surface-container-high text-on-surface-variant font-badge-caps text-badge-caps uppercase">
            UNAVAILABLE
          </span>
          <button
            type="button"
            onClick={onToggleLiveStream}
            className="ml-space-sm px-space-md py-space-xs rounded-lg bg-surface-container-high text-primary font-button-label text-button-label hover:bg-surface-bright transition-all flex items-center gap-space-xs cursor-pointer"
          >
            <span className="material-symbols-outlined text-[16px]">bolt</span>
            <span>{isLiveStream ? 'PAUSE' : 'RESUME'}</span>
          </button>
        </div>
      </div>

      {/* Row 1: Hero Telemetry KPI Strip (4-column Bento) */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-gutter">
        {/* KPI 1: Token Generation Rate */}
        <div className="relative overflow-hidden rounded-xl bg-surface-container p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              TOKEN GENERATION RATE
            </span>
            <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              LIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <div className="flex items-baseline gap-space-xs">
              <span className="font-kpi-value-hero text-kpi-value-hero text-primary tabular-nums">
                {displayTps}
              </span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">tok/s</span>
            </div>
            <span className="font-mono-data text-mono-data text-primary">+6.4% vs {timeWindow}</span>
          </div>
          <div className="w-full h-10">
            <svg className="w-full h-full text-primary-container" preserveAspectRatio="none" viewBox="0 0 200 40">
              <polyline
                fill="none"
                points="0,32 20,28 40,30 60,22 80,25 100,18 120,20 140,12 160,15 180,10 200,14"
                stroke="currentColor"
                strokeWidth="2"
              />
              <polygon
                fill="currentColor"
                fillOpacity="0.12"
                points="0,40 0,32 20,28 40,30 60,22 80,25 100,18 120,20 140,12 160,15 180,10 200,14 200,40"
              />
            </svg>
          </div>
        </div>

        {/* KPI 2: Prompt Eval & TTFT */}
        <div className="relative overflow-hidden rounded-xl bg-surface-container p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-transparent" />
          <div className="flex items-center justify-between">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              TIME TO FIRST TOKEN (TTFT)
            </span>
            <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              LIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <div className="flex items-baseline gap-space-xs">
              <span className="font-kpi-value-hero text-kpi-value-hero text-on-surface tabular-nums">
                {displayTtft}
              </span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">ms</span>
            </div>
            <span className="font-mono-data text-mono-data text-secondary">EVAL: 1,420 tok/s</span>
          </div>
          <div className="flex items-center gap-space-xs pt-space-xs">
            <div className="flex-1 h-1.5 rounded-full bg-surface-container-lowest overflow-hidden">
              <div
                className="h-full bg-primary-container rounded-full transition-all"
                style={{ width: `${typeof displayTtft === 'number' ? Math.min(100, Math.round((displayTtft / 500) * 100)) : 0}%` }}
              />
            </div>
            <span className="font-mono-data text-mono-data text-on-surface-variant">SLA &lt; 500ms</span>
          </div>
        </div>

        {/* KPI 3: Concurrent Requests & Queue */}
        <div className="relative overflow-hidden rounded-xl bg-surface-container p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-tertiary-container to-transparent" />
          <div className="flex items-center justify-between">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              CONCURRENT REQUESTS
            </span>
            <span className="px-space-xs py-0.5 rounded bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
              CALCULATED
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <div className="flex items-baseline gap-space-xs">
              <span className="font-kpi-value-hero text-kpi-value-hero text-secondary tabular-nums">
                {machine === 'z440' ? 7 : profile.concurrentReq}
              </span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">/ 16 slots</span>
            </div>
            <span className="font-mono-data text-mono-data text-on-surface-variant">QUEUE: 0</span>
          </div>
          <div className="grid grid-cols-8 gap-1 pt-space-xs">
            <span className="h-2 rounded bg-primary-container" />
            <span className="h-2 rounded bg-primary-container" />
            <span className="h-2 rounded bg-primary-container" />
            <span className="h-2 rounded bg-primary-container" />
            <span className="h-2 rounded bg-secondary-container" />
            <span className="h-2 rounded bg-secondary-container" />
            <span className="h-2 rounded bg-secondary-container" />
            <span className="h-2 rounded bg-surface-container-highest" />
          </div>
        </div>

        {/* KPI 4: VRAM & KV-Cache Footprint */}
        <div className="relative overflow-hidden rounded-xl bg-surface-container p-space-lg shadow-md flex flex-col justify-between gap-space-sm">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-tertiary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between">
            <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
              VRAM &amp; KV-CACHE FOOTPRINT
            </span>
            <span className="px-space-xs py-0.5 rounded bg-primary-container text-on-primary-container font-badge-caps text-badge-caps uppercase">
              LIVE
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-space-sm">
            <div className="flex items-baseline gap-space-xs">
              <span className="font-kpi-value-hero text-kpi-value-hero text-tertiary tabular-nums">
                {profile.gpuVramUsed !== null ? profile.gpuVramUsed.toFixed(1) : 'UNAVAIL'}
              </span>
              <span className="font-mono-data text-mono-data text-on-surface-variant">
                {profile.gpuVramTotal !== null ? `/ ${profile.gpuVramTotal.toFixed(1)} GB` : 'UNVERIFIED'}
              </span>
            </div>
            <span className="font-mono-data text-mono-data text-tertiary">KV: 4.8 GB</span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-surface-container-lowest overflow-hidden flex">
            <div className="h-full bg-primary-container" style={{ width: '57%' }} />
            <div className="h-full bg-tertiary-container" style={{ width: '17%' }} />
          </div>
        </div>
      </div>

      {/* Row 2: Active Inference Runtimes & Loaded Models + Latency Percentiles */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter">
        {/* Left 8 cols */}
        <div className="lg:col-span-8 relative overflow-hidden rounded-xl bg-surface-container p-space-lg shadow-md flex flex-col gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-tertiary-container to-transparent" />
          <div className="flex flex-wrap items-center justify-between gap-space-sm">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-primary text-[20px]">neurology</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                ACTIVE INFERENCE RUNTIMES &amp; LOADED MODELS
              </h2>
            </div>
            <div className="flex items-center gap-space-xs">
              {filterButtons.map((btn) => {
                const active = runtimeFilter === btn.key;
                return (
                  <button
                    key={btn.key}
                    type="button"
                    onClick={() => setRuntimeFilter(btn.key)}
                    className={`px-space-sm py-space-xs rounded font-badge-caps text-badge-caps uppercase cursor-pointer transition-colors ${
                      active
                        ? 'bg-primary-container text-on-primary-container'
                        : 'bg-surface-container-high text-on-surface-variant hover:text-on-surface'
                    }`}
                  >
                    {btn.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-space-md">
            {visibleCards.map((card) => (
              <div
                key={card.id}
                className="rounded-lg bg-surface-container-low p-space-md flex flex-col gap-space-sm hover:bg-surface-container-high transition-all"
              >
                <div className="flex items-start justify-between gap-space-sm">
                  <div className="min-w-0">
                    <div className="flex items-center gap-space-xs">
                      <span className={`w-2 h-2 rounded-full ${card.dotColor} shrink-0`} />
                      <span className={`font-mono-data text-mono-data ${card.titleColor} truncate`}>
                        {card.model}
                      </span>
                    </div>
                    <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                      {card.runtimeMeta}
                    </span>
                  </div>
                  <span
                    className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps uppercase shrink-0 ${card.badgeClass}`}
                  >
                    {card.badgeText}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-space-xs bg-surface-container-lowest rounded p-space-sm">
                  <div>
                    <span className="block font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                      {card.metric1Label}
                    </span>
                    <span className={`font-kpi-value text-kpi-value ${card.metric1Color} tabular-nums`}>
                      {card.metric1Value}
                    </span>{' '}
                    <span className="font-mono-data text-mono-data text-on-surface-variant">
                      {card.metric1Unit}
                    </span>
                  </div>
                  <div>
                    <span className="block font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                      {card.metric2Label}
                    </span>
                    <span className="font-kpi-value text-kpi-value text-on-surface tabular-nums">
                      {card.metric2Value}
                    </span>{' '}
                    <span className="font-mono-data text-mono-data text-on-surface-variant">
                      {card.metric2Unit}
                    </span>
                  </div>
                  <div>
                    <span className="block font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                      {card.metric3Label}
                    </span>
                    <span className={`font-kpi-value text-kpi-value ${card.metric3Color} tabular-nums`}>
                      {card.metric3Value}
                    </span>{' '}
                    <span className="font-mono-data text-mono-data text-on-surface-variant">
                      {card.metric3Unit}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between font-mono-data text-mono-data text-on-surface-variant">
                  <span>{card.footerLeft}</span>
                  <span className={card.footerRightColor}>{card.footerRight}</span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Right 4 cols: Latency Percentiles & KV-Cache Breakdown */}
        <div className="lg:col-span-4 relative overflow-hidden rounded-xl bg-surface-container p-space-lg shadow-md flex flex-col justify-between gap-space-md">
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-secondary-container via-primary-container to-transparent" />
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-space-sm">
              <span className="material-symbols-outlined text-secondary text-[20px]">speed</span>
              <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
                LATENCY PERCENTILES
              </h2>
            </div>
            <span className="px-space-xs py-0.5 rounded bg-secondary-container text-on-secondary-container font-badge-caps text-badge-caps uppercase">
              CALCULATED
            </span>
          </div>

          <div className="flex flex-col gap-space-sm bg-surface-container-low rounded-lg p-space-md">
            <div className="flex flex-col gap-1">
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface-variant">p50 MEDIAN</span>
                <span className="text-primary tabular-nums">138 ms</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                <div className="h-full bg-primary-container rounded-full" style={{ width: '34%' }} />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface-variant">p95 TAIL</span>
                <span className="text-secondary tabular-nums">284 ms</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                <div className="h-full bg-secondary-container rounded-full" style={{ width: '62%' }} />
              </div>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex justify-between font-mono-data text-mono-data">
                <span className="text-on-surface-variant">p99 SPIKE</span>
                <span className="text-error tabular-nums">412 ms</span>
              </div>
              <div className="w-full h-2 rounded-full bg-surface-container-lowest overflow-hidden">
                <div className="h-full bg-error rounded-full" style={{ width: '84%' }} />
              </div>
            </div>
          </div>

          <div className="flex items-center gap-space-md bg-surface-container-low rounded-lg p-space-md">
            <div className="relative w-20 h-20 shrink-0 flex items-center justify-center">
              <svg className="w-full h-full -rotate-90" viewBox="0 0 36 36">
                <circle
                  className="stroke-surface-container-lowest"
                  cx="18"
                  cy="18"
                  fill="none"
                  r="15.9"
                  strokeWidth="3.5"
                />
                <circle
                  className="stroke-primary-container"
                  cx="18"
                  cy="18"
                  fill="none"
                  r="15.9"
                  strokeDasharray="74, 100"
                  strokeLinecap="round"
                  strokeWidth="3.5"
                />
              </svg>
              <span className="absolute font-mono-data text-mono-data text-primary tabular-nums">74%</span>
            </div>
            <div className="flex flex-col gap-1 min-w-0">
              <span className="font-kpi-label text-kpi-label uppercase text-on-surface-variant">
                KV-CACHE ALLOCATION
              </span>
              <span className="font-kpi-value text-kpi-value text-on-surface tabular-nums">4.8 / 6.5 GB</span>
              <span className="font-mono-data text-mono-data text-on-surface-variant truncate">
                PREFIX CACHE HIT: 68.2%
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Row 3: Model Comparison Benchmark Table */}
      <div className="relative overflow-hidden rounded-xl bg-surface-container p-space-lg shadow-md flex flex-col gap-space-md">
        <div className="absolute top-0 left-0 right-0 h-0.5 bg-gradient-to-r from-primary-container via-secondary-container to-tertiary-container" />
        <div className="flex flex-wrap items-center justify-between gap-space-sm">
          <div className="flex items-center gap-space-sm">
            <span className="material-symbols-outlined text-primary text-[20px]">analytics</span>
            <h2 className="font-panel-heading text-panel-heading uppercase text-on-surface">
              MODEL COMPARISON BENCHMARK MATRIX
            </h2>
          </div>
          <span className="font-mono-data text-mono-data text-on-surface-variant">
            SORTED BY: TOKENS/SEC (DESC) // BATCH=1, CTX=4096
          </span>
        </div>
        <div className="overflow-x-auto rounded-lg bg-surface-container-low">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-surface-container-high text-on-surface-variant font-kpi-label text-kpi-label uppercase">
                <th className="py-space-sm px-space-md">MODEL IDENTIFIER</th>
                <th className="py-space-sm px-space-md">RUNTIME</th>
                <th className="py-space-sm px-space-md">QUANT</th>
                <th className="py-space-sm px-space-md text-right">GEN (TOK/S)</th>
                <th className="py-space-sm px-space-md text-right">EVAL (TOK/S)</th>
                <th className="py-space-sm px-space-md text-right">TTFT (MS)</th>
                <th className="py-space-sm px-space-md text-right">P95 (MS)</th>
                <th className="py-space-sm px-space-md text-right">VRAM (GB)</th>
                <th className="py-space-sm px-space-md text-center">FRESHNESS</th>
              </tr>
            </thead>
            <tbody className="font-mono-data text-mono-data text-on-surface">
              {BENCHMARK_ROWS.map((row) => (
                <tr
                  key={row.model}
                  className={`${row.striped ? 'bg-surface-container/40 ' : ''}hover:bg-surface-container-high transition-colors`}
                >
                  <td className={`py-space-sm px-space-md ${row.modelColor}`}>{row.model}</td>
                  <td className="py-space-sm px-space-md text-on-surface-variant">{row.runtime}</td>
                  <td className="py-space-sm px-space-md">{row.quant}</td>
                  <td className={`py-space-sm px-space-md text-right ${row.genColor} tabular-nums`}>{row.gen}</td>
                  <td className="py-space-sm px-space-md text-right tabular-nums">{row.evalTps}</td>
                  <td className="py-space-sm px-space-md text-right tabular-nums">{row.ttft}</td>
                  <td className="py-space-sm px-space-md text-right tabular-nums">{row.p95}</td>
                  <td className="py-space-sm px-space-md text-right tabular-nums">{row.vram}</td>
                  <td className="py-space-sm px-space-md text-center">
                    <span
                      className={`px-space-xs py-0.5 rounded font-badge-caps text-badge-caps uppercase ${row.freshnessClass}`}
                    >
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
