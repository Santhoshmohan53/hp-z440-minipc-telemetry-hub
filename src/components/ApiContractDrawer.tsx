import React, { useEffect, useState } from 'react';
import { TELEMETRY_API_ENDPOINTS } from '../contracts/telemetryApiContract';
import { ExpandableWidgetModal } from './cockpit/CockpitPrimitives';

interface ApiContractDrawerProps {
  open: boolean;
  onClose: () => void;
}

interface EndpointValidation {
  status: number | null;
  valid: boolean;
  mismatch: string | null;
}

export const ApiContractDrawer: React.FC<ApiContractDrawerProps> = ({ open, onClose }) => {
  const [buildSha, setBuildSha] = useState<string>('loading...');
  const [dbStatus, setDbStatus] = useState<string>('loading...');
  const [validations, setValidations] = useState<Record<string, EndpointValidation>>({});

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const run = async () => {
      try {
        const res = await fetch('/api/contracts', { headers: { Accept: 'application/json' } });
        if (!cancelled && res.ok) {
          const data = await res.json();
          setBuildSha(data.build_sha ?? 'unknown');
          setDbStatus(data.db_status ?? 'unknown');
        }
      } catch {
        if (!cancelled) {
          setBuildSha('UNREACHABLE');
          setDbStatus('ERROR');
        }
      }

      const nextVals: Record<string, EndpointValidation> = {};
      for (const ep of TELEMETRY_API_ENDPOINTS) {
        if (ep.method !== 'GET' || ep.protocol === 'WS') continue;
        try {
          const r = await fetch(ep.path, { headers: { Accept: 'application/json' } });
          const json = r.ok ? await r.json().catch(() => null) : null;
          nextVals[ep.id] = {
            status: r.status,
            valid: r.ok && json !== null && typeof json === 'object',
            mismatch: !r.ok ? `HTTP ${r.status}` : json === null ? 'SCHEMA MISMATCH: invalid JSON' : null,
          };
        } catch {
          nextVals[ep.id] = { status: null, valid: false, mismatch: 'CONNECTION ERROR' };
        }
      }
      if (!cancelled) setValidations(nextVals);
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [open]);

  return (
    <ExpandableWidgetModal
      open={open}
      onClose={onClose}
      title="Master Diagnostics / API Contracts"
      subtitle={`BUILD SHA: ${buildSha} · DATABASE STATUS: ${dbStatus} · Schema v1.1.0`}
    >
      <div className="flex flex-col gap-3">
        <div className="bg-surface-container-lowest rounded-xl p-3 border border-primary/30 flex items-center justify-between gap-2.5 font-mono-data text-[11px]">
          <span>BUILD SHA: <strong className="text-primary">{buildSha}</strong></span>
          <span>DATABASE STATUS: <strong className={dbStatus === 'OK' ? 'text-primary' : 'text-error'}>{dbStatus}</strong></span>
        </div>

        <div className="flex flex-col gap-2">
          {TELEMETRY_API_ENDPOINTS.map((ep) => {
            const v = validations[ep.id];
            return (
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
                  <span className="font-mono-data text-[10.5px] text-primary shrink-0">
                    {v ? `LAST RESPONSE STATUS: ${v.status ?? 'ERR'} · ${v.valid ? 'VALID' : v.mismatch}` : ep.responseType}
                  </span>
                </div>
                <p className="text-[11.5px] text-on-surface-variant">{ep.purpose}</p>
                <div className="font-mono-data text-[10px] text-on-surface-variant/80">
                  RESPONSE SCHEMA: {ep.responseType} · Categories: {ep.categoriesCovered.join(' · ')}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </ExpandableWidgetModal>
  );
};
