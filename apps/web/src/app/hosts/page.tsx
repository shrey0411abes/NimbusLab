'use client';

import { RefreshCw, Server } from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import { CapacityMeter } from '@/components/CapacityMeter';
import { ControlPlaneShell } from '@/components/ControlPlaneShell';
import { StatusBadge } from '@/components/StatusBadge';
import { useAuth } from '@/context/AuthContext';
import { apiRequest, ApiRequestError } from '@/lib/apiClient';
import { HostsResponse } from '@/lib/types';

export default function HostsExplorerPage() {
  const { user } = useAuth();
  const [data, setData] = useState<HostsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadHosts = useCallback(async () => {
    if (!user) return;
    setError(null);
    try {
      const res = await apiRequest<HostsResponse>('/api/hosts');
      setData(res);
    } catch (err) {
      setError(err instanceof ApiRequestError ? err.message : 'Unable to fetch host inventory.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  useEffect(() => {
    void loadHosts();
  }, [loadHosts]);

  return (
    <ControlPlaneShell
      schedulingAlgorithm={data?.schedulingAlgorithm}
      onAlgorithmChanged={() => void loadHosts()}
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-slate-100">
              Host Explorer (Simulated)
            </h1>
            <p className="text-sm text-slate-400">
              4 logical compute hosts · 16 physical cores (24 vCPU @ 1.5x) · 32 GB strict RAM.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadHosts()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-borderSubtle bg-surface1 px-3 py-2 text-xs font-medium text-slate-200 hover:bg-surface2"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-sm text-rose-200">
            {error}
          </div>
        )}

        {loading || !data ? (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-56 animate-pulse rounded-xl border border-borderSubtle bg-surface1"
              />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            {data.hosts.map((host) => (
              <div
                key={host.hostId}
                className="rounded-xl border border-borderSubtle bg-surface1 p-5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-borderSubtle bg-surface2 text-emerald-400">
                      <Server className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-emerald-300">
                          {host.hostId}
                        </span>
                        <StatusBadge value={host.status} />
                      </div>
                      <h2 className="text-base font-semibold text-slate-100">{host.name}</h2>
                      <p className="font-mono text-xs text-slate-400">
                        Zone: {host.zone} · Running: {host.runningVmCount} · Stopped:{' '}
                        {host.stoppedVmCount}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  <CapacityMeter
                    label="vCPU Allocation (1.5x Overcommit)"
                    used={host.allocatedVcpu}
                    max={host.maxVcpu}
                    physicalLimit={host.physicalCpuCores}
                    unit="vCPU"
                    accent="cpu"
                  />
                  <CapacityMeter
                    label="RAM Allocation (1.0x Strict)"
                    used={host.allocatedRamGb}
                    max={host.maxRamGb}
                    unit="GB"
                    accent="ram"
                  />
                </div>

                <div className="mt-4 border-t border-borderSubtle pt-3">
                  <p className="mb-2 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    Placed VMs ({host.vms.length})
                  </p>
                  {host.vms.length === 0 ? (
                    <p className="text-xs text-slate-500">No active or stopped VMs on this host.</p>
                  ) : (
                    <div className="space-y-1.5">
                      {host.vms.map((vm, idx) => (
                        <div
                          key={`${vm.id}-${idx}`}
                          className="flex items-center justify-between rounded-lg border border-borderSubtle bg-surface2 px-3 py-1.5 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-medium text-slate-200">{vm.name}</span>
                            <span className="font-mono text-[11px] text-slate-400">
                              {vm.vcpu} vCPU · {vm.ramGb} GB
                            </span>
                          </div>
                          <StatusBadge value={vm.status} />
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ControlPlaneShell>
  );
}
