import React from 'react';
import { DEMO_TELEMETRY_ADAPTER, TELEMETRY_API_ENDPOINTS } from '../contracts/telemetryApiContract';
import { ExpandableWidgetModal } from './cockpit/CockpitPrimitives';

interface ApiContractDrawerProps {
  open: boolean;
  onClose: () => void;
}

export const ApiContractDrawer: React.FC<ApiContractDrawerProps> = ({ open, onClose }) => {
  return (
    <ExpandableWidgetModal
      open={open}
      onClose={onClose}
      title="Independent Telemetry Backend API Contracts"
      subtitle={`Active Adapter: ${DEMO_TELEMETRY_ADAPTER.mode.toUpperCase()} (${DEMO_TELEMETRY_ADAPTER.baseUrl}) · Schema v1.0.0`}
    >
      <div className="flex flex-col gap-3">
        <div className="bg-surface-container-lowest rounded-xl p-3 border border-tertiary-container/30 flex items-start gap-2.5">
          <span className="material-symbols-outlined text-tertiary-container text-[18px] mt-0.5 shrink-0">
            science
          </span>
          <div className="text-[12px] leading-[17px] text-on-surface-variant">
            <strong className="text-on-surface">Prototype Demonstration Mode:</strong> Hardware sensors, NVMe SMART
            metrics, runtime throughput, and incident records shown in this UI are client-side mock fixtures modeled
            after <code className="text-primary font-mono-data">TelemetrySnapshotPayload</code>. Connect any external
            collector service implementing the endpoints below to replace the demonstration adapter.
          </div>
        </div>

        <div className="flex flex-col gap-2">
          {TELEMETRY_API_ENDPOINTS.map((ep) => (
            <div
              key={ep.id}
              className="bg-surface-container-lowest rounded-xl p-3 border border-outline-variant/25 flex flex-col gap-1.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`font-badge-caps text-[10px] px-1.5 py-0.5 rounded uppercase ${
                      ep.protocol === 'WS'
                        ? 'bg-tertiary-container/25 text-tertiary-container'
                        : ep.method === 'POST' || ep.method === 'PATCH'
                        ? 'bg-secondary-container/40 text-secondary'
                        : 'bg-primary-container/20 text-primary'
                    }`}
                  >
                    {ep.method}
                  </span>
                  <code className="font-mono-data text-[11.5px] text-on-surface break-all">{ep.path}</code>
                </div>
                <span className="font-mono-data text-[10.5px] text-primary shrink-0">{ep.responseType}</span>
              </div>
              <p className="text-[11.5px] text-on-surface-variant">{ep.purpose}</p>
              <div className="font-mono-data text-[10px] text-on-surface-variant/80">
                Categories: {ep.categoriesCovered.join(' · ')}
              </div>
            </div>
          ))}
        </div>
      </div>
    </ExpandableWidgetModal>
  );
};
